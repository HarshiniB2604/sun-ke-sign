'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { emiReducing, emiFlat, solveMonthlyRate, computeLoan } = require('../src/calc');
const { analyze } = require('../src/compare');
const { DEMO_PAPER, DEMO_PROMISE_TEXT } = require('../src/demo');
const { parsePromise } = require('../src/parse');

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('EMI formulas', () => {
  near(emiReducing(50000, 36, 12), 5023.1, 0.5);
  near(emiFlat(50000, 24, 12), 5166.67, 0.5);
  near(emiReducing(12000, 0, 12), 1000, 0.001);
});

test('IRR solver recovers the rate', () => {
  near(solveMonthlyRate(50000, emiReducing(50000, 36, 12), 12) * 100, 3, 0.001);
});

test('demo paper: real yearly rate includes the fee', () => {
  const c = computeLoan(DEMO_PAPER);
  assert.equal(c.annualRate, 36);
  near(c.totalPaid, 5023 * 12 + 1500, 0.01);
  // Like for like with the paper's plain yearly rate: monthly rate on money received × 12.
  assert.ok(c.realMonthlyRate > 3.4 && c.realMonthlyRate < 3.6, `monthly ${c.realMonthlyRate}`);
  near(c.realYearly, c.realMonthlyRate * 12, 0.05);
  assert.ok(c.realYearly > 41.5 && c.realYearly < 42.8, `yearly ${c.realYearly}`);
  // Compounded rate is still available but must be labelled as compounded in the working.
  assert.ok(c.realCompounded > 50 && c.realCompounded < 53, `compounded ${c.realCompounded}`);
  const compoundedSteps = c.steps.filter((s) => /\(1 \+/.test(s.math || ''));
  assert.equal(compoundedSteps.length, 1);
  assert.match(compoundedSteps[0].text + compoundedSteps[0].math, /compounded/i);
  assert.ok(c.steps.some((s) => /× 12 = 42\.\d+% saal$/.test(s.math || '')), 'shows monthly × 12 step');
  assert.ok(c.steps.some((s) => /₹50,000 − ₹1,500 = ₹48,500/.test(s.math || '')), 'shows money received step');
});

test('no fee: real yearly rate equals the stated plain yearly rate', () => {
  const c = computeLoan({ amount: 50000, rate: 36, rateUnit: 'year', tenureMonths: 12 });
  near(c.realYearly, 36, 0.05);
});

test('unclear unit gives no annual rate', () => {
  const c = computeLoan({ amount: 50000, rate: 2, rateUnit: null, tenureMonths: 12 });
  assert.equal(c.annualRate, null);
  assert.deepEqual(c.unclear, ['rateUnit']);
});

test('demo comparison: mismatches spoken first, most serious first, no sign advice', () => {
  const a = analyze(parsePromise(DEMO_PROMISE_TEXT), DEMO_PAPER);
  const byKey = Object.fromEntries(a.rows.map((r) => [r.key, r.status]));
  assert.equal(byKey.rate, 'red');
  assert.equal(byKey.guarantor, 'red');
  assert.equal(byKey.emi, 'red');
  assert.equal(byKey.amount, 'green');
  assert.equal(byKey.collateral, 'green');
  assert.equal(byKey.tenure, 'green');
  assert.equal(a.script[0].roman, 'Dhyaan dijiye.');
  assert.match(a.script[1].roman, /Agent ne 2% mahina bataya, lekin kaagaz mein saal ka 36% likha hai/);
  assert.equal(a.script[2].key, 'guarantor');
  assert.ok(a.flags.some((f) => f.type === 'auction'));
  assert.ok(a.flags.some((f) => f.type === 'guarantor_liability'));
  const all = a.script.map((s) => s.roman + ' ' + s.hi).join(' ');
  assert.doesNotMatch(all, /sign|साइन/i);
  // Spoken summary uses the like-for-like rate (~42%), not the compounded ~51%.
  assert.match(a.summary.roman, /asli saalana byaaj lagbhag 42%/);
  assert.doesNotMatch(a.summary.roman, /51%/);
  assert.match(a.summary.roman, /Faisla aapka hai\.$/);
});

test('analyze never throws on empty input', () => {
  const a = analyze({}, {});
  assert.ok(a.rows.every((r) => r.status === 'orange'));
});

test("agent's promise shows one yearly figure everywhere: stated monthly rate × 12", () => {
  const promise = parsePromise(DEMO_PROMISE_TEXT);
  const a = analyze(promise, DEMO_PAPER);
  const expected = promise.rate * 12; // 2% × 12 = 24%
  assert.equal(expected, 24);
  const cPr = a.calc.promise;
  // Results screen (big number) and comparison use this figure.
  assert.equal(cPr.realYearly, expected);
  assert.equal(cPr.annualRate, expected);
  // No back-calculated or compounded figure for the promise.
  assert.equal(cPr.realMonthlyRate, null);
  assert.equal(cPr.realCompounded, null);
  // Mismatch line, results row and working all show 24%.
  const rateLine = a.script.find((s) => s.key === 'rate');
  assert.match(rateLine.roman, new RegExp(`saal ka ${expected}% hota`));
  assert.match(a.rows.find((r) => r.key === 'rate').promise, new RegExp(`saal ka ${expected}%`));
  assert.ok(cPr.steps.some((s) => (s.math || '').includes(`= ${expected}% saal`)));
  // Every yearly % shown for the promise is the stated figure (36% is the paper's, in the mismatch line).
  const promiseText = [rateLine.roman, a.rows.find((r) => r.key === 'rate').promise, ...cPr.steps.map((s) => s.math || '')].join(' ');
  for (const m of promiseText.matchAll(/saal ka (\d+(?:\.\d+)?)%|= (\d+(?:\.\d+)?)% saal/g)) {
    const v = Number(m[1] || m[2]);
    assert.ok(v === expected || v === DEMO_PAPER.rate, `unexpected yearly figure ${v}`);
  }
  assert.doesNotMatch(promiseText, /\b2[23](\.\d+)?%/); // no back-calculated ~23%
});
