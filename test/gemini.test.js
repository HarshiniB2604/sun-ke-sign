'use strict';
// Gemini module tests with a stubbed fetch — no network, no real key.
const test = require('node:test');
const assert = require('node:assert/strict');
const gemini = require('../src/gemini');

const FAKE_KEY = 'test-gemini-key-NOT-REAL';

function withFetch(handler, fn) {
  return async () => {
    const realFetch = global.fetch;
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = FAKE_KEY;
    global.fetch = handler;
    try { await fn(); } finally {
      global.fetch = realFetch;
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevKey;
    }
  };
}
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

test('normalizePaper cleans up model output', () => {
  const p = gemini.normalizePaper({ amount: 'Rs. 50,000', rate: '36', rateUnit: 'per annum', guarantor: 'yes', clauses: [{ type: 'weird', quote: 'q' }] });
  assert.equal(p.amount, 50000);
  assert.equal(p.rate, 36);
  assert.equal(p.rateUnit, 'year');
  assert.equal(p.guarantor, true);
  assert.equal(p.clauses[0].type, 'other');
});

test('lowest thinking level per model', () => {
  assert.equal(gemini.lowestThinking('gemini-3.8-flash'), 'low');
  assert.equal(gemini.lowestThinking('gemini-3.5-flash-lite'), 'minimal');
});

test('request: compact JSON, low thinking, output cap, key in header only', withFetch(async (url, init) => {
  const body = JSON.parse(init.body);
  assert.match(String(url), /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(init.headers['x-goog-api-key'], FAKE_KEY);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  assert.ok(body.generationConfig.maxOutputTokens > 0 && body.generationConfig.maxOutputTokens <= 4096);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.match(body.contents[0].parts[0].text, /ONLY minified JSON/);
  assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/png');
  return reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"rate":36,"rateUnit":"year","processingFee":1500,"clauses":[]}' }] } }] });
}, async () => {
  const p = await gemini.extractDocument(Buffer.from('png'), 'image/png', { model: 'gemini-3.5-flash-lite' });
  assert.equal(p.rate, 36);
  assert.equal(p.processingFee, 1500);
  assert.equal(p.meta.model, 'gemini-3.5-flash-lite');
}));

test('cut-off answer gives a clear error, key never in message', withFetch(async () => reply({
  candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"amount":5' }] } }],
}), async () => {
  await assert.rejects(gemini.extractDocument(Buffer.from('png'), 'image/png'), (e) => /cut off/.test(e.message) && !e.message.includes(FAKE_KEY));
}));

test('thinking setting rejected → retried once without it', withFetch((() => {
  let n = 0;
  return async (url, init) => {
    n++;
    const cfg = JSON.parse(init.body).generationConfig;
    if (n === 1) { assert.ok(cfg.thinkingConfig); return reply({ error: { message: 'Invalid thinkingConfig' } }, 400); }
    assert.equal(cfg.thinkingConfig, undefined);
    return reply({ candidates: [{ content: { parts: [{ text: '{"rate":36}' }] } }] });
  };
})(), async () => {
  const p = await gemini.extractDocument(Buffer.from('png'), 'image/png');
  assert.equal(p.rate, 36);
}));

test('HTTP error message is redacted', withFetch(async () => reply({ error: { message: `bad key ${FAKE_KEY}` } }, 403), async () => {
  await assert.rejects(gemini.extractDocument(Buffer.from('png'), 'image/png'), (e) => e.status === 403 && !e.message.includes(FAKE_KEY));
}));

// ---- Guarantor
test('guarantor_liability clause → guarantor = yes, even if the field came back empty', () => {
  const clause = { type: 'guarantor_liability', quote: 'The Guarantor shall be jointly and severally liable' };
  assert.equal(gemini.normalizePaper({ guarantor: null, clauses: [clause] }).guarantor, true);
  assert.equal(gemini.normalizePaper({ clauses: [clause] }).guarantor, true);
  assert.equal(gemini.normalizePaper({ guarantor: false, clauses: [clause] }).guarantor, true);
  assert.equal(gemini.normalizePaper({ guarantor: null, clauses: [] }).guarantor, null);
  assert.equal(gemini.normalizePaper({ guarantor: false, clauses: [] }).guarantor, false);
});

