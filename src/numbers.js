'use strict';
// Normalise messy Hindi / Hinglish / English speech text and collapse spoken
// numbers ("dedh lakh", "do pratishat", "saadhe teen hazaar", "50,000") into
// numeric tokens.
const L = require('./lexicon');

const NUMBER_WORDS = new Map();
L.ROMAN_NUMBERS.forEach((v, n) => v.split(' ').forEach((w) => NUMBER_WORDS.set(w, n)));
L.DEVA_NUMBERS.forEach((v, n) => v.split(' ').forEach((w) => NUMBER_WORDS.set(w, n)));
Object.entries(L.ENGLISH_NUMBERS).forEach(([w, n]) => NUMBER_WORDS.set(w, n));

function normalize(text) {
  let t = String(text == null ? '' : text);
  t = t.normalize('NFD')
    .replace(/़/g, '') // Devanagari nukta: ज़ → ज, ड़ → ड
    .replace(/ँ/g, 'ं') // chandrabindu → anusvara: हाँ → हां
    .replace(/[̀-ͯ]/g, '') // Latin accents
    .normalize('NFC');
  t = t.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
  t = t.toLowerCase();
  t = t.replace(/₹/g, ' rs ');
  t = t.replace(/(\d),(?=\d{2,3}\b)/g, '$1'); // 50,000 / 1,50,000
  t = t.replace(/(\d),(?=\d{2,3}\b)/g, '$1'); // second pass for lakh grouping
  t = t.replace(/\bper\s*cent\b/g, ' percent ');
  t = t.replace(/\bp\.\s*a\.?/g, ' pa ').replace(/\bp\.\s*m\.?/g, ' pm ');
  t = t.replace(/%/g, ' % ');
  t = t.replace(/(\d)([a-zऀ-ॿ])/g, '$1 $2').replace(/([a-zऀ-ॿ])(\d)/g, '$1 $2');
  t = t.replace(/\.(?!\d)|(?<!\d)\./g, ' ');
  t = t.replace(/[।॥,!?;:"'“”‘’()[\]{}\-–—/\\|*_~]/g, ' ');
  return t.trim();
}

function lexWord(w) {
  if (/^\d+(\.\d+)?$/.test(w)) return { kind: 'num', value: parseFloat(w), digit: true };
  if (NUMBER_WORDS.has(w)) return { kind: 'num', value: NUMBER_WORDS.get(w), ambiguous: L.AMBIGUOUS.has(w) };
  if (w in L.FRACTIONS) return { kind: 'num', value: L.FRACTIONS[w] };
  if (w in L.MULTIPLIERS) return { kind: 'mult', value: L.MULTIPLIERS[w] };
  if (w in L.MODIFIERS) return { kind: 'mod', value: L.MODIFIERS[w] };
  return null;
}

// Is word w something that makes an ambiguous number word ("do", "saath") a number?
function supportsNumber(w) {
  if (!w) return false;
  const lx = lexWord(w);
  if (lx && (lx.kind === 'mult' || (lx.kind === 'num' && !lx.ambiguous))) return true;
  return L.WORDS.percent.has(w) || L.WORDS.month.has(w) || L.WORDS.year.has(w) || L.WORDS.currency.has(w);
}

function isUnitWord(w) {
  return !!w && (L.WORDS.percent.has(w) || L.WORDS.month.has(w) || L.WORDS.year.has(w));
}

/**
 * Tokenise text. Returns tokens of shape
 *   { t: 'num', v: Number, raw: String }  or  { t: 'w', w: String }
 */
function tokenize(text) {
  const words = normalize(text).split(/\s+/).filter(Boolean);
  const out = [];
  let i = 0;
  while (i < words.length) {
    const lx = lexWord(words[i]);
    const next = lexWord(words[i + 1]);
    const startsNumber = lx && (
      (lx.kind === 'num' && (!lx.ambiguous || supportsNumber(words[i + 1]))) ||
      (lx.kind === 'mod' && next && (next.kind === 'num' || next.kind === 'mult')) ||
      lx.kind === 'mult'
    );
    if (!startsNumber) {
      // "k" after a digit = thousand: "50k"
      if (words[i] === 'k' && out.length && out[out.length - 1].t === 'num') out[out.length - 1].v *= 1000;
      else out.push({ t: 'w', w: words[i] });
      i++;
      continue;
    }
    // Parse one run of number words (Indian system: lakh, hazaar, sau).
    let total = 0;
    let cur = null;
    let mod = 0;
    let lastMult = 0;
    const start = i;
    while (i < words.length) {
      const x = lexWord(words[i]);
      if (!x) break;
      if (x.kind === 'num') {
        const v = x.value + mod;
        if (cur === null) {
          if (lastMult > 0) {
            // After "hazaar"/"sau" only join a real compound: "do lakh PACHAAS hazaar",
            // "paanch sau PACHAAS" — not "pachaas hazaar EK saal".
            const nx = lexWord(words[i + 1]);
            const joins = (nx && nx.kind === 'mult' && nx.value < lastMult) ||
              (lastMult === 100 && v < 100 && !isUnitWord(words[i + 1]) && !x.ambiguous);
            if (!joins) break;
          }
          cur = v;
        } else if (cur >= 20 && cur < 100 && cur % 10 === 0 && v < 10 && !x.digit) {
          cur += v; // "twenty five"
        } else {
          break; // two separate numbers side by side
        }
        mod = 0;
      } else if (x.kind === 'mult') {
        if (cur === null) {
          if (total > 0) break;
          cur = 1 + mod; // "lakh" alone = 1 lakh, "sava lakh" = 1.25 lakh
          mod = 0;
        }
        total += cur * x.value;
        cur = null;
        lastMult = x.value;
      } else if (x.kind === 'mod') {
        if (cur !== null || lastMult > 0) break; // modifier starts the next number
        mod = x.value;
      }
      i++;
    }
    if (i === start) { out.push({ t: 'w', w: words[i] }); i++; continue; }
    const value = Math.round((total + (cur || 0)) * 100) / 100;
    out.push({ t: 'num', v: value, raw: words.slice(start, i).join(' ') });
  }
  return out;
}

module.exports = { normalize, tokenize, lexWord };
