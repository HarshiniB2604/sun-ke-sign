'use strict';
// Turn what the borrower said ("pachaas hazaar ka loan, do pratishat mahina,
// ek saal, sona girvi") into structured loan fields.
const { tokenize, normalize } = require('./numbers');
const { WORDS: W } = require('./lexicon');

const FIELDS = ['amount', 'rate', 'rateUnit', 'rateType', 'emi', 'tenureMonths', 'collateral', 'guarantor'];
const emptyFields = () => Object.fromEntries(FIELDS.map((k) => [k, null]));

const isW = (tok, name) => !!tok && tok.t === 'w' && W[name].has(tok.w);
const isNum = (tok) => !!tok && tok.t === 'num';
const KEYWORD_SETS = ['interest', 'emi', 'loan', 'guarantor', 'girvi', 'gold', 'land', 'house', 'vehicle', 'tenure', 'percent'];
const isFieldKeyword = (tok) => !!tok && tok.t === 'w' && KEYWORD_SETS.some((s) => W[s].has(tok.w));

function extractFromTokens(toks, { correction = false } = {}) {
  const n = toks.length;
  const used = new Set();
  const f = {};
  const numIdx = toks.map((t, i) => (t.t === 'num' ? i : -1)).filter((i) => i >= 0);
  const free = (i) => isNum(toks[i]) && !used.has(i);
  const isDurationTail = (k) => isW(toks[k + 1], 'durationTail') ||
    ((toks[k + 1] && ['ke', 'के'].includes(toks[k + 1].w)) && isW(toks[k + 2], 'durationTail'));
  const periodOf = (tok) => (isW(tok, 'month') ? 'month' : isW(tok, 'year') ? 'year' : null);

  // ---- 1. Interest rate: a number followed by %/pratishat, or after "byaaj".
  let rateIdx = -1;
  for (const i of numIdx) {
    if (isW(toks[i + 1], 'percent')) { rateIdx = i; break; }
  }
  if (rateIdx < 0) {
    for (const i of numIdx) {
      if (toks[i].v > 60) continue;
      if (isW(toks[i + 1], 'currency') || isDurationTail(i + 1)) continue;
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
        if (isNum(toks[k])) break;
        if (isW(toks[k], 'interest')) { rateIdx = i; break; }
      }
      if (rateIdx >= 0) break;
    }
  }
  if (rateIdx >= 0) {
    used.add(rateIdx);
    f.rate = toks[rateIdx].v;
    if (isW(toks[rateIdx + 1], 'percent')) used.add(rateIdx + 1);
    // Unit: look right after the rate ("2% mahina"), then just before it
    // ("har mahine 2%", "saal ka 36%"), but not a duration ("12 mahine ke liye 2%").
    let unitIdx = -1;
    const searchAfter = (stopAtKeyword) => {
      for (let k = rateIdx + 1; k < Math.min(n, rateIdx + 6); k++) {
        if (isNum(toks[k])) break;
        if (periodOf(toks[k]) && !isDurationTail(k)) return k;
        if (k > rateIdx + 1 && stopAtKeyword && isFieldKeyword(toks[k])) break;
      }
      return -1;
    };
    unitIdx = searchAfter(true); // "2% mahina", "2 pratishat har mahine"
    if (unitIdx < 0) {
      for (let k = rateIdx - 1; k >= Math.max(0, rateIdx - 4); k--) {
        if (isNum(toks[k])) break;
        if (!periodOf(toks[k]) || isDurationTail(k)) continue;
        const viaPer = isW(toks[k - 1], 'per');
        const viaOf = isW(toks[k + 1], 'of');
        const adjacent = k === rateIdx - 1 && !isNum(toks[k - 1]);
        if (viaPer || viaOf || adjacent) { unitIdx = k; break; }
      }
    }
    if (unitIdx < 0) unitIdx = searchAfter(false); // "2 pratishat byaaj har mahine"
    if (unitIdx >= 0) {
      f.rateUnit = periodOf(toks[unitIdx]);
      used.add(unitIdx);
    } else {
      // Adjectives like "monthly", "salana", "p.a." anywhere near the rate.
      for (let k = Math.max(0, rateIdx - 4); k < Math.min(n, rateIdx + 5); k++) {
        const w = toks[k].w;
        if (['monthly', 'masik', 'maasik', 'pm', 'मासिक', 'मंथली'].includes(w)) { f.rateUnit = 'month'; break; }
        if (['yearly', 'annual', 'annually', 'annum', 'salana', 'saalana', 'varshik', 'vaarshik', 'pa', 'सालाना', 'वार्षिक'].includes(w)) { f.rateUnit = 'year'; break; }
      }
    }
  }
  if (toks.some((t) => isW(t, 'flat'))) f.rateType = 'flat';
  else if (toks.some((t) => isW(t, 'reducing'))) f.rateType = 'reducing';

  // ---- 2. Loan amount with a clear marker: "50,000 ka loan", "loan dedh lakh".
  const loanMarked = (i) => {
    let j = i + 1;
    if (isW(toks[j], 'currency')) j++;
    if (toks[j] && ['ka', 'ke', 'का', 'के'].includes(toks[j].w)) j++;
    if (isW(toks[j], 'loan')) return true;
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      if (isNum(toks[k])) return false;
      if (isW(toks[k], 'loan')) return true;
      if (isFieldKeyword(toks[k])) return false;
    }
    return false;
  };
  for (const i of numIdx) {
    if (free(i) && toks[i].v >= 500 && loanMarked(i)) { f.amount = toks[i].v; used.add(i); break; }
  }

  // ---- 3. Instalment: number near "kisht"/"EMI", or "har mahine 4700 rupaye".
  for (let j = 0; j < n && f.emi == null; j++) {
    if (!isW(toks[j], 'emi')) continue;
    let pick = -1;
    for (let k = j + 1; k < Math.min(n, j + 5); k++) {
      if (free(k) && toks[k].v >= 50 && !isW(toks[k + 1], 'percent') && !periodOf(toks[k + 1])) { pick = k; break; }
      if (isFieldKeyword(toks[k])) break;
    }
    if (pick < 0) {
      for (let k = j - 1; k >= Math.max(0, j - 3); k--) {
        if (free(k) && toks[k].v >= 50 && !loanMarked(k) && !periodOf(toks[k + 1])) { pick = k; break; }
        if (isFieldKeyword(toks[k])) break;
      }
    }
    if (pick >= 0) { f.emi = toks[pick].v; used.add(pick); }
  }
  if (f.emi == null) {
    for (const i of numIdx) {
      if (!free(i) || toks[i].v < 100 || !isW(toks[i + 1], 'currency')) continue;
      let monthly = false;
      for (let k = Math.max(1, i - 3); k < Math.min(n, i + 5); k++) {
        if (isW(toks[k], 'month') && isW(toks[k - 1], 'per')) monthly = true;
      }
      if (monthly && !loanMarked(i)) { f.emi = toks[i].v; used.add(i); break; }
    }
  }

  // ---- 4. Duration: "12 mahine", "ek saal", "do saal ke liye".
  for (const i of numIdx) {
    if (!free(i) || toks[i].v > 600) continue;
    const k = isW(toks[i + 1], 'tenure') ? i + 2 : i + 1;
    if (used.has(k)) continue;
    const p = periodOf(toks[k]);
    if (!p) continue;
    if (p === 'year' && toks[i].v > 40) continue;
    f.tenureMonths = p === 'year' ? Math.round(toks[i].v * 12) : toks[i].v;
    used.add(i); used.add(k);
    break;
  }

  // ---- 5. Amount without a marker: the biggest remaining number ≥ 1000.
  if (f.amount == null && !correction) {
    let best = -1;
    for (const i of numIdx) {
      if (free(i) && toks[i].v >= 1000 && (best < 0 || toks[i].v > toks[best].v)) best = i;
    }
    if (best >= 0) { f.amount = toks[best].v; used.add(best); }
  }

  // ---- 6. Collateral and guarantor, with negation ("guarantor ki zaroorat nahi").
  const negatedAt = (j) => {
    for (let k = j - 1; k >= Math.max(0, j - 2); k--) if (isW(toks[k], 'negBefore')) return true;
    for (let k = j + 1; k < Math.min(n, j + 6); k++) {
      if (isNum(toks[k]) || isFieldKeyword(toks[k])) break;
      if (isW(toks[k], 'negation')) return true;
    }
    return false;
  };
  const ITEMS = ['gold', 'land', 'house', 'vehicle'];
  for (let j = 0; j < n && f.collateral == null; j++) {
    const item = ITEMS.find((s) => isW(toks[j], s));
    if (item) {
      // "sona girvi nahi" → look past the "girvi" word too.
      const neg = negatedAt(j) || (isW(toks[j + 1], 'girvi') && negatedAt(j + 1));
      f.collateral = neg ? 'none' : item;
    } else if (isW(toks[j], 'girvi')) {
      if (negatedAt(j)) f.collateral = 'none';
      else if (!toks.some((t) => ITEMS.some((s) => isW(t, s)))) f.collateral = 'other';
    }
  }
  for (let j = 0; j < n; j++) {
    if (isW(toks[j], 'guarantor')) { f.guarantor = !negatedAt(j); break; }
  }

  const leftover = numIdx.filter((i) => !used.has(i)).map((i) => toks[i]);
  return { found: f, leftover, tokens: toks };
}

