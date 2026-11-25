const test = require("node:test");
const assert = require("node:assert/strict");
const { isWithinRefreshGrace } = require("../utils/sessionRefresh");

const DAY = 86400;
test("a token that expired yesterday can be renewed", () => {
  const now = 1_000_000_000;
  assert.equal(isWithinRefreshGrace({ exp: now - DAY, nowSec: now, graceSec: 30 * DAY }), true);
});
test("a token that is still valid can be renewed", () => {
  const now = 1_000_000_000;
  assert.equal(isWithinRefreshGrace({ exp: now + DAY, nowSec: now, graceSec: 30 * DAY }), true);
});
test("a token expired longer ago than the grace period cannot", () => {
  const now = 1_000_000_000;
  assert.equal(isWithinRefreshGrace({ exp: now - 31 * DAY, nowSec: now, graceSec: 30 * DAY }), false);
  assert.equal(isWithinRefreshGrace({ exp: undefined, nowSec: now, graceSec: 30 * DAY }), false);
});
