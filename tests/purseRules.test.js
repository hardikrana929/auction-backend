const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getAuctionBasePrice,
  getRequiredPlayers,
  computePurseLimits,
  validatePurseConfig,
} = require("../utils/purseRules");

const CR = 10000000;
const LAC = 100000;

test("1 Cr purse, 11 players, icon + owner already in squad: 8 Lac stays reserved", () => {
  const r = computePurseLimits({ remainingBudget: CR, squadCount: 2, requiredPlayers: 11, basePrice: LAC });
  assert.equal(r.slotsAfter, 8);
  assert.equal(r.reserve, 8 * LAC);
  assert.equal(r.maxBid, CR - 8 * LAC);
});

test("buying lowers the purse and the reserve together", () => {
  // after paying 80 Lac for the first player: purse 20 Lac, squad 3
  const r = computePurseLimits({ remainingBudget: 20 * LAC, squadCount: 3, requiredPlayers: 11, basePrice: LAC });
  assert.equal(r.slotsAfter, 7);
  assert.equal(r.maxBid, 13 * LAC);
});

test("the last required player has no reserve; a full squad needs none", () => {
  assert.equal(computePurseLimits({ remainingBudget: 5 * LAC, squadCount: 10, requiredPlayers: 11, basePrice: LAC }).reserve, 0);
  assert.equal(computePurseLimits({ remainingBudget: 5 * LAC, squadCount: 14, requiredPlayers: 11, basePrice: LAC }).reserve, 0);
});

test("max bid never goes below zero", () => {
  assert.equal(computePurseLimits({ remainingBudget: 3 * LAC, squadCount: 0, requiredPlayers: 11, basePrice: LAC }).maxBid, 0);
});

test("auction base price wins; old auctions fall back to player price / minimum bid", () => {
  assert.equal(getAuctionBasePrice({ playerBasePrice: 200000, minimumBid: 100000 }, { basePrice: 500000 }), 200000);
  assert.equal(getAuctionBasePrice({ minimumBid: 100000 }, { basePrice: 500000 }), 500000);
  assert.equal(getAuctionBasePrice({ minimumBid: 100000 }, {}), 100000);
});

test("required players defaults to the max squad size", () => {
  assert.equal(getRequiredPlayers({ requiredPlayersPerTeam: 11, maxPlayersPerTeam: 15 }), 11);
  assert.equal(getRequiredPlayers({ maxPlayersPerTeam: 15 }), 15);
});

test("purse config validation", () => {
  const ok = { teamBudget: CR, playerBasePrice: LAC, minimumBid: LAC, requiredPlayersPerTeam: 11, maxPlayersPerTeam: 15 };
  assert.equal(validatePurseConfig(ok), null);
  assert.match(validatePurseConfig({ ...ok, playerBasePrice: 0 }), /greater than 0/);
  assert.match(validatePurseConfig({ ...ok, playerBasePrice: 50000 }), /minimum bid/);
  assert.match(validatePurseConfig({ ...ok, playerBasePrice: 2 * CR }), /exceed/);
  assert.match(validatePurseConfig({ ...ok, requiredPlayersPerTeam: 16 }), /cannot exceed/);
  assert.match(validatePurseConfig({ ...ok, teamBudget: 5 * LAC }), /too low/);
});