function parsePromise(text) {
  const { found } = extractFromTokens(tokenize(text));
  return { ...emptyFields(), ...found };
}

function classifyYesNo(text) {
  const toks = tokenize(text);
  if (toks.some((t) => isW(t, 'no'))) return 'no';
  if (toks.some((t) => isW(t, 'yes'))) return 'yes';
  return null;
}

function parseUnit(text) {
  for (const t of tokenize(text)) {
    if (isW(t, 'month') || ['monthly', 'masik', 'मासिक'].includes(t.w)) return 'month';
    if (isW(t, 'year')) return 'year';
  }
  return null;
}

// "nahi, saath hazaar" → work out which field the bare number corrects.
function guessFieldForNumber(v, current, taken) {
  const candidates = [];
  if (!taken.amount) candidates.push(['amount', current.amount, v >= 500]);
  if (!taken.emi) candidates.push(['emi', current.emi, v >= 50]);
  if (!taken.tenureMonths) candidates.push(['tenureMonths', current.tenureMonths, v <= 600]);
  if (!taken.rate) candidates.push(['rate', current.rate, v <= 100]);
  let best = null;
  for (const [key, cur, plausible] of candidates) {
    if (!plausible || cur == null || cur <= 0) continue;
    const score = Math.abs(Math.log(v / cur));
    if (!best || score < best.score) best = { key, score };
  }
  if (best) return best.key;
  if (v >= 1000 && !taken.amount) return 'amount';
  if (v <= 60 && !taken.rate) return 'rate';
  return null;
}

