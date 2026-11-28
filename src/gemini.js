'use strict';
// Read a loan document image/PDF with Gemini and return structured fields.
// Gemini only READS the paper. All maths happens in calc.js.

// Default: gemini-3.5-flash-lite — stable, reads images + PDF, JSON output, "near-off"
// minimal thinking. In our comparison it read the demo paper correctly in ~10 s,
// while gemini-3.8-flash hit 503 overload / 60 s timeouts. (Docs checked 2026-11-28.)
const MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Used only when the main model is overloaded (503/429) twice in a row.
const FALLBACK_MODEL = (primary) => process.env.GEMINI_FALLBACK_MODEL ||
  (primary === 'gemini-3.5-flash-lite' ? 'gemini-3.8-flash' : 'gemini-3.5-flash-lite');
const CLAUSE_TYPES = new Set(['auction', 'guarantor_liability', 'penalty', 'prepayment', 'fee', 'other']);
const COLLATERALS = new Set(['none', 'gold', 'land', 'house', 'vehicle', 'other']);

// Compact on purpose: fewer output tokens = faster answer.
const PROMPT = `Read this Indian loan agreement, including all small print. Extract only what is written; do not calculate; use null if not written.
Reply with ONLY minified JSON (no markdown, no explanation) with exactly these keys:
{"amount":rupees,"rate":percent number,"rateUnit":"month"|"year","rateType":"flat"|"reducing"|null,"emi":rupees,"tenureMonths":number,"collateral":"none"|"gold"|"land"|"house"|"vehicle"|"other","collateralDetail":"max 5 words","guarantor":true|false,"processingFee":rupees,"clauses":[{"type":"auction"|"guarantor_liability"|"penalty"|"prepayment"|"fee"|"other","quote":"exact words, max 120 characters","amount":rupees|null,"percent":number|null}],"readable":true|false}
clauses: risky terms only, one entry each: sale/auction of collateral on default; guarantor liable for the whole debt; late fees or penal interest; prepayment/foreclosure charge; processing or other fees.
guarantor: true if the document names a guarantor, has a guarantor signature line, or says a guarantor is required or liable; false only if it says no guarantor is needed; null if not mentioned at all.
readable: false if this is not a readable loan document.`;

function num(x) {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (typeof x === 'string') {
    // First number in the text, so "Rs. 50,000" → 50000 (not ".50000" → 0.5).
    const m = x.replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }
  return null;
}

function normalizePaper(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const unitStr = String(r.rateUnit || '').toLowerCase();
  const rateUnit = /month|mah|p\.?m/.test(unitStr) ? 'month' : /year|annum|annual|p\.?a|saal/.test(unitStr) ? 'year' : null;
  const typeStr = String(r.rateType || '').toLowerCase();
  const coll = String(r.collateral || '').toLowerCase();
  let guarantor = null;
  if (typeof r.guarantor === 'boolean') guarantor = r.guarantor;
  else if (typeof r.guarantor === 'string') guarantor = /^(yes|true|required)/i.test(r.guarantor) ? true : /^(no|false|none)/i.test(r.guarantor) ? false : null;
  const clauses = Array.isArray(r.clauses) ? r.clauses : [];
  // A clause making a guarantor liable means the loan needs a guarantor,
  // even if the model left the guarantor field empty.
  if (clauses.some((c) => c && c.type === 'guarantor_liability')) guarantor = true;
  return {
    lender: typeof r.lender === 'string' ? r.lender.slice(0, 120) : null,
    amount: num(r.amount),
    rate: num(r.rate),
    rateUnit,
    rateType: typeStr.includes('flat') ? 'flat' : typeStr.includes('reduc') || typeStr.includes('diminish') ? 'reducing' : null,
    emi: num(r.emi),
    tenureMonths: num(r.tenureMonths),
    collateral: COLLATERALS.has(coll) ? coll : coll ? 'other' : null,
    collateralDetail: typeof r.collateralDetail === 'string' ? r.collateralDetail.slice(0, 80) : null,
    guarantor,
    processingFee: num(r.processingFee),
    clauses: clauses.slice(0, 12).filter((c) => c && typeof c === 'object').map((c) => ({
      type: CLAUSE_TYPES.has(c.type) ? c.type : 'other',
      quote: String(c.quote || '').slice(0, 300),
      amount: num(c.amount),
      percent: num(c.percent),
    })),
    readable: r.readable !== false,
  };
}

function parseJsonLoose(text) {
  try { return JSON.parse(text); } catch { /* fall through */ }
  const m = String(text).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  return null;
}

const TIMEOUT_MS = () => Number(process.env.GEMINI_TIMEOUT_MS) || 60000; // one attempt
const TOTAL_TIMEOUT_MS = () => Number(process.env.GEMINI_TOTAL_TIMEOUT_MS) || 90000; // all attempts together
const OVERLOAD_STATUS = new Set([429, 503]);
const RETRY_DELAY_MS = 2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The JSON answer is ~500 tokens. Thinking tokens also count towards this limit,
// so it is kept low but with headroom; a cut-off answer is reported clearly.
const MAX_OUTPUT_TOKENS = () => Number(process.env.GEMINI_MAX_OUTPUT_TOKENS) || 2048;
// Lowest thinking level per model (Gemini docs, checked 2026-11-28):
// gemini-3.8-flash: low (minimal is rejected); gemini-3.5-flash-lite: minimal ("near-off").
const lowestThinking = (model) => (/flash-lite/.test(model) ? 'minimal' : 'low');
const defaultThinking = (model) => process.env.GEMINI_THINKING_LEVEL || lowestThinking(model);

