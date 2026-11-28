'use strict';
// Compare what the agent promised with what the paper says, field by field.
// green = matches, orange = unclear / missing, red = mismatch.
// Spoken script: mismatches (most serious first) → unclear → red flags → summary.
// It never says "sign" or "don't sign".
const { computeLoan, annualNominal } = require('./calc');
const { inr, pct, ratePhrase, COLLATERAL } = require('./speech');

const LABELS = {
  rate: { hi: 'ब्याज', roman: 'Byaaj' },
  amount: { hi: 'लोन की रकम', roman: 'Loan ki rakam' },
  emi: { hi: 'किस्त', roman: 'Kisht (EMI)' },
  tenure: { hi: 'समय', roman: 'Samay' },
  total: { hi: 'कुल चुकाना', roman: 'Kul chukana' },
  collateral: { hi: 'गिरवी', roman: 'Girvi' },
  guarantor: { hi: 'गारंटर', roman: 'Guarantor' },
};
const SEVERITY = { rate: 100, guarantor: 90, collateral: 85, amount: 70, total: 65, emi: 60, tenure: 50 };
const ORDER = ['rate', 'amount', 'emi', 'tenure', 'total', 'collateral', 'guarantor'];

const relDiff = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1);
const money = (v) => (v == null ? null : `₹${inr(v)}`);

function rateDisplay(f) {
  if (f.rate == null) return null;
  const r = ratePhrase(f.rate, f.rateUnit).roman;
  const a = annualNominal(f.rate, f.rateUnit);
  return f.rateUnit === 'month' ? `${r} (= saal ka ${pct(a)}%)` : r;
}
const collateralDisplay = (c) => (c ? (COLLATERAL[c] || COLLATERAL.other).roman : null);
const guarantorDisplay = (g) => (g == null ? null : g ? 'Chahiye' : 'Nahi chahiye');

function row(key, promise, paper, status, speech, extra = {}) {
  return { key, label: LABELS[key], promise, paper, status, severity: SEVERITY[key], speech: speech || null, ...extra };
}
const NOT_SAID = 'Agent ne nahi bataya';

