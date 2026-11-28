'use strict';
// Sarvam AI: speech-to-text (Saaras) and text-to-speech (Bulbul), Hindi.
// Model names are configurable; if the primary STT model is rejected we try
// older ones so a model rename doesn't break the demo.
const BASE = 'https://api.sarvam.ai';

const key = () => process.env.SARVAM_API_KEY;

async function sarvamFetch(path, init) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'api-subscription-key': key(), ...(init.headers || {}) },
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    const err = new Error(`Sarvam ${path} HTTP ${res.status}: ${detail}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function speechToText(buffer, mimeType = 'audio/wav') {
  if (!key()) throw new Error('SARVAM_API_KEY not set');
  // Per docs.sarvam.ai (checked 2026-11-28): /speech-to-text accepts saaras:v4 (default,
  // recommended) and saaras:v3 (legacy); both take mode=transcribe. saarika and
  // saaras:v2.5 are no longer listed / deprecated.
  const primary = process.env.SARVAM_STT_MODEL || 'saaras:v4';
  const attempts = [{ path: '/speech-to-text', model: primary, mode: 'transcribe' }];
  if (primary !== 'saaras:v3') attempts.push({ path: '/speech-to-text', model: 'saaras:v3', mode: 'transcribe' });
  let lastErr;
  for (const a of attempts) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType }), 'speech.wav');
      form.append('model', a.model);
      form.append('language_code', 'hi-IN');
      form.append('mode', a.mode);
      const data = await sarvamFetch(a.path, { method: 'POST', body: form });
      return { text: data.transcript || '', model: a.model };
    } catch (e) {
      lastErr = e;
      // Auth / quota problems won't be fixed by another model.
      if (e.status === 401 || e.status === 403 || e.status === 429) break;
      console.warn('[sarvam] STT attempt failed:', a.model, e.message);
    }
  }
  throw lastErr;
}

// Split long text at sentence ends so each TTS request stays small.
function chunkText(text, max = 450) {
  const parts = String(text).split(/(?<=[।.?!])\s+/);
  const chunks = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + ' ' + p).trim().length > max && cur) { chunks.push(cur.trim()); cur = p; } else cur += ' ' + p;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.flatMap((c) => (c.length > max ? c.match(new RegExp(`.{1,${max}}`, 'gs')) : [c]));
}

// Per docs.sarvam.ai (checked 2026-11-28): models bulbul:v3 (API default) and
// bulbul:v4-flash. Speaker ids are per model (v3: e.g. priya, simran, shubh;
// v4-flash: persona ids like simran_hi_assistant). Field is `language_code`.
async function textToSpeech(text) {
  if (!key()) throw new Error('SARVAM_API_KEY not set');
  const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
  const speaker = process.env.SARVAM_TTS_SPEAKER || (model === 'bulbul:v3' ? 'priya' : '');
  const audios = [];
  for (const chunk of chunkText(text)) {
    const body = { text: chunk, language_code: 'hi-IN', model, pace: 0.95 };
    if (speaker) body.speaker = speaker;
    let data;
    try {
      data = await sarvamFetch('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) {
      // A speaker that doesn't belong to the model gives 400: retry with the model's default voice.
      if (e.status !== 400 || !body.speaker) throw e;
      console.warn('[sarvam] TTS speaker rejected, using model default voice:', e.message);
      delete body.speaker;
      data = await sarvamFetch('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    if (Array.isArray(data.audios)) audios.push(...data.audios);
  }
  return { audios, format: 'wav' };
}

module.exports = { speechToText, textToSpeech, chunkText };
