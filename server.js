'use strict';
// Sun ke Sign — backend. All API keys stay here; the browser only talks to /api/*.
try { require('dotenv').config({ quiet: true }); } catch { /* .env is optional */ }

const path = require('path');
const express = require('express');
const multer = require('multer');

const { parsePromise, applyCorrection, applyUnit, classifyYesNo, parseFollowup, withNotMentioned } = require('./src/parse');
const { readback, M } = require('./src/speech');
const { analyze } = require('./src/compare');
const { DEMO_PAPER, DEMO_PROMISE_TEXT, DEMO_IMAGE_URL } = require('./src/demo');
const gemini = require('./src/gemini');
const sarvam = require('./src/sarvam');

const PORT = Number(process.env.PORT) || 3000;
const hasSarvam = () => Boolean(process.env.SARVAM_API_KEY);
const hasGemini = () => Boolean(process.env.GEMINI_API_KEY);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/|^application\/pdf$/.test(file.mimetype)),
});

app.get('/healthz', (_req, res) => res.json({ ok: true }));

app.get('/api/config', (_req, res) => {
  const notes = [];
  if (!hasSarvam()) notes.push('SARVAM_API_KEY not set, using demo mode (browser voice)');
  if (!hasGemini()) notes.push('GEMINI_API_KEY not set, using demo mode (demo document)');
  res.json({ sarvam: hasSarvam(), gemini: hasGemini(), notes, messages: M });
});

app.get('/api/demo', (_req, res) => {
  res.json({ promiseText: DEMO_PROMISE_TEXT, paper: DEMO_PAPER, imageUrl: DEMO_IMAGE_URL });
});

// Parse what the user said. mode: promise | unit | confirm
app.post('/api/parse', (req, res) => {
  const { text = '', mode = 'promise', current = null, field = null } = req.body || {};
  let fields;
  let answer = null;
  let changed = [];
  let skipped = false;
  let understood = null;
  if (mode === 'followup') {
    ({ fields, skipped, understood } = parseFollowup(current, text, field));
  } else if (mode === 'unit') {
    const r = applyUnit(current, text);
    fields = r.fields;
    answer = classifyYesNo(text);
  } else if (mode === 'confirm') {
    const r = applyCorrection(current, text);
    ({ fields, answer, changed } = r);
  } else {
    fields = parsePromise(text);
  }
  fields = withNotMentioned(fields); // keep "agent didn't say" in step with the values
  const hasAny = fields.amount != null || fields.rate != null || fields.emi != null;
  res.json({
    fields,
    answer,
    changed,
    skipped,
    understood,
    hasAny,
    unitUnclear: fields.rate != null && !fields.rateUnit,
    readback: readback(fields),
  });
});

app.post('/api/stt', express.raw({ type: () => true, limit: '15mb' }), async (req, res) => {
  if (!hasSarvam()) return res.status(503).json({ error: 'SARVAM_API_KEY not set', fallback: true });
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'No audio' });
  try {
    const r = await sarvam.speechToText(req.body, req.get('content-type') || 'audio/wav');
    res.json(r);
  } catch (e) {
    console.error('[stt]', e.message);
    res.status(502).json({ error: 'Speech-to-text failed', fallback: true });
  }
});

app.post('/api/tts', async (req, res) => {
  if (!hasSarvam()) return res.status(503).json({ error: 'SARVAM_API_KEY not set', fallback: true });
  const text = String((req.body && req.body.text) || '').slice(0, 5000);
  if (!text.trim()) return res.status(400).json({ error: 'No text' });
  try {
    res.json(await sarvam.textToSpeech(text));
  } catch (e) {
    console.error('[tts]', e.message);
    res.status(502).json({ error: 'Text-to-speech failed', fallback: true });
  }
});

app.post('/api/document', (req, res) => {
  upload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 12 MB)' : 'Upload failed' });
    if (!hasGemini()) {
      return res.json({ paper: DEMO_PAPER, source: 'demo', note: 'GEMINI_API_KEY not set — showing the demo document, not your file.' });
    }
    if (!req.file) return res.status(400).json({ error: 'Please upload a photo (JPG/PNG) or PDF of the document.' });
    if (req.file.mimetype === 'image/svg+xml') return res.status(415).json({ error: 'SVG cannot be read. Please upload a JPG/PNG photo or a PDF (e.g. /demo/agreement.png).' });
    try {
      const { meta, ...paper } = await gemini.extractDocument(req.file.buffer, req.file.mimetype);
      console.log(`[gemini] read document with ${meta.model} (thinking ${meta.thinkingLevel})`);
      if (!paper.readable) return res.status(422).json({ error: 'Could not read a loan document in this photo.' });
      res.json({ paper, source: 'gemini' });
    } catch (e) {
      console.error('[gemini]', e.message);
      // Never swap in the demo document here: report the failure and let the user retry.
      if (e.code === 'timeout') return res.status(504).json({ error: 'Reading the document took too long.', code: 'timeout' });
      res.status(502).json({ error: 'Could not read the document. Try a clearer photo.', code: 'failed' });
    }
  });
});

app.post('/api/analyze', (req, res) => {
  const { promise, paper } = req.body || {};
  if (!promise || !paper) return res.status(400).json({ error: 'promise and paper are required' });
  res.json(analyze(promise, paper));
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Never crash: log and answer with a friendly error.
app.use((err, _req, res, _next) => {
  console.error('[error]', err && err.stack ? err.stack : err);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ error: 'Something went wrong. Please try again.' });
});
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Sun ke Sign running on http://localhost:${PORT}`);
    console.log(`  Sarvam voice : ${hasSarvam() ? 'ON' : 'key not set → browser voice (demo mode)'}`);
    console.log(`  Gemini docs  : ${hasGemini() ? 'ON' : 'key not set → demo document (demo mode)'}`);
  });
}

module.exports = app;
