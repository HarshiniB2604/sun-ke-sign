'use strict';
/* Follow-up questions for fields the user didn't mention in the agent's promise.
 * Asks for interest, then instalment, then duration — one question at a time,
 * at most `max` (3) questions in total. "Pata nahi" or the skip button marks the
 * field as "agent ne nahi bataya" and moves on. An answer that isn't understood is
 * asked once more (it counts towards the limit).
 * Shared by the browser (window.SKSFollowUps) and the Node tests (require).
 */
(function (root) {
  const ORDER = [['rate', 'askRate'], ['emi', 'askEmi'], ['tenureMonths', 'askTenure']];

  /**
   * deps: { speak(msg), ask() → text, parse(text, field, fields) → {fields, skipped, understood}, messages }
   * Returns { fields, last, asked: [field, ...] }
   */
  async function askFollowUps(fields, deps, max = 3) {
    const { speak, ask, parse, messages } = deps;
    let current = fields;
    let last = null;
    const asked = [];
    const notSaid = (f) => (current.notMentioned || []).includes(f);
    for (const [field, key] of ORDER) {
      let retried = false;
      while (current[field] == null && !notSaid(field) && asked.length < max) {
        asked.push(field);
        const msg = messages[key];
        await speak(retried
          ? { hi: `${messages.notUnderstood.hi} ${msg.hi}`, roman: `${messages.notUnderstood.roman} ${msg.roman}` }
          : msg);
        const text = await ask();
        last = await parse(text, field, current);
        current = last.fields;
        if (last.skipped || last.understood || retried) break;
        retried = true;
      }
    }
    return { fields: current, last, asked };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { askFollowUps };
  else root.SKSFollowUps = { askFollowUps };
})(typeof window !== 'undefined' ? window : globalThis);
