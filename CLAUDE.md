# Sun ke Sign

Voice-first web app for the Scaler × Wispr Flow "India Runs on Voice" hackathon (Round 2, theme: Livelihoods / Everyday access).
Helps borrowers who can't read well check a loan agreement before signing: "Bataya kya, likha kya?"
The user speaks the agent's promise, uploads the loan paper, and the app speaks back the real cost and every mismatch in Hindi/Hinglish.

## Hard rules (the build is rejected if any of these break)
- The app MUST start and show its main screen with NO keys and NO .env file.
- `docker compose up --build` must work and serve the app on port 3000 (ports: 3000:3000).
- Never hardcode, log, print or commit API keys. Keys live only in .env (git-ignored). Keep .env.example with placeholders.
- Missing key → show "key not set, using demo mode" and fall back. Never crash.
- The built-in demo ("Run demo") must always work end to end without keys or a mic.

## Product rules
- Never tell the user to sign or not sign (a test enforces this). Say what the paper says and what to ask. End with "Faisla aapka hai."
- Speak mismatches first, most serious first, then risky clauses, then the summary.
- All money and interest maths happens in code (src/calc.js), never in the LLM. Show the working under "Hisaab dekhiye".
- Compare rates like for like: the paper's rate is a plain yearly rate (monthly × 12), so the "real yearly rate" must be calculated the same way (monthly rate from the money actually received × 12). If a compounded rate is shown, label it clearly.
- Read back every number and unit and ask for confirmation. If per-month vs per-year is unclear, ask "har mahine ya saal ka?".
- Spoken lines: short, simple, everyday Hindi (byaaj, kisht, girvi). No English jargon.
- When the demo document is used in place of an uploaded file, always show the yellow "this is not your document" banner.

## Architecture
- server.js: Express server and API routes
- src/: lexicon, numbers, parse, calc, compare, speech, sarvam (STT/TTS), gemini (document reading), demo
- public/: index.html, style.css, app.js, demo/agreement.svg
- test/: parse.test.js, calc.test.js
- Speech: Sarvam if SARVAM_API_KEY is set, else the browser Web Speech API (hi-IN), else the type-in box.
- Document reading: Gemini if GEMINI_API_KEY is set, else the built-in demo document.
- Model names are configurable in .env.

## Commands
- `npm start`: run locally on http://localhost:3000
- `npm test`: run unit tests (run after every change; all must pass)
- `docker compose up --build`: what the judges run

## Working style
- I give instructions by voice through Wispr Flow, so prompts may contain transcription slips. Interpret them sensibly and ask if something is genuinely unclear.
- Keep changes small and focused. After each change, run tests and confirm the demo path still works.
- Don't add dependencies unless necessary.
- Deadline: submission closes 30 Nov, 11:59 pm IST. Prefer reliability over new features.