test('prompt asks clearly about the guarantor', () => withFetch(async (url, init) => {
  const prompt = JSON.parse(init.body).contents[0].parts[0].text;
  assert.match(prompt, /guarantor: true if the document names a guarantor/);
  return reply({ candidates: [{ content: { parts: [{ text: '{"rate":36}' }] } }] });
}, () => gemini.extractDocument(Buffer.from('png'), 'image/png'))());

// ---- Overload handling (503 / 429)
const ok = (rate = 36) => reply({ candidates: [{ content: { parts: [{ text: `{"rate":${rate},"rateUnit":"year"}` }] } }] });
const modelOf = (url) => String(url).match(/models\/([^:]+)/)[1];

test('default model is gemini-3.5-flash-lite with minimal thinking', withFetch(async (url, init) => {
  assert.equal(modelOf(url), 'gemini-3.5-flash-lite');
  assert.equal(JSON.parse(init.body).generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  return ok();
}, async () => { await gemini.extractDocument(Buffer.from('png'), 'image/png'); }));

test('503 → waits 2 s, retries the same model once, succeeds', () => {
  const calls = [];
  return withFetch(async (url) => {
    calls.push({ model: modelOf(url), at: Date.now() });
    return calls.length === 1 ? reply({ error: { message: 'high demand' } }, 503) : ok();
  }, async () => {
    assert.equal(gemini.RETRY_DELAY_MS, 2000);
    const events = [];
    const p = await gemini.extractDocument(Buffer.from('png'), 'image/png', { onEvent: (n) => events.push(n) });
    assert.equal(p.rate, 36);
    assert.deepEqual(calls.map((c) => c.model), ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
    assert.ok(calls[1].at - calls[0].at >= 1900, `waited ${calls[1].at - calls[0].at} ms`);
    assert.deepEqual(events, ['retry']);
  })();
});

test('503 then 429 → falls back to the other model', () => {
  const calls = [];
  return withFetch(async (url) => {
    calls.push(modelOf(url));
    if (calls.length === 1) return reply({ error: {} }, 503);
    if (calls.length === 2) return reply({ error: {} }, 429);
    return ok();
  }, async () => {
    const events = [];
    const p = await gemini.extractDocument(Buffer.from('png'), 'image/png', { retryDelayMs: 10, onEvent: (n) => events.push(n) });
    assert.deepEqual(calls, ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    assert.equal(p.meta.model, 'gemini-3.8-flash');
    assert.equal(p.meta.fallbackFrom, 'gemini-3.5-flash-lite');
    assert.deepEqual(events, ['retry', 'fallback']);
  })();
});

test('fallback model uses its own lowest thinking level', () => {
  const levels = [];
  return withFetch(async (url, init) => {
    levels.push(JSON.parse(init.body).generationConfig.thinkingConfig.thinkingLevel);
    return levels.length < 3 ? reply({ error: {} }, 503) : ok();
  }, async () => {
    await gemini.extractDocument(Buffer.from('png'), 'image/png', { retryDelayMs: 10 });
    assert.deepEqual(levels, ['minimal', 'minimal', 'low']);
  })();
});

test('other errors (e.g. 500) are not retried; retry:false makes a single attempt', () => {
  let n = 0;
  return withFetch(async () => { n++; return reply({ error: {} }, n === 1 ? 500 : 503); }, async () => {
    await assert.rejects(gemini.extractDocument(Buffer.from('png'), 'image/png', { retryDelayMs: 10 }), (e) => e.status === 500);
    assert.equal(n, 1);
    await assert.rejects(gemini.extractDocument(Buffer.from('png'), 'image/png', { retry: false }), (e) => e.status === 503);
    assert.equal(n, 2);
  })();
});