/**
 * Apply the answer to "Sahi hai?". Returns { answer, fields, changed }.
 * answer: 'yes' (confirmed) | 'no' | null (not understood)
 */
function applyCorrection(current, text) {
  const base = { ...emptyFields(), ...(current || {}) };
  let answer = classifyYesNo(text);
  let toks = tokenize(text);
  // Drop leading yes/no words so "nahi, sona nahi" isn't read as a negation.
  while (toks.length && (isW(toks[0], 'yes') || isW(toks[0], 'no'))) toks = toks.slice(1);
  const { found, leftover } = extractFromTokens(toks, { correction: true });
  const next = { ...base, ...found };
  const taken = { ...found };

  if (found.rate == null && base.rate != null) {
    const unit = parseUnit(toks.map((t) => (t.t === 'w' ? t.w : '')).join(' '));
    if (unit && found.tenureMonths == null) { next.rateUnit = unit; taken.rateUnit = true; }
  }
  if (found.rate != null && found.rateUnit == null) next.rateUnit = base.rateUnit;

  for (const tok of leftover) {
    const key = guessFieldForNumber(tok.v, base, taken);
    if (key) { next[key] = tok.v; taken[key] = true; }
  }

  const changed = FIELDS.filter((k) => next[k] !== base[k]);
  if (answer === 'yes' && changed.length) answer = 'no'; // "haan, lekin kisht 5000 hai"
  return { answer, fields: next, changed };
}

