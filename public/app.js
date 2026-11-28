'use strict';
/* Sun ke Sign — frontend. Voice-first flow:
 *   1. ask what the agent promised → listen → parse → "har mahine ya saal ka?" → read back → "Sahi hai?"
 *   2. photo / file / demo paper → /api/document
 *   3. /api/analyze → big numbers, traffic lights, spoken mismatches → flags → summary
 * Voice: Sarvam via backend if the key is set, else browser Web Speech (hi-IN), else typing.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const S = {
    config: { sarvam: false, gemini: false, notes: [], messages: {} },
    demo: null,
    promise: null,
    paper: null,
    paperSource: null,
    analysis: null,
    flowRunning: false,
    resolver: null, // resolves the current waitForAnswer()
    listening: false,
    stopListen: null,
    sarvamSttOk: true,
    sarvamTtsOk: true,
    hiVoice: null,
    noHearCount: 0,
  };
  const M = () => S.config.messages;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const inr = (n) => Math.round(Number(n)).toLocaleString('en-IN');
  const pct = (n) => String(Math.round(Number(n) * 100) / 100);

  // ---------------------------------------------------------------- API
  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok) { const e = new Error(data.error || `HTTP ${res.status}`); e.data = data; throw e; }
    return data;
  }

  function addNote(text) {
    if ([...$('notes').children].some((n) => n.textContent === text)) return;
    const el = document.createElement('span');
    el.className = 'note';
    el.textContent = text;
    $('notes').appendChild(el);
  }

  function showPrompt(msg) {
    if (!msg) return;
    $('promptHi').textContent = msg.hi || '';
    $('promptRoman').textContent = msg.roman || '';
  }

  function micState(state) {
    const mic = $('mic');
    mic.classList.remove('listening', 'speaking', 'thinking');
    if (state) mic.classList.add(state);
    const hints = {
      listening: 'सुन रहे हैं… बोलिए · Listening',
      speaking: 'बोल रहे हैं… (दबाकर रोकिए) · Tap to interrupt',
      thinking: 'समझ रहे हैं… · Thinking',
    };
    $('micHint').textContent = hints[state] || (S.resolver ? 'दबाइए और बोलिए · Tap and speak' : 'दबाइए · Tap');
  }

  // ---------------------------------------------------------------- Speaking
  let speakToken = 0;
  let currentAudio = null;

  function stopSpeaking() {
    speakToken++;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    if (!S.listening) micState(null);
  }

  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    S.hiVoice = voices.find((v) => v.lang === 'hi-IN' && /google/i.test(v.name)) ||
      voices.find((v) => /^hi/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  function playBase64(b64, token) {
    return new Promise((resolve) => {
      if (token !== speakToken) return resolve();
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      currentAudio = audio;
      const done = () => { if (currentAudio === audio) currentAudio = null; resolve(); };
      audio.onended = done;
      audio.onerror = done;
      audio.onpause = done;
      audio.play().catch(done);
    });
  }

  async function browserSpeak(text, token) {
    if (!('speechSynthesis' in window)) { await sleep(Math.min(6000, 600 + text.length * 40)); return; }
    const chunks = text.split(/(?<=[।.?!])\s+/).filter((c) => c.trim());
    for (const chunk of chunks) {
      if (token !== speakToken) return;
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = 'hi-IN';
        if (S.hiVoice) u.voice = S.hiVoice;
        u.rate = 0.92;
        let finished = false;
        const done = () => { if (!finished) { finished = true; resolve(); } };
        u.onend = done;
        u.onerror = done;
        // Safety net: some browsers never fire onend.
        setTimeout(done, 3000 + chunk.length * 120);
        window.speechSynthesis.speak(u);
      });
    }
  }

  /** Speak a {hi, roman} message. Resolves true if finished, false if interrupted. */
  async function speak(msg) {
    stopSpeaking();
    const token = speakToken;
    showPrompt(msg);
    micState('speaking');
    try {
      if (S.config.sarvam && S.sarvamTtsOk) {
        try {
          const r = await api('/api/tts', { text: msg.hi });
          if (token !== speakToken) return false;
          for (const b64 of r.audios || []) await playBase64(b64, token);
          return token === speakToken;
        } catch (e) {
          console.warn('Sarvam TTS failed, using browser voice', e);
          S.sarvamTtsOk = false;
          addNote('Sarvam voice failed — using browser voice');
        }
      }
      await browserSpeak(msg.hi, token);
      return token === speakToken;
    } finally {
      if (token === speakToken && !S.listening) micState(null);
    }
  }

  // ---------------------------------------------------------------- Listening
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  /** Wait for the user's answer from voice, typing or a quick button. */
  function waitForAnswer({ quick = null, autoListen = true } = {}) {
    showQuick(quick);
    return new Promise((resolve) => {
      S.resolver = (text) => {
        S.resolver = null;
        showQuick(null);
        stopListening(true);
        resolve(text);
      };
      micState(null);
      if (autoListen) startListening();
    });
  }

  function deliver(text) {
    text = String(text || '').trim();
    if (!text || !S.resolver) return;
    S.noHearCount = 0;
    const h = $('heard');
    h.textContent = text;
    h.hidden = false;
    S.resolver(text);
  }

  async function nothingHeard() {
    if (!S.resolver) return;
    S.noHearCount++;
    if (S.noHearCount <= 1) {
      await speak(M().didntHear);
      if (S.resolver) startListening();
    } else {
      showPrompt(M().didntHear);
      micState(null);
    }
  }

  function startListening() {
    if (S.listening || !S.resolver) return;
    stopSpeaking();
    if (S.config.sarvam && S.sarvamSttOk && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      listenSarvam();
    } else if (SR) {
      listenWebSpeech();
    } else {
      $('typeBox').open = true;
      addNote('Voice input not supported in this browser — please type (or use Chrome)');
      micState(null);
    }
  }

  function stopListening(discard = false) {
    if (S.stopListen) S.stopListen(discard);
  }

  function listenWebSpeech() {
    const rec = new SR();
    rec.lang = 'hi-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let discarded = false;
    S.listening = true;
    micState('listening');
    S.stopListen = (discard) => { discarded = !!discard; try { rec.stop(); } catch { /* ignore */ } };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
        else interim += e.results[i][0].transcript;
      }
      const h = $('heard');
      h.textContent = (finalText + interim).trim();
      h.hidden = !h.textContent;
    };
    rec.onerror = (e) => {
      console.warn('SpeechRecognition error', e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        addNote('Mic blocked — allow the microphone, or type below');
        $('typeBox').open = true;
        discarded = true;
      } else if (e.error === 'network') {
        addNote('Browser speech service unreachable — please type below');
        $('typeBox').open = true;
        discarded = true;
      }
    };
    rec.onend = () => {
      S.listening = false;
      S.stopListen = null;
      micState(null);
      if (discarded) return;
      if (finalText.trim()) deliver(finalText);
      else nothingHeard();
    };
    try { rec.start(); } catch (e) { console.warn(e); S.listening = false; S.stopListen = null; micState(null); }
  }

  async function listenSarvam() {
    S.listening = true;
    micState('listening');
    let wav = null;
    try {
      wav = await recordWav();
    } catch (e) {
      console.warn('Mic error', e);
      addNote('Mic not available — please type below');
      $('typeBox').open = true;
      S.listening = false;
      micState(null);
      return;
    }
    S.listening = false;
    if (!wav) { micState(null); if (wav === null) nothingHeard(); return; }
    micState('thinking');
    try {
      const res = await fetch('/api/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const data = await res.json().catch(() => ({}));
      micState(null);
      if (!res.ok) throw new Error(data.error || 'STT failed');
      if (data.text && data.text.trim()) deliver(data.text);
      else nothingHeard();
    } catch (e) {
      console.warn('Sarvam STT failed, switching to browser speech', e);
      S.sarvamSttOk = false;
      addNote('Sarvam listening failed — using browser speech');
      micState(null);
      if (S.resolver) startListening();
    }
  }

  /** Record mono audio until ~1.6 s of silence; returns a 16 kHz WAV Blob, null if silent, false if discarded. */
  async function recordWav() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    const t0 = performance.now();
    let lastVoice = t0;
    let started = false;
    let finished = false;
    return new Promise((resolve) => {
      const finish = (discard = false, manual = false) => {
        if (finished) return;
        finished = true;
        S.stopListen = null;
        try { proc.disconnect(); src.disconnect(); } catch { /* ignore */ }
        stream.getTracks().forEach((t) => t.stop());
        document.documentElement.style.setProperty('--level', 0);
        const rate = ctx.sampleRate;
        ctx.close().catch(() => {});
        if (discard) return resolve(false);
        const samples = chunks.reduce((a, c) => a + c.length, 0);
        if (!started && !(manual && samples > rate * 0.6)) return resolve(null);
        resolve(encodeWav(chunks, rate));
      };
      S.stopListen = (discard) => finish(discard, true);
      proc.onaudioprocess = (e) => {
        if (finished) return;
        const d = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(d));
        let sum = 0;
        for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
        const rms = Math.sqrt(sum / d.length);
        document.documentElement.style.setProperty('--level', Math.min(1, rms * 12).toFixed(2));
        const now = performance.now();
        if (rms > 0.015) { started = true; lastVoice = now; }
        if (started && now - lastVoice > 1600) finish();
        else if (!started && now - t0 > 8000) finish();
        else if (now - t0 > 25000) finish();
      };
      src.connect(proc);
      proc.connect(ctx.destination);
    });
  }

  function encodeWav(chunks, inRate) {
    const outRate = 16000;
    const total = chunks.reduce((a, c) => a + c.length, 0);
    const input = new Float32Array(total);
    let off = 0;
    for (const c of chunks) { input.set(c, off); off += c.length; }
    const ratio = inRate / outRate;
    const outLen = Math.floor(total / ratio);
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const s = Math.floor(i * ratio);
      const e = Math.min(total, Math.floor((i + 1) * ratio));
      let acc = 0;
      for (let j = s; j < e; j++) acc += input[j];
      const v = Math.max(-1, Math.min(1, acc / Math.max(1, e - s)));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const dv = new DataView(buf);
    const str = (o, s) => [...s].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
    str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, outRate, true); dv.setUint32(28, outRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ---------------------------------------------------------------- Quick buttons
  function showQuick(kind) {
    const q = $('quick');
    q.innerHTML = '';
    if (!kind) { q.hidden = true; return; }
    const opts = kind === 'yesno'
      ? [['yes', 'हाँ', 'Haan', 'haan'], ['no', 'नहीं', 'Nahi', 'nahi']]
      : kind === 'skip'
        ? [['skip', 'पता नहीं · आगे बढ़ें', 'Agent did not say · Skip', 'pata nahi']]
        : [['unit', 'हर महीने', 'Per month', 'har mahine'], ['unit', 'साल का', 'Per year', 'saal ka']];
    for (const [cls, hi, en, value] of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.innerHTML = `${hi}<small>${en}</small>`;
      b.onclick = () => deliver(value);
      q.appendChild(b);
    }
    q.hidden = false;
  }

  // ---------------------------------------------------------------- Rendering
  const COLL = { none: 'कुछ नहीं', gold: 'सोना', land: 'ज़मीन', house: 'मकान', vehicle: 'गाड़ी', other: 'सामान' };

  function renderPromise() {
    const f = S.promise;
    if (!f) return;
    const items = [
      ['लोन · Loan', f.amount != null ? `₹${inr(f.amount)}` : null],
      ['ब्याज · Interest', f.rate != null ? `${pct(f.rate)}% ${f.rateUnit === 'month' ? 'महीना' : f.rateUnit === 'year' ? 'साल' : '(?)'}` : null],
      ['किस्त · EMI', f.emi != null ? `₹${inr(f.emi)}` : null],
      ['समय · Duration', f.tenureMonths != null ? `${pct(f.tenureMonths)} महीने` : null],
      ['गिरवी · Collateral', f.collateral ? COLL[f.collateral] : null],
      ['गारंटर · Guarantor', f.guarantor == null ? null : f.guarantor ? 'चाहिए' : 'नहीं चाहिए'],
    ];
    const nm = Array.isArray(f.notMentioned) ? f.notMentioned : [];
    const NM_KEYS = { 1: 'rate', 2: 'emi', 3: 'tenureMonths' }; // item index → field
    $('promiseFields').innerHTML = '';
    for (const [i, [k, v]] of items.entries()) {
      const d = document.createElement('div');
      d.className = 'field' + (v == null ? ' missing' : '');
      d.dataset.notSaid = nm.includes(NM_KEYS[i]) ? '1' : '';
      d.innerHTML = `<div class="k"></div><div class="v"></div>`;
      d.querySelector('.k').textContent = k;
      d.querySelector('.v').textContent = v != null ? v : d.dataset.notSaid ? 'एजेंट ने नहीं बताया' : 'नहीं बताया';
      $('promiseFields').appendChild(d);
    }
    $('promiseCard').hidden = false;
  }

  const BADGE = { green: '✓ मेल खाता है', orange: '? साफ़ नहीं', red: '✗ मेल नहीं खाता' };

  function renderResults(a) {
    $('stageVoice').hidden = true;
    $('stageDoc').hidden = true;
    $('stageResult').hidden = false;

    const banner = $('sourceBanner');
    if (S.paperSource === 'demo-nokey') {
      banner.innerHTML = 'डेमो कागज़ — आपका कागज़ नहीं पढ़ा गया<small>GEMINI_API_KEY not set: these results are for the built-in sample agreement, not your file.</small>';
      banner.hidden = false;
    } else if (S.paperSource === 'demo') {
      banner.innerHTML = 'डेमो कागज़ (काल्पनिक लेंडर)<small>Demo: fictional "Sapnalok Finance" sample agreement.</small>';
      banner.hidden = false;
    } else banner.hidden = true;

    const cp = a.calc.paper;
    const cr = a.calc.promise;
    $('heroPaperNum').textContent = cp.realYearly != null ? `${Math.round(cp.realYearly)}%` : '—';
    $('heroPromiseNum').textContent = cr.realYearly != null ? `${Math.round(cr.realYearly)}%` : '—';
    $('heroTotalNum').textContent = cp.totalPaid != null ? `₹${inr(cp.totalPaid)}` : '—';
    const heroP = $('heroPaper');
    heroP.classList.remove('red', 'green');
    if (cp.realYearly != null && cr.realYearly != null) {
      heroP.classList.add(cp.realYearly - cr.realYearly > 2 ? 'red' : 'green');
    }
    const totalRow = a.rows.find((r) => r.key === 'total');
    $('heroTotal').classList.remove('red', 'green');
    if (totalRow && totalRow.status !== 'orange') $('heroTotal').classList.add(totalRow.status);

    const rows = $('rows');
    rows.innerHTML = '';
    for (const r of a.rows) {
      const d = document.createElement('div');
      d.className = `row ${r.status}`;
      d.dataset.key = r.key;
      d.innerHTML = `
        <div class="row-head"><span class="row-label"></span><span class="badge"></span></div>
        <div class="row-vals">
          <div><div class="k">एजेंट ने कहा · Agent said</div><div class="v p"></div></div>
          <div><div class="k">कागज़ में · On paper</div><div class="v q"></div></div>
        </div>`;
      d.querySelector('.row-label').innerHTML = `${r.label.hi}<small></small>`;
      d.querySelector('.row-label small').textContent = r.label.roman;
      d.querySelector('.badge').textContent = r.badge ? r.badge.hi : BADGE[r.status];
      const p = d.querySelector('.p');
      const q = d.querySelector('.q');
      p.textContent = r.promise || '—';
      q.textContent = r.paper || '—';
      if (!r.promise) p.classList.add('none');
      if (!r.paper) q.classList.add('none');
      rows.appendChild(d);
    }

    const fl = $('flags');
    fl.innerHTML = '';
    a.flags.forEach((f, i) => {
      const li = document.createElement('li');
      li.dataset.flag = i;
      li.innerHTML = '<p class="fh"></p><p class="fr"></p>';
      li.querySelector('.fh').textContent = f.hi;
      li.querySelector('.fr').textContent = f.roman;
      if (f.quote) {
        const bq = document.createElement('blockquote');
        bq.textContent = `“${f.quote}”`;
        li.appendChild(bq);
      }
      fl.appendChild(li);
    });
    $('flagsWrap').hidden = !a.flags.length;

    const steps = (el, list) => {
      el.innerHTML = '';
      if (!list.length) { el.innerHTML = '<li>पूरी जानकारी नहीं — Not enough information</li>'; return; }
      for (const s of list) {
        const li = document.createElement('li');
        li.textContent = s.text;
        if (s.math) { const c = document.createElement('code'); c.textContent = s.math; li.appendChild(c); }
        el.appendChild(li);
      }
    };
    steps($('workPromise'), cr.steps);
    steps($('workPaper'), cp.steps);

    $('summaryHi').textContent = a.summary.hi;
    $('summaryRoman').textContent = a.summary.roman;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function highlight(item) {
    document.querySelectorAll('.speaking').forEach((e) => e.classList.remove('speaking'));
    if (!item) return;
    let el = null;
    if (item.key) el = document.querySelector(`.row[data-key="${item.key}"]`);
    if (item.flag != null) el = document.querySelector(`.flags li[data-flag="${item.flag}"]`);
    if (el) { el.classList.add('speaking'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }

  async function speakScript(script) {
    for (const item of script) {
      highlight(item);
      const ok = await speak(item);
      if (!ok) break;
      await sleep(250);
    }
    highlight(null);
  }

  // ---------------------------------------------------------------- Flow
  async function parse(text, mode, current, field) {
    micState('thinking');
    try { return await api('/api/parse', { text, mode, current, field }); } finally { micState(null); }
  }

  function askUnitMsg(rate) {
    return { hi: `${pct(rate)} प्रतिशत ब्याज — हर महीने का या साल का?`, roman: `${pct(rate)}% byaaj — har mahine ya saal ka?` };
  }

  // Follow-up questions for missing interest / instalment / duration (public/followups.js).
  async function askFollowUps() {
    const out = await window.SKSFollowUps.askFollowUps(S.promise, {
      messages: M(),
      speak,
      ask: () => waitForAnswer({ quick: 'skip' }),
      parse: async (text, field, fields) => {
        const r = await parse(text, 'followup', fields, field);
        S.promise = r.fields;
        renderPromise();
        return r;
      },
    });
    S.promise = out.fields;
    return out.last;
  }

  async function confirmPromise(r) {
    let unitAsks = 0;
    for (let round = 0; round < 10; round++) {
      if (r.unitUnclear && unitAsks < 2) {
        unitAsks++;
        await speak(askUnitMsg(S.promise.rate));
        const t = await waitForAnswer({ quick: 'unit' });
        r = await parse(t, 'unit', S.promise);
        S.promise = r.fields;
        renderPromise();
        continue;
      }
      await speak(r.readback);
      const t = await waitForAnswer({ quick: 'yesno' });
      const c = await parse(t, 'confirm', S.promise);
      if (c.answer === 'yes') return;
      if (c.changed.length) { S.promise = c.fields; r = c; renderPromise(); continue; }
      if (c.answer === 'no') {
        await speak(M().whatWrong);
        const t2 = await waitForAnswer();
        const c2 = await parse(t2, 'confirm', S.promise);
        S.promise = c2.fields;
        r = c2;
        renderPromise();
        continue;
      }
      await speak(M().sayYesNo);
    }
  }

  async function runFlow({ demo = false } = {}) {
    if (S.flowRunning) return;
    S.flowRunning = true;
    try {
      $('demoBtn').hidden = true;
      await speak(M().askPromise);
      let text;
      if (demo) {
        text = S.demo.promiseText;
        $('heard').textContent = text;
        $('heard').hidden = false;
        await sleep(700);
      } else {
        text = await waitForAnswer();
      }
      let r = await parse(text, 'promise');
      for (let tries = 0; !r.hasAny && tries < 2; tries++) {
        await speak(M().noNumbers);
        r = await parse(await waitForAnswer(), 'promise');
      }
      S.promise = r.fields;
      renderPromise();
      const f = await askFollowUps();
      if (f) r = f; // latest readback / unit status
      await confirmPromise(r);
      showDocStep();
    } catch (e) {
      console.error(e);
      showPrompt({ hi: 'कुछ गड़बड़ हुई। फिर से कोशिश कीजिए।', roman: `Kuch gadbad hui. Phir se koshish kijiye. (${e.message})` });
    } finally {
      S.flowRunning = false;
    }
  }

  function showDocStep() {
    $('stageVoice').hidden = true;
    $('stageDoc').hidden = false;
    speak(M().askDoc);
  }

  // Shrink photos to ~1600 px on the long side before upload: faster for Gemini, smaller upload.
  async function shrinkImage(file, maxSide = 1600) {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size < 1.5e6) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      return blob ? new File([blob], 'document.jpg', { type: 'image/jpeg' }) : file;
    } catch (e) {
      console.warn('Could not resize image, sending original', e);
      return file;
    }
  }

  let progressTimer = null;
  function showDocProgress(on) {
    $('docProgress').hidden = !on;
    $('stageDoc').classList.toggle('busy', on);
    clearInterval(progressTimer);
    if (on) {
      const t0 = Date.now();
      $('docElapsed').textContent = '0';
      progressTimer = setInterval(() => { $('docElapsed').textContent = String(Math.round((Date.now() - t0) / 1000)); }, 1000);
    }
  }

  async function handleFile(file) {
    if (!file || S.docBusy) return;
    S.docBusy = true;
    S.lastFile = file;
    $('retryDocBtn').hidden = true;
    stopSpeaking();
    if (file.type.startsWith('image/')) {
      const img = $('docPreview');
      img.src = URL.createObjectURL(file);
      img.hidden = false;
    }
    showDocProgress(true);
    const talking = speak(M().readingDoc);
    const slowTimers = [];
    let failMsg = null;
    try {
      const upload = await shrinkImage(file);
      const form = new FormData();
      form.append('file', upload);
      // Server gives up on Gemini after 90 s in total (retries included); the browser waits a little longer.
      const ctrl = new AbortController();
      const guard = setTimeout(() => ctrl.abort(), 100000);
      // If reading takes longer (slow or overloaded service), say so by voice.
      slowTimers.push(setTimeout(() => speak(M().docSlow), 15000));
      slowTimers.push(setTimeout(() => speak(M().docSlower), 45000));
      let res;
      try {
        res = await fetch('/api/document', { method: 'POST', body: form, signal: ctrl.signal });
      } catch (e) {
        if (e.name === 'AbortError') { const t = new Error('timeout'); t.code = 'timeout'; throw t; }
        throw e;
      } finally { clearTimeout(guard); slowTimers.forEach(clearTimeout); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const err = new Error(data.error || 'Upload failed'); err.code = data.code; throw err; }
      S.paper = data.paper;
      // Only when no Gemini key is set does the server answer with the demo paper,
      // and then the results always carry the yellow "not your document" banner.
      S.paperSource = data.source === 'demo' ? 'demo-nokey' : 'gemini';
      if (data.note) addNote(data.note);
    } catch (e) {
      console.error(e);
      failMsg = e.code === 'timeout' ? M().docTimeout : { hi: M().docError.hi, roman: `${M().docError.roman} (${e.message})` };
    } finally {
      showDocProgress(false);
      S.docBusy = false;
    }
    await talking;
    if (failMsg) {
      $('retryDocBtn').hidden = false; // never fall back to the demo paper on a failure
      await speak(failMsg);
      return;
    }
    await analyzeAndSpeak();
  }

  async function useDemoDoc() {
    stopSpeaking();
    const img = $('docPreview');
    img.src = S.demo.imageUrl;
    img.hidden = false;
    S.paper = S.demo.paper;
    S.paperSource = 'demo';
    await analyzeAndSpeak();
  }

  async function analyzeAndSpeak() {
    showPrompt(M().analyzing);
    S.analysis = await api('/api/analyze', { promise: S.promise, paper: S.paper });
    renderResults(S.analysis);
    if (S.paperSource === 'demo-nokey') { if (!(await speak(M().noGeminiKey))) return; }
    else if (S.paperSource === 'demo') { if (!(await speak(M().demoDoc))) return; }
    await speakScript(S.analysis.script);
  }

  // ---------------------------------------------------------------- Events
  $('mic').addEventListener('click', () => {
    if ($('mic').classList.contains('speaking')) {
      stopSpeaking();
      if (S.resolver) startListening();
      return;
    }
    if (S.listening) { stopListening(false); return; }
    if (S.resolver) { startListening(); return; }
    if (!S.flowRunning) runFlow();
  });

  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('typeInput').value.trim();
    if (!v) return;
    $('typeInput').value = '';
    if (S.resolver) deliver(v);
    else if (!S.flowRunning) {
      // Typed before starting: treat it as the agent's promise.
      runFlow().then(() => {});
      const wait = setInterval(() => { if (S.resolver) { clearInterval(wait); deliver(v); } }, 100);
      setTimeout(() => clearInterval(wait), 15000);
    }
  });

  $('demoBtn').addEventListener('click', () => { if (!S.flowRunning && S.demo) runFlow({ demo: true }); });
  $('fileCamera').addEventListener('change', (e) => handleFile(e.target.files[0]));
  $('fileAny').addEventListener('change', (e) => handleFile(e.target.files[0]));
  $('retryDocBtn').addEventListener('click', () => { if (S.lastFile) handleFile(S.lastFile); });
  $('demoDocBtn').addEventListener('click', () => useDemoDoc().catch((e) => console.error(e)));
  $('replayBtn').addEventListener('click', () => {
    if (!S.analysis) return;
    stopSpeaking();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    speakScript(S.analysis.script);
  });
  $('restartBtn').addEventListener('click', () => { stopSpeaking(); location.reload(); });

  // ---------------------------------------------------------------- Boot
  (async () => {
    try {
      S.config = await api('/api/config');
      (S.config.notes || []).forEach(addNote);
    } catch (e) {
      addNote('Server not reachable');
    }
    try { S.demo = await api('/api/demo'); } catch { /* demo button stays inert */ }
    if (!SR && !S.config.sarvam) addNote('Voice input needs Chrome/Edge — you can type instead');
  })();
})();
