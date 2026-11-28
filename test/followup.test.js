'use strict';
// Follow-up questions for missing interest / instalment / duration.
// Runs the real browser loop (public/followups.js) against the real server-side parsing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { askFollowUps } = require('../public/followups');
const { parsePromise, parseFollowup, withNotMentioned, isSkipAnswer } = require('../src/parse');
const { M, readback } = require('../src/speech');
const { analyze } = require('../src/compare');
const { DEMO_PAPER, DEMO_PROMISE_TEXT } = require('../src/demo');

// Simulate a user: answers are given in order; records what the app said.
async function run(promiseText, answers) {
  const said = [];
  const queue = [...answers];
  const out = await askFollowUps(parsePromise(promiseText), {
    messages: M,
    speak: async (msg) => { said.push(msg.roman); },
    ask: async () => (queue.length ? queue.shift() : 'pata nahi'),
    // Same as the server: parseFollowup, then keep notMentioned in step.
    parse: async (text, field, fields) => {
      const r = parseFollowup(fields, text, field);
      return { ...r, fields: withNotMentioned(r.fields) };
    },
  });
  return { ...out, said, unused: queue };
}

test('"agent said 10k loan": asks interest first, then instalment, then duration', async () => {
  const r = await run('agent said 10k loan', ['2 pratishat mahina', 'paanch hazaar', 'ek saal']);
  assert.deepEqual(r.asked, ['rate', 'emi', 'tenureMonths']);
  assert.match(r.said[0], /^Agent ne byaaj kitna bataya\? Jaise, 2 pratishat mahina/);
  assert.equal(r.fields.amount, 10000);
  assert.equal(r.fields.rate, 2);
  assert.equal(r.fields.rateUnit, 'month');
  assert.equal(r.fields.emi, 5000);
  assert.equal(r.fields.tenureMonths, 12);
  assert.deepEqual(r.fields.notMentioned, []);
});

test('"pata nahi" skips the field and marks it as not mentioned', async () => {
  const r = await run('agent said 10k loan', ['pata nahi', 'पता नहीं', '12 mahine']);
  assert.deepEqual(r.asked, ['rate', 'emi', 'tenureMonths']);
  assert.equal(r.fields.rate, null);
  assert.equal(r.fields.emi, null);
  assert.deepEqual(r.fields.notMentioned.sort(), ['emi', 'rate']);
  assert.equal(r.fields.tenureMonths, 12);
  assert.match(readback(r.fields).roman, /Byaaj: agent ne nahi bataya\. Kisht: agent ne nahi batayi/);
});

test('skip button value and other skip phrases', () => {
  for (const t of ['pata nahi', 'Pata nahin', 'nahi pata', 'maloom nahi', 'agent ne nahi bataya', 'chhodiye', 'skip', 'nahi', 'ji nahi', 'पता नहीं', 'नहीं पता', 'मालूम नहीं', 'छोड़िए']) {
    assert.ok(isSkipAnswer(t), t);
  }
  for (const t of ['2 pratishat', 'do saal', 'paanch hazaar']) assert.ok(!isSkipAnswer(t), t);
});

test('never more than three follow-up questions', async () => {
  // Nothing understood: rate asked twice, then instalment once — 3 in total, duration never asked.
  const r = await run('agent said 10k loan', ['hmm', 'kya', 'acha', 'theek', 'ok']);
  assert.equal(r.asked.length, 3);
  assert.deepEqual(r.asked, ['rate', 'rate', 'emi']);
  assert.match(r.said[1], /^Maaf kijiye, samajh nahi aaya\. Agent ne byaaj kitna bataya\?/);
  assert.equal(r.fields.tenureMonths, null);
});

test('only missing fields are asked; full promise asks nothing', async () => {
  const one = await run('pachaas hazaar ka loan, kisht 4700, 12 mahine', ['2 pratishat mahina']);
  assert.deepEqual(one.asked, ['rate']);
  const none = await run(DEMO_PROMISE_TEXT, []);
  assert.deepEqual(none.asked, []);
});

test('rate answer without unit stays unclear (app then asks "har mahine ya saal ka?")', async () => {
  const r = await run('agent said 10k loan', ['do pratishat', 'pata nahi', 'pata nahi']);
  assert.equal(r.fields.rate, 2);
  assert.equal(r.fields.rateUnit, null);
});

test('"2 mahina" after the interest question is a rate, not a duration', () => {
  const r = parseFollowup(parsePromise('10k loan'), '2 mahina', 'rate');
  assert.equal(r.fields.rate, 2);
  assert.equal(r.fields.rateUnit, 'month');
  assert.equal(r.fields.tenureMonths, null);
});

test('interest skipped: comparison still runs and warns first that the agent did not mention it', () => {
  const promise = withNotMentioned(parsePromise('agent said 10k loan'), 'rate');
  const a = analyze(promise, DEMO_PAPER);
  const rate = a.rows.find((r) => r.key === 'rate');
  assert.equal(rate.status, 'orange');
  assert.equal(rate.warning, true);
  assert.equal(rate.promise, 'Agent ne nahi bataya');
  assert.equal(a.script[0].roman, 'Dhyaan dijiye.');
  assert.equal(a.script[1].key, 'rate');
  assert.match(a.script[1].roman, /Agent ne byaaj bataya hi nahi\. Yeh apne aap mein khatre ki baat hai\. Kaagaz mein saal ka 36% likha hai\./);
  // Not repeated in the generic "unclear" line.
  assert.ok(!a.script.some((s) => /saaf nahi hain:.*Byaaj/.test(s.roman)));
  assert.match(a.summary.roman, /Agent ne byaaj nahi bataya/);
  assert.match(a.summary.roman, /Faisla aapka hai\.$/);
  assert.doesNotMatch(a.script.map((s) => s.roman + s.hi).join(' '), /sign|साइन/i);
  assert.equal(a.counts.warnings, 1);
});

test('demo is unchanged by follow-ups (all fields given)', () => {
  const a = analyze(parsePromise(DEMO_PROMISE_TEXT), DEMO_PAPER);
  assert.equal(a.counts.warnings, 0);
  assert.match(a.script[1].roman, /Agent ne 2% mahina bataya/);
});
