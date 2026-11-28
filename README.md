# सुन के साइन · Sun ke Sign

**Listen before you sign.** A voice-first web app, in Hindi and Hinglish, for borrowers who can't read well. It compares what the loan agent *promised* with what the loan *paper* actually says.

Built for the **India Runs on Voice** hackathon.

## Run it (one command)

```bash
docker compose up --build
```

Open <http://localhost:3000>. You don't need a `.env` file or any keys: the app starts in demo mode.

Without Docker: `npm install && npm start` (Node 20+).

## The flow

1. **Tap the big mic.** The app says: *"Namaste. Bataiye, agent ne aapko loan ke baare mein kya bola?"*
2. **Speak the agent's promise**, e.g. *"pachaas hazaar ka loan, do pratishat mahina, ek saal, sona girvi, guarantor nahi chahiye"*.
   - The app extracts the amount, interest rate and its unit, instalment, duration, collateral and guarantor.
   - If the unit is unclear it asks *"har mahine ya saal ka?"*.
   - It reads every number back and asks *"Sahi hai?"*. Say **haan**, or correct it (*"nahi, saath hazaar"*, *"nahi, saal ka"*, *"nahi, kisht 5000"*).
3. **Photograph or upload the loan paper**, or tap **Use demo paper**.
4. **Results:**
   - Big numbers: the real yearly rate including fees, and the total you repay.
   - Traffic lights per field: 🟢 matches · 🟠 unclear · 🔴 mismatch.
   - The app speaks the mismatches first, most serious first (*"Dhyaan dijiye. Agent ne 2% mahina bataya, lekin kaagaz mein saal ka 36% likha hai."*), then the risky clauses, then a short summary.
   - **Replay** button. "Show the working" displays every calculation step.

The app **never** tells the user to sign or not sign.

**No mic?** Tap **"Run demo"** for a sample promise, or use the *Type instead* box. Answer questions with the on-screen **Haan / Nahi** and **Har mahine / Saal ka** buttons.

## Keys (all optional)

Copy `.env.example` to `.env` and add the keys you have:

| Key | Used for | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Sarvam **Saaras** speech-to-text and **Bulbul** text-to-speech (hi-IN) | Browser Web Speech API (hi-IN). Best in Chrome/Edge. |
| `GEMINI_API_KEY` | Gemini reads the document photo/PDF into JSON | Built-in demo agreement. The screen clearly says it is **not your file**. |

**Check your keys:** run `npm run check-keys`. It makes one tiny real call to each service (Sarvam speech-to-text with a bundled 4-second clip, Sarvam text-to-speech with "नमस्ते", and Gemini reading `agreement.png`). It prints OK, FAILED or SKIPPED for each, and never prints the keys. If Gemini only works with the key in the URL, it tells you to set `GEMINI_AUTH=query`.

**Compare Gemini models** on the demo agreement (time, and whether it read 36% a year, the ₹1,500 fee and the risky clauses):
`npm run check-keys -- --compare gemini-3.8-flash,gemini-3.5-flash-lite --runs 2`. Add `:level` to a model to try another thinking level, e.g. `gemini-3.8-flash:medium`.

When a key is missing, a small note appears in the header (e.g. *"key not set, using demo mode"*). If a call to Sarvam or Gemini fails, the app falls back to the browser voice or the demo paper. It doesn't crash.

Optional overrides: `SARVAM_STT_MODEL` (default `saaras:v4`, which falls back to `saaras:v3`), `SARVAM_TTS_MODEL` (`bulbul:v3`), `SARVAM_TTS_SPEAKER` (`priya`; it must belong to the chosen model, and an invalid one falls back to the model's default voice), `GEMINI_MODEL` (`gemini-3.5-flash-lite` with minimal thinking: it was the model that read the demo paper correctly in about 10 s; if it is overloaded (503/429), the app waits 2 s, retries once, then tries `gemini-3.8-flash`). Names were checked against docs.sarvam.ai and the Gemini docs on 28 Nov 2026.

## Demo agreement

`public/demo/agreement.svg` is a sample gold-loan agreement from **Sapnalok Finance**, a fictional lender. Its traps:

- The headline says *"Low EMI, only ₹5,023"*, but the rate is hidden in clause 7 small print: **36% per annum**.
- Gold auction after two missed EMIs, without notice.
- The guarantor is liable for the entire debt.
- ₹500 late fee plus 2%/month penal interest, a 5% foreclosure charge, and a 3% processing fee deducted upfront.

Its fields are pre-extracted in `src/demo.js`, so the full flow runs with zero keys. With a Gemini key, you can test real extraction by uploading `public/demo/agreement.png` (Gemini can't read SVG) or by photographing the page on screen.

## How it works

```
server.js            Express. All third-party calls go through here, so keys stay server-side
src/numbers.js       Normalises speech, turns "dedh lakh", "do pratishat", "पचास हज़ार", "50k" into numbers
src/lexicon.js       Hindi (Devanagari + Roman) and English number words, units, keywords
src/parse.js         Promise extraction, yes/no, "har mahine ya saal?", corrections
src/calc.js          EMI, total repayment, real yearly rate (IRR on money actually received), with working
src/compare.js       Traffic lights, severity ordering, red flags, spoken script
src/speech.js        Every spoken line: Devanagari for the TTS voice, Hinglish on screen
src/sarvam.js        Sarvam STT/TTS
src/gemini.js        Gemini document reader (it only reads; all maths happens in code)
src/demo.js          Demo promise + pre-extracted demo agreement
public/              Plain HTML/CSS/JS mobile frontend
test/                node:test unit tests (npm test)
```

**Where the maths comes from.** All calculations happen in `calc.js`, never in an AI model:
- A monthly rate × 12 gives the yearly rate.
- If the EMI isn't stated, it's computed (reducing balance, or flat if the paper says flat).
- The **real yearly rate** is calculated the same way the paper states its rate (a plain yearly rate = monthly × 12), so the two compare like for like. First the monthly rate *r* is found that makes the EMIs repay the money actually received (loan minus upfront fees), by bisection. Then the yearly rate is *r* × 12. The compounded rate, (1+r)¹² − 1, appears only in the working, labelled "compounded".

For the demo paper: ₹48,500 received, 12 × ₹5,023 repaid → 3.514% a month → **≈42% a year** (paper says 36%, the agent's "2% mahina" suggests 24%; compounded it would be ≈51%).

## Notes

- Mic access requires `localhost` or HTTPS. To test on a phone, use an HTTPS tunnel, or the typed input.
- `npm test` runs the parser, maths and comparison tests.