function compareFields(pr, pa, cPr, cPa) {
  const rows = [];
  const notSaid = (k) => Array.isArray(pr.notMentioned) && pr.notMentioned.includes(k);

  // Interest rate — compared as yearly rate.
  {
    const a = annualNominal(pr.rate, pr.rateUnit);
    const b = annualNominal(pa.rate, pa.rateUnit);
    let status = 'orange';
    let speech = null;
    if (a != null && b != null) {
      status = Math.abs(a - b) <= 0.5 ? 'green' : 'red';
      if (status === 'red') {
        const p = ratePhrase(pr.rate, pr.rateUnit);
        const q = ratePhrase(pa.rate, pa.rateUnit);
        speech = {
          hi: `एजेंट ने ${p.hi} बताया, लेकिन कागज़ में ${q.hi} लिखा है।`,
          roman: `Agent ne ${p.roman} bataya, lekin kaagaz mein ${q.roman} likha hai.`,
        };
        if (pr.rateUnit !== pa.rateUnit) {
          speech.hi += ` यानी एजेंट की बात से साल का ${pct(a)} प्रतिशत होता, कागज़ में ${pct(b)} प्रतिशत है।`;
          speech.roman += ` Yaani agent ki baat se saal ka ${pct(a)}% hota, kaagaz mein ${pct(b)}% hai.`;
        }
      }
    }
    if (pr.rate == null) {
      // The agent never mentioned the interest: a warning sign in itself.
      const q = pa.rate != null ? ratePhrase(pa.rate, pa.rateUnit) : null;
      speech = {
        hi: `एजेंट ने ब्याज बताया ही नहीं। यह अपने आप में खतरे की बात है।${q ? ` कागज़ में ${q.hi} लिखा है।` : ''}`,
        roman: `Agent ne byaaj bataya hi nahi. Yeh apne aap mein khatre ki baat hai.${q ? ` Kaagaz mein ${q.roman} likha hai.` : ''}`,
      };
      rows.push(row('rate', NOT_SAID, rateDisplay(pa), 'orange', speech, { warning: true, badge: { hi: '⚠ एजेंट ने नहीं बताया', roman: 'Agent did not say' } }));
    } else {
      rows.push(row('rate', rateDisplay(pr), rateDisplay(pa), status, speech));
    }
  }

  // Loan amount.
  {
    let status = 'orange';
    let speech = null;
    if (pr.amount != null && pa.amount != null) {
      status = relDiff(pr.amount, pa.amount) <= 0.01 ? 'green' : 'red';
      if (status === 'red') {
        speech = {
          hi: `एजेंट ने ${inr(pr.amount)} रुपये का लोन बताया, लेकिन कागज़ में ${inr(pa.amount)} रुपये लिखा है।`,
          roman: `Agent ne ₹${inr(pr.amount)} ka loan bataya, lekin kaagaz mein ₹${inr(pa.amount)} likha hai.`,
        };
      }
    }
    rows.push(row('amount', money(pr.amount), money(pa.amount), status, speech));
  }

  // Instalment (given or calculated).
  {
    const a = cPr.emi;
    const b = cPa.emi;
    let status = 'orange';
    let speech = null;
    if (a != null && b != null) {
      const d = relDiff(a, b);
      status = d <= 0.01 ? 'green' : d <= 0.05 ? 'orange' : 'red';
      if (status === 'red') {
        speech = {
          hi: `एजेंट के हिसाब से किस्त ${inr(a)} रुपये होती, लेकिन कागज़ के हिसाब से किस्त ${inr(b)} रुपये है।`,
          roman: `Agent ke hisaab se kisht ₹${inr(a)} hoti, lekin kaagaz ke hisaab se kisht ₹${inr(b)} hai.`,
        };
      }
    }
    const tag = (c) => (c.emiSource && c.emiSource !== 'given' ? ' (hisaab se)' : '');
    rows.push(row('emi', a != null ? money(a) + tag(cPr) : notSaid('emi') ? NOT_SAID : null, b != null ? money(b) + tag(cPa) : null, status, speech));
  }

  // Duration.
  {
    let status = 'orange';
    let speech = null;
    if (pr.tenureMonths != null && pa.tenureMonths != null) {
      status = pr.tenureMonths === pa.tenureMonths ? 'green' : 'red';
      if (status === 'red') {
        speech = {
          hi: `एजेंट ने ${pct(pr.tenureMonths)} महीने बताए, लेकिन कागज़ में ${pct(pa.tenureMonths)} महीने लिखे हैं।`,
          roman: `Agent ne ${pct(pr.tenureMonths)} mahine bataye, lekin kaagaz mein ${pct(pa.tenureMonths)} mahine likhe hain.`,
        };
      }
    }
    const m = (v) => (v == null ? null : `${pct(v)} mahine`);
    rows.push(row('tenure', m(pr.tenureMonths) || (notSaid('tenureMonths') ? NOT_SAID : null), m(pa.tenureMonths), status, speech));
  }

  // Total repayment (calculated).
  {
    const a = cPr.totalPaid;
    const b = cPa.totalPaid;
    let status = 'orange';
    let speech = null;
    if (a != null && b != null) {
      const d = relDiff(a, b);
      status = d <= 0.01 ? 'green' : d <= 0.05 ? 'orange' : 'red';
      if (status === 'red') {
        speech = {
          hi: `कुल चुकाना: एजेंट की बात से लगभग ${inr(a)} रुपये, लेकिन कागज़ के हिसाब से ${inr(b)} रुपये।`,
          roman: `Kul chukana: agent ki baat se lagbhag ₹${inr(a)}, lekin kaagaz ke hisaab se ₹${inr(b)}.`,
        };
      }
    }
    rows.push(row('total', money(a), money(b), status, speech));
  }

  // Collateral.
  {
    let status = 'orange';
    let speech = null;
    if (pr.collateral && pa.collateral) {
      status = pr.collateral === pa.collateral ? 'green' : 'red';
      if (status === 'red') {
        const p = COLLATERAL[pr.collateral] || COLLATERAL.other;
        const q = COLLATERAL[pa.collateral] || COLLATERAL.other;
        speech = pr.collateral === 'none'
          ? { hi: `एजेंट ने कहा कुछ गिरवी नहीं रखना, लेकिन कागज़ में ${q.hi} गिरवी लिखा है।`, roman: `Agent ne kaha kuch girvi nahi rakhna, lekin kaagaz mein ${q.roman.toLowerCase()} girvi likha hai.` }
          : { hi: `एजेंट ने गिरवी में ${p.hi} बताया, लेकिन कागज़ में ${q.hi} लिखा है।`, roman: `Agent ne girvi mein ${p.roman.toLowerCase()} bataya, lekin kaagaz mein ${q.roman.toLowerCase()} likha hai.` };
      }
    }
    const paperText = collateralDisplay(pa.collateral) && pa.collateralDetail ? `${collateralDisplay(pa.collateral)} (${pa.collateralDetail})` : collateralDisplay(pa.collateral);
    rows.push(row('collateral', collateralDisplay(pr.collateral), paperText, status, speech));
  }

  // Guarantor.
  {
    let status = 'orange';
    let speech = null;
    if (pr.guarantor != null && pa.guarantor != null) {
      if (pr.guarantor === pa.guarantor) status = 'green';
      else if (!pr.guarantor && pa.guarantor) {
        status = 'red';
        speech = { hi: 'एजेंट ने कहा गारंटर नहीं चाहिए, लेकिन कागज़ में गारंटर ज़रूरी है।', roman: 'Agent ne kaha guarantor nahi chahiye, lekin kaagaz mein guarantor zaroori hai.' };
      }
      // Promised a guarantor but paper has none: not a danger, stays orange.
    }
    rows.push(row('guarantor', guarantorDisplay(pr.guarantor), guarantorDisplay(pa.guarantor), status, speech));
  }

  return ORDER.map((k) => rows.find((r) => r.key === k));
}