// How the key is sent: 'header' (x-goog-api-key, default — keeps the key out of URLs/logs)
// or 'query' (?key=, as in Google's generateContent examples). Set GEMINI_AUTH=query to switch.
async function readWithModel(buffer, mimeType, opts = {}) {
  const auth = opts.auth || (process.env.GEMINI_AUTH === 'query' ? 'query' : 'header');
  const model = opts.model || MODEL();
  const thinkingLevel = opts.thinkingLevel || defaultThinking(model);
  const maxOutputTokens = opts.maxOutputTokens || MAX_OUTPUT_TOKENS();
  const timeoutMs = opts.timeoutMs || TIMEOUT_MS();
  if (timeoutMs <= 0) { const t = new Error('Gemini time limit used up (timeout)'); t.code = 'timeout'; throw t; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  let url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  if (auth === 'query') url += `?key=${encodeURIComponent(key)}`;
  const headers = auth === 'query' ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json', 'x-goog-api-key': key };
  const parts = [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: buffer.toString('base64') } }];
  const redact = (m) => String(m).split(key).join('***');

  const call = async (withThinking) => {
    const generationConfig = { responseMimeType: 'application/json', maxOutputTokens };
    if (withThinking) generationConfig.thinkingConfig = { thinkingLevel };
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
        const err = new Error(`Gemini did not answer within ${Math.round(timeoutMs / 100) / 10} s (timeout)`);
        err.code = 'timeout';
        throw err;
      }
      throw new Error(redact(`Gemini request failed: ${e && e.message}`));
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      const err = new Error(redact(`Gemini HTTP ${res.status}: ${detail}`));
      err.status = res.status;
      err.detail = detail;
      throw err;
    }
    return res.json();
  };

  let data;
  let usedThinking = thinkingLevel;
  try {
    data = await call(true);
  } catch (e) {
    // If this model/API rejects the thinking setting, retry once without it.
    if (e.status === 400 && /thinking/i.test(e.detail || '')) {
      console.warn('[gemini] thinking level rejected, retrying without it');
      data = await call(false);
      usedThinking = 'model default';
    } else throw e;
  }
  const cand = data.candidates?.[0] || {};
  const text = (cand.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  const u = data.usageMetadata || {};
  const meta = { model, thinkingLevel: usedThinking, maxOutputTokens, finishReason: cand.finishReason || null, outputTokens: u.candidatesTokenCount ?? null, thinkingTokens: u.thoughtsTokenCount ?? null };
  const parsed = parseJsonLoose(text);
  if (!parsed) {
    const err = new Error(cand.finishReason === 'MAX_TOKENS'
      ? `Gemini answer was cut off at ${maxOutputTokens} output tokens (thinking ${meta.thinkingTokens ?? '?'}); raise GEMINI_MAX_OUTPUT_TOKENS`
      : `Gemini returned no JSON (finish reason ${cand.finishReason || 'unknown'})`);
    err.meta = meta;
    throw err;
  }
  return { ...normalizePaper(parsed), source: 'gemini', meta };
}

/**
 * Read a loan document. On overload (HTTP 503/429): wait 2 s and retry once,
 * then try the fallback model. All attempts share one overall time limit.
 * opts.retry = false → a single attempt (used by the model comparison).
 * opts.onEvent(name, info) is called with 'retry' and 'fallback'.
 */
async function extractDocument(buffer, mimeType, opts = {}) {
  const primary = opts.model || MODEL();
  if (opts.retry === false) return readWithModel(buffer, mimeType, { ...opts, model: primary });
  const fallback = opts.fallbackModel === undefined ? FALLBACK_MODEL(primary) : opts.fallbackModel;
  const delay = opts.retryDelayMs ?? RETRY_DELAY_MS;
  const onEvent = opts.onEvent || (() => {});
  const deadline = Date.now() + (opts.totalTimeoutMs || TOTAL_TIMEOUT_MS());
  const attempt = (model, thinkingLevel) => readWithModel(buffer, mimeType, {
    ...opts, model, thinkingLevel, timeoutMs: Math.min(opts.timeoutMs || TIMEOUT_MS(), deadline - Date.now()),
  });
  const overloaded = (e) => OVERLOAD_STATUS.has(e && e.status);

  try {
    return await attempt(primary, opts.thinkingLevel);
  } catch (e) {
    if (!overloaded(e)) throw e;
    console.warn(`[gemini] ${primary} overloaded (HTTP ${e.status}), retrying in ${delay / 1000} s`);
    onEvent('retry', { model: primary, status: e.status });
  }
  await sleep(delay);
  try {
    return await attempt(primary, opts.thinkingLevel);
  } catch (e) {
    if (!overloaded(e) || !fallback || fallback === primary) throw e;
    console.warn(`[gemini] ${primary} still overloaded (HTTP ${e.status}), trying ${fallback}`);
    onEvent('fallback', { from: primary, to: fallback, status: e.status });
  }
  const p = await attempt(fallback, undefined); // fallback uses its own lowest thinking level
  p.meta.fallbackFrom = primary;
  return p;
}

module.exports = { extractDocument, readWithModel, normalizePaper, lowestThinking, MODEL, RETRY_DELAY_MS };
