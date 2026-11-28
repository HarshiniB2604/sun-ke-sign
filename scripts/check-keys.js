'use strict';
// npm run check-keys — one tiny real call to each service using the keys in .env.
// Prints only OK / FAILED (with the error) / SKIPPED per check. Never prints keys.
const path = require('path');
const fs = require('fs');

try { require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true }); } catch { /* optional */ }

const sarvam = require('../src/sarvam');
const gemini = require('../src/gemini');

const SECRETS = [process.env.SARVAM_API_KEY, process.env.GEMINI_API_KEY].filter((k) => k && k.length >= 6);
const redact = (msg) => SECRETS.reduce((m, k) => m.split(k).join('***'), String(msg || 'unknown error'));
// Library warnings go through the same redaction.
for (const level of ['log', 'warn', 'error']) {
  const orig = console[level].bind(console);
  console[level] = (...args) => orig(...args.map((a) => (typeof a === 'string' ? redact(a) : a)));
}

const results = [];
function report(name, status, detail) {
  results.push(status);
  console.log(`${name.padEnd(24)} ${status}${detail ? ` — ${redact(detail)}` : ''}`);
}

async function checkSarvamStt() {
  const name = 'Sarvam speech-to-text';
  if (!process.env.SARVAM_API_KEY) return report(name, 'SKIPPED', 'SARVAM_API_KEY not set');
  try {
    const wav = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-speech.wav'));
    const r = await sarvam.speechToText(wav, 'audio/wav');
    report(name, 'OK', `model ${r.model}`);
  } catch (e) { report(name, 'FAILED', e.message); }
}

async function checkSarvamTts() {
  const name = 'Sarvam text-to-speech';
  if (!process.env.SARVAM_API_KEY) return report(name, 'SKIPPED', 'SARVAM_API_KEY not set');
  try {
    const r = await sarvam.textToSpeech('नमस्ते');
    if (!r.audios.length) throw new Error('no audio returned');
    report(name, 'OK', `model ${process.env.SARVAM_TTS_MODEL || 'bulbul:v3'}`);
  } catch (e) { report(name, 'FAILED', e.message); }
}

async function checkGemini() {
  const name = 'Gemini document read';
  if (!process.env.GEMINI_API_KEY) return report(name, 'SKIPPED', 'GEMINI_API_KEY not set');
  const img = fs.readFileSync(path.join(__dirname, '..', 'public', 'demo', 'agreement.png')); // 1133×1600
  const settings = `model ${gemini.MODEL()}, thinking ${process.env.GEMINI_THINKING_LEVEL || gemini.lowestThinking(gemini.MODEL())}, timeout ${(Number(process.env.GEMINI_TIMEOUT_MS) || 60000) / 1000} s`;
  const secs = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  let headerErr;
  for (const auth of ['header', 'query']) {
    const t0 = Date.now();
    try {
      const events = [];
      const p = await gemini.extractDocument(img, 'image/png', { auth, onEvent: (name, info) => events.push(name === 'retry' ? `retried after HTTP ${info.status}` : `fell back from ${info.from} to ${info.to} after HTTP ${info.status}`) });
      if (p.meta.fallbackFrom || events.length) console.log(`   note: ${events.join('; ')} — answer came from ${p.meta.model}`);
      const how = auth === 'header' ? 'key in header (x-goog-api-key)' : 'key in URL (?key=) — set GEMINI_AUTH=query in .env';
      return report(name, 'OK', `${how}; took ${secs(t0)}; read rate ${p.rate ?? '?'}% per ${p.rateUnit ?? '?'}, guarantor ${p.guarantor ?? '?'}; answered by ${p.meta.model} (thinking ${p.meta.thinkingLevel})`);
    } catch (e) {
      const msg = `${e.message} (after ${secs(t0)})`;
      // Only a sign-in style rejection is worth retrying with the key in the URL.
      const authProblem = [400, 401, 403].includes(e.status);
      if (auth === 'header' && authProblem) { headerErr = msg; continue; }
      return report(name, 'FAILED', `${headerErr ? `header: ${headerErr} | URL: ` : ''}${msg}; ${settings}`);
    }
  }
}

// ---- Model comparison: npm run check-keys -- --compare gemini-3.8-flash,gemini-3.5-flash-lite [--runs 2]
// Each entry may be "model" or "model:thinkingLevel". Reads the demo agreement and checks
// the answer against what is printed on it.
function argValue(name) {
  const i = process.argv.findIndex((a) => a === name || a.startsWith(name + '='));
  if (i < 0) return null;
  const a = process.argv[i];
  return a.includes('=') ? a.slice(a.indexOf('=') + 1) : process.argv[i + 1] || '';
}