function flagSpeech(c, paper) {
  const item = paper.collateral && paper.collateral !== 'none' ? COLLATERAL[paper.collateral] || COLLATERAL.other : { hi: 'सामान', roman: 'saamaan' };
  switch (c.type) {
    case 'auction':
      return { hi: `किस्त छूटने पर गिरवी रखा ${item.hi} नीलाम किया जा सकता है।`, roman: `Kisht chhootne par girvi rakha ${item.roman.toLowerCase()} neelaam kiya ja sakta hai.` };
    case 'guarantor_liability':
      return { hi: 'गारंटर को आपका पूरा बकाया चुकाना पड़ सकता है।', roman: 'Guarantor ko aapka poora bakaaya chukaana pad sakta hai.' };
    case 'penalty': {
      let hi = 'देर से किस्त देने पर जुर्माना है';
      let roman = 'Der se kisht dene par jurmaana hai';
      if (c.amount) { hi += ` — हर बार ${inr(c.amount)} रुपये`; roman += ` — har baar ₹${inr(c.amount)}`; }
      if (c.percent) { hi += `, और ${pct(c.percent)} प्रतिशत महीना अतिरिक्त ब्याज`; roman += `, aur ${pct(c.percent)}% mahina extra byaaj`; }
      return { hi: hi + '।', roman: roman + '.' };
    }
    case 'prepayment': {
      let hi = 'लोन जल्दी चुकाने पर भी चार्ज लगेगा';
      let roman = 'Loan jaldi chukaane par bhi charge lagega';
      if (c.percent) { hi += ` — बाकी रकम का ${pct(c.percent)} प्रतिशत`; roman += ` — baaki rakam ka ${pct(c.percent)}%`; }
      return { hi: hi + '।', roman: roman + '.' };
    }
    case 'fee':
      return c.amount
        ? { hi: `प्रोसेसिंग फीस ${inr(c.amount)} रुपये है, जो लोन में से पहले ही काट ली जाएगी।`, roman: `Processing fee ₹${inr(c.amount)} hai, jo loan mein se pehle hi kaat li jaayegi.` }
        : { hi: 'लोन पर अलग से फीस लिखी है।', roman: 'Loan par alag se fees likhi hai.' };
    default:
      return { hi: 'एक और शर्त ध्यान देने लायक है।', roman: 'Ek aur shart dhyaan dene laayak hai.' };
  }
}

const FLAG_ORDER = { auction: 1, guarantor_liability: 2, penalty: 3, prepayment: 4, fee: 5, other: 6 };