function applyUnit(current, text) {
  const unit = parseUnit(text);
  return { fields: { ...emptyFields(), ...current, rateUnit: unit || (current && current.rateUnit) || null }, unit };
}

// ---- Follow-up questions for missing fields ("Agent ne byaaj kitna bataya?")
const FOLLOWUP_FIELDS = ['rate', 'emi', 'tenureMonths'];
// Phrases meaning "I don't know / the agent didn't say / skip". Compared after normalize()
// (nukta removed, chandrabindu → anusvara, lower case).
const SKIP_PHRASES = [
  'pata nahi', 'pata nahin', 'pata nai', 'pata nhi', 'nahi pata', 'nahin pata', 'maloom nahi', 'malum nahi', 'maalum nahi',
  'nahi maloom', 'nahi malum', 'nahi bataya', 'nahin bataya', 'nahi batayi', 'nahi bola', 'kuch nahi bataya', 'skip', 'chhodo',
  'chhodiye', 'chodo', 'chodiye', 'aage badho', 'aage chalo', 'dont know', 'don t know', 'not sure', 'no idea',
  'पता नहीं', 'नहीं पता', 'मालूम नहीं', 'नहीं मालूम', 'नहीं बताया', 'नहीं बताई', 'नहीं बोला', 'छोडो', 'छोडिए', 'छोडिये', 'आगे बढो',
];

function isSkipAnswer(text) {
  const n = ` ${normalize(text)} `;
  if (SKIP_PHRASES.some((p) => n.includes(` ${p} `) || n.includes(` ${p}`))) return true;
  // A bare "nahi" / "no" with no number also means the agent didn't say it.
  const toks = tokenize(text);
  return toks.length > 0 && toks.every((t) => isW(t, 'no') || isW(t, 'negation') || ['ji', 'जी'].includes(t.w));
}

// Keep the list of fields the user said the agent never mentioned in step with the values.
function withNotMentioned(fields, add) {
  const nm = new Set(Array.isArray(fields.notMentioned) ? fields.notMentioned.filter((k) => FOLLOWUP_FIELDS.includes(k)) : []);
  if (add) nm.add(add);
  for (const k of [...nm]) if (fields[k] != null) nm.delete(k);
  return { ...fields, notMentioned: [...nm] };
}

/**
 * Answer to one follow-up question about `field`.
 * Returns { fields, skipped, understood }.
 */
function parseFollowup(current, text, field) {
  const base = withNotMentioned({ ...emptyFields(), ...(current || {}) });
  if (!FOLLOWUP_FIELDS.includes(field)) return { fields: base, skipped: false, understood: false };
  const raw = tokenize(text);
  const hasNum = raw.some(isNum);
  if (!hasNum && isSkipAnswer(text)) {
    return { fields: withNotMentioned(base, field), skipped: true, understood: true };
  }
  // Give the answer its context, so "2 mahina" after "byaaj kitna?" is a rate, not a duration.
  const context = { rate: 'byaaj', emi: 'kisht', tenureMonths: '' }[field];
  const { found, leftover } = extractFromTokens(tokenize(`${context} ${text}`), { correction: true });
  const next = { ...base, ...found };
  if (found.rate != null && found.rateUnit == null) next.rateUnit = base.rateUnit;
  if (next[field] == null && leftover.length) {
    const v = leftover[0].v;
    if (field === 'rate' && v > 0 && v <= 100) { next.rate = v; next.rateUnit = parseUnit(text); }
    if (field === 'emi' && v >= 50) next.emi = v;
    if (field === 'tenureMonths' && v > 0 && v <= 600) next.tenureMonths = parseUnit(text) === 'year' ? Math.round(v * 12) : v;
  }
  const fields = withNotMentioned(next);
  return { fields, skipped: false, understood: fields[field] != null };
}

module.exports = {
  FIELDS, FOLLOWUP_FIELDS, emptyFields, parsePromise, classifyYesNo, parseUnit, applyCorrection, applyUnit,
  parseFollowup, isSkipAnswer, withNotMentioned,
};