function checkAccuracy(p) {
  const problems = [];
  if (!(p.rate === 36 && p.rateUnit === 'year')) problems.push(`rate ${p.rate ?? '?'}% ${p.rateUnit ?? '?'} (want 36% year)`);
  const fee = p.processingFee ?? (p.clauses.find((c) => c.type === 'fee') || {}).amount;
  if (fee !== 1500) problems.push(`fee ${fee ?? '?'} (want 1500)`);
  const types = new Set(p.clauses.map((c) => c.type));
  const missing = ['auction', 'guarantor_liability', 'penalty', 'prepayment'].filter((t) => !types.has(t));
  if (missing.length) problems.push(`missing clauses: ${missing.join(', ')}`);
  if (p.amount !== 50000) problems.push(`amount ${p.amount ?? '?'} (want 50000)`);
  if (p.emi !== 5023) problems.push(`EMI ${p.emi ?? '?'} (want 5023)`);
  if (p.tenureMonths !== 12) problems.push(`tenure ${p.tenureMonths ?? '?'} (want 12)`);
  if (p.guarantor !== true) problems.push('guarantor not detected');
  return { ok: problems.length === 0, fee, types: [...types], problems };
}

async function compareModels(list, runs) {
  if (!process.env.GEMINI_API_KEY) { console.log('GEMINI_API_KEY not set — nothing to compare.'); return; }
  const img = fs.readFileSync(path.join(__dirname, '..', 'public', 'demo', 'agreement.png'));
  const summary = [];
  console.log(`Comparing on the demo agreement (1133×1600 PNG), ${runs} run(s) each, timeout ${(Number(process.env.GEMINI_TIMEOUT_MS) || 60000) / 1000} s\n`);
  for (const entry of list) {
    const [model, level] = entry.split(':');
    const thinkingLevel = level || gemini.lowestThinking(model);
    const times = [];
    let allOk = true;
    for (let r = 1; r <= runs; r++) {
      const t0 = Date.now();
      try {
        // retry:false → measure this model alone; overload shows up as FAILED instead of being hidden.
        const p = await gemini.extractDocument(img, 'image/png', { model, thinkingLevel, retry: false });
        const secs = (Date.now() - t0) / 1000;
        times.push(secs);
        const acc = checkAccuracy(p);
        allOk = allOk && acc.ok;
        const m = p.meta;
        console.log(`${model} [thinking ${m.thinkingLevel}] run ${r}: ${secs.toFixed(1)} s — ${acc.ok ? 'CORRECT' : 'WRONG'}`);
        console.log(`   rate ${p.rate ?? '?'}% per ${p.rateUnit ?? '?'}, fee ${acc.fee ?? '?'}, clauses ${acc.types.join(', ') || 'none'}; tokens: output ${m.outputTokens ?? '?'}, thinking ${m.thinkingTokens ?? 0}`);
        if (!acc.ok) console.log(`   problems: ${acc.problems.join('; ')}`);
      } catch (e) {
        allOk = false;
        console.log(`${model} [thinking ${thinkingLevel}] run ${r}: FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s — ${redact(e.message)}`);
      }
    }
    times.sort((x, y) => x - y);
    const median = times.length ? times[Math.floor(times.length / 2)] : null;
    summary.push({ model: `${model} [${thinkingLevel}]`, median, allOk, n: times.length });
  }
  console.log('\nSummary (median time, correct on every run?):');
  for (const s of summary) console.log(`  ${s.model.padEnd(36)} ${s.median == null ? '—' : s.median.toFixed(1) + ' s'}   ${s.allOk ? 'correct' : 'NOT correct'}`);
}

(async () => {
  const compare = argValue('--compare');
  if (compare) {
    console.log('Sun ke Sign — Gemini model comparison (keys are never printed)\n');
    const runs = Math.max(1, Math.min(5, Number(argValue('--runs')) || 1));
    await compareModels(compare.split(',').map((x) => x.trim()).filter(Boolean), runs);
    return;
  }
  console.log('Sun ke Sign — key check (keys are never printed)\n');
  await checkSarvamStt();
  await checkSarvamTts();
  await checkGemini();
  process.exitCode = results.includes('FAILED') ? 1 : 0;
})();