function analyze(promise, paper) {
  const pr = promise || {};
  const pa = paper || {};
  // Fee is a cost of the loan on paper; the agent's promise is taken at face value.
  const cPr = computeLoan({ ...pr, processingFee: 0 }, { stated: true });
  const cPa = computeLoan(pa);
  const rows = compareFields(pr, pa, cPr, cPa);

  const flags = (pa.clauses || [])
    .slice()
    .sort((a, b) => (FLAG_ORDER[a.type] || 9) - (FLAG_ORDER[b.type] || 9))
    .map((c) => ({ type: c.type, quote: c.quote || '', ...flagSpeech(c, pa) }));
  if (pa.processingFee && !flags.some((f) => f.type === 'fee')) {
    flags.push({ type: 'fee', quote: '', ...flagSpeech({ type: 'fee', amount: pa.processingFee }, pa) });
  }

  const reds = rows.filter((r) => r.status === 'red').sort((a, b) => b.severity - a.severity);
  const warnings = rows.filter((r) => r.warning); // e.g. the agent never mentioned the interest
  const attention = [...reds, ...warnings].sort((a, b) => b.severity - a.severity);
  const oranges = rows.filter((r) => r.status === 'orange' && !r.warning);
  const script = [];

  if (attention.length) {
    script.push({ hi: 'ध्यान दीजिए।', roman: 'Dhyaan dijiye.' });
    attention.forEach((r) => script.push({ ...r.speech, key: r.key }));
  }
  if (oranges.length) {
    script.push({
      hi: `ये बातें साफ़ नहीं हैं: ${oranges.map((r) => r.label.hi).join(', ')}।`,
      roman: `Yeh baatein saaf nahi hain: ${oranges.map((r) => r.label.roman).join(', ')}.`,
    });
  }
  if (flags.length) {
    script.push({ hi: 'कागज़ में ये शर्तें भी हैं।', roman: 'Kaagaz mein yeh sharten bhi hain.' });
    flags.forEach((f, i) => script.push({ hi: f.hi, roman: f.roman, flag: i }));
  }

  const sumHi = [];
  const sumRo = [];
  if (reds.length === 1) {
    sumHi.push('कुल मिलाकर, 1 बात एजेंट की बात से मेल नहीं खाती।');
    sumRo.push('Kul milaakar, 1 baat agent ki baat se mel nahi khaati.');
  } else if (reds.length > 1) {
    sumHi.push(`कुल मिलाकर, ${reds.length} बातें एजेंट की बात से मेल नहीं खातीं।`);
    sumRo.push(`Kul milaakar, ${reds.length} baatein agent ki baat se mel nahi khaatin.`);
  }
  if (warnings.length) {
    sumHi.push('एजेंट ने ब्याज नहीं बताया, इसलिए ब्याज का मिलान नहीं हो सका।');
    sumRo.push('Agent ne byaaj nahi bataya, isliye byaaj ka milaan nahi ho saka.');
  }
  if (!reds.length && !warnings.length) {
    sumHi.push('एजेंट की बताई बातें कागज़ से मेल खाती हैं।');
    sumRo.push('Agent ki batayi baatein kaagaz se mel khaati hain.');
  }
  if (cPa.totalPaid != null) {
    sumHi.push(`कागज़ के हिसाब से ${pct(cPa.tenureMonths)} महीने में कुल लगभग ${inr(cPa.totalPaid)} रुपये देने होंगे।`);
    sumRo.push(`Kaagaz ke hisaab se ${pct(cPa.tenureMonths)} mahine mein kul lagbhag ₹${inr(cPa.totalPaid)} dene honge.`);
  }
  if (cPa.realYearly != null) {
    sumHi.push(`फीस मिलाकर असली सालाना ब्याज लगभग ${Math.round(cPa.realYearly)} प्रतिशत है।`);
    sumRo.push(`Fees milaakar asli saalana byaaj lagbhag ${Math.round(cPa.realYearly)}% hai.`);
  }
  sumHi.push('जो बात साफ़ नहीं, उसका जवाब एजेंट से लिखित में माँगिए। फ़ैसला आपका है।');
  sumRo.push('Jo baat saaf nahi, uska jawaab agent se likhit mein maangiye. Faisla aapka hai.');
  const summary = { hi: sumHi.join(' '), roman: sumRo.join(' ') };
  script.push(summary);

  return {
    rows,
    flags,
    summary,
    script,
    counts: { red: reds.length, orange: oranges.length + warnings.length, green: rows.length - reds.length - oranges.length - warnings.length, flags: flags.length, warnings: warnings.length },
    calc: { promise: cPr, paper: cPa },
  };
}

module.exports = { analyze };
