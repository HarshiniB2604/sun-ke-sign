'use strict';
// All loan maths is done here, in code — never by an AI model.
// Every result carries `steps`, the working shown to the user.
const { inr, pct } = require('./speech');

const round2 = (x) => Math.round(x * 100) / 100;

function annualNominal(rate, unit) {
  if (rate == null || !unit) return null;
  return unit === 'month' ? rate * 12 : rate;
}

// Standard reducing-balance EMI: P·r·(1+r)^n / ((1+r)^n − 1)
function emiReducing(P, annualPct, n) {
  const r = annualPct / 1200;
  if (r === 0) return P / n;
  const g = Math.pow(1 + r, n);
  return (P * r * g) / (g - 1);
}

// Flat rate: interest charged on the full amount for the whole period.
function emiFlat(P, annualPct, n) {
  return (P + (P * annualPct * n) / 1200) / n;
}

// Monthly rate r such that the EMIs repay `net` (money actually received).
// Solved by bisection; returns null if it can't be solved.
function solveMonthlyRate(net, emi, n) {
  if (!(net > 0 && emi > 0 && n > 0)) return null;
  if (emi * n <= net) return 0;
  const pv = (r) => (r === 0 ? emi * n : (emi * (1 - Math.pow(1 + r, -n))) / r);
  let lo = 0;
  let hi = 1; // 100% per month upper bound
  if (pv(hi) > net) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > net) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * fields: { amount, rate, rateUnit, rateType, emi, tenureMonths, processingFee }
 * Returns numbers + working steps. Missing inputs give nulls, never throws.
 */
/**
 * options.stated: true for the agent's promise — the yearly rate is exactly what
 * the agent said (e.g. 2% mahina × 12 = 24%), with no back-calculated rate.
 */
function computeLoan(fields = {}, options = {}) {
  const P = fields.amount;
  const n = fields.tenureMonths;
  const fee = fields.processingFee || 0;
  const steps = [];
  const out = {
    principal: P ?? null, tenureMonths: n ?? null, fee,
    annualRate: null, monthlyRate: null, emi: null, emiSource: null,
    totalEmi: null, totalPaid: null, totalCost: null,
    realMonthlyRate: null, realYearly: null, realCompounded: null,
    steps, unclear: [],
  };

  const annual = annualNominal(fields.rate, fields.rateUnit);
  if (fields.rate != null && !fields.rateUnit) {
    out.unclear.push('rateUnit');
    steps.push({ text: `Byaaj ${pct(fields.rate)}% likha hai, lekin mahine ka ya saal ka — saaf nahi.` });
  }
  if (annual != null) {
    out.annualRate = round2(annual);
    out.monthlyRate = round2(annual / 12);
    if (fields.rateUnit === 'month') {
      steps.push({ text: 'Mahine ka byaaj → saal ka byaaj', math: `${pct(fields.rate)}% × 12 mahine = ${pct(annual)}% saal` });
    } else {
      steps.push({ text: 'Saal ka byaaj → mahine ka byaaj', math: `${pct(annual)}% ÷ 12 = ${pct(annual / 12)}% mahina` });
    }
  }

  if (fields.emi != null) {
    out.emi = round2(fields.emi);
    out.emiSource = 'given';
  } else if (P && n && annual != null) {
    const flat = fields.rateType === 'flat';
    out.emi = round2(flat ? emiFlat(P, annual, n) : emiReducing(P, annual, n));
    out.emiSource = flat ? 'flat' : 'reducing';
    steps.push(flat
      ? { text: 'Kisht nahi batayi — flat byaaj se nikaali', math: `(₹${inr(P)} + ₹${inr(P)} × ${pct(annual)}% × ${n}/12) ÷ ${n} = ₹${inr(out.emi)}` }
      : { text: 'Kisht nahi batayi — ghatte hue baaki (reducing) par byaaj maan kar nikaali', math: `EMI = P·r·(1+r)ⁿ / ((1+r)ⁿ − 1), P = ₹${inr(P)}, r = ${pct(annual / 12)}%, n = ${n} → ₹${inr(out.emi)}` });
  }

  if (out.emi != null && n) {
    out.totalEmi = round2(out.emi * n);
    out.totalPaid = round2(out.totalEmi + fee);
    steps.push({ text: 'Kul kishtein', math: `₹${inr(out.emi)} × ${n} mahine = ₹${inr(out.totalEmi)}` });
    if (fee) steps.push({ text: 'Processing fee (pehle hi kaat li jaati hai)', math: `₹${inr(fee)}` });
    if (P) {
      out.totalCost = round2(out.totalPaid - P);
      steps.push({ text: 'Loan ka kul kharcha (byaaj + fees)', math: `₹${inr(out.totalPaid)} − ₹${inr(P)} = ₹${inr(out.totalCost)}` });
    }
  }

  if (options.stated) {
    out.realYearly = out.annualRate; // one number for the promise everywhere
    return out;
  }

  if (P && n && out.emi != null) {
    const net = P - fee;
    const r = solveMonthlyRate(net, out.emi, n);
    if (r != null) {
      // Real yearly rate is calculated like the paper's rate: plain monthly × 12
      // (no compounding), so the two can be compared like for like.
      const m3 = String(Math.round(r * 100000) / 1000); // monthly % to 3 decimals so "× 12" checks out
      out.realMonthlyRate = Number(m3);
      out.realYearly = round2(Number(m3) * 12); // exactly what the working shows
      out.realCompounded = round2((Math.pow(1 + r, 12) - 1) * 100);
      if (fee) {
        steps.push({ text: 'Haath mein aane wale paise (loan − fee)', math: `₹${inr(P)} − ₹${inr(fee)} = ₹${inr(net)}` });
      }
      steps.push({
        text: 'Asli mahine ka byaaj: woh dar jis par ye kishtein haath mein aaye paise chukaati hain',
        math: `₹${inr(net)} milte hain, ${n} × ₹${inr(out.emi)} chukaate hain → ${m3}% mahina`,
      });
      steps.push({ text: 'Asli saalana byaaj (kaagaz ki tarah: mahina × 12)', math: `${m3}% × 12 = ${pct(out.realYearly)}% saal` });
      steps.push({ text: 'Compounded (byaaj par byaaj) — sirf jaankari ke liye', math: `(1 + ${m3}%)¹² − 1 = ${pct(out.realCompounded)}% saal (compounded)` });
    }
  }
  return out;
}

module.exports = { annualNominal, emiReducing, emiFlat, solveMonthlyRate, computeLoan };
