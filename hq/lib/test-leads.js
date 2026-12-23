// Which leads are tests. A test lead still alerts, still lands on the board and
// still shows under Needs you; it is only left out of the dashboard's counts.
//
// Nobody has to remember to mark one: a whole word "test" in the name or
// business ("Vega Ceramics (TEST)", "Push Test") or a +test address
// (ryan+test2@…) is enough. A real business that trips this ("Test Prep Co")
// is put right with one tick in the lead's drawer, stored as a tag that wins
// over the guess either way.

export const TEST_TAG = 'test';
export const REAL_TAG = 'not-test';

const WORD = /(^|[^a-z])tests?([^a-z]|$)/i;
const PLUS = /\+(test[^@]*|[^@]*test[\d._-]*)@/i;

export function isTestLead({ name, business, email, tags } = {}) {
  const marks = Array.isArray(tags) ? tags : [];
  if (marks.includes(REAL_TAG)) return false;
  if (marks.includes(TEST_TAG)) return true;
  return WORD.test(name || '') || WORD.test(business || '') || PLUS.test(email || '');
}
