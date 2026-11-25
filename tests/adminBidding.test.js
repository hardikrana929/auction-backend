const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getOpeningBid,
  getNextRaise,
  getBuyEligibility,
} = require("../utils/adminBidding");

const auction = {
  minimumBid: 100000,
  bidIncrement: 50000,
  bidRules: [
    { upTo: 500000, increment: 50000 },
    { upTo: null, increment: 100000 },
  ],
};

test("opening bid is the auction's minimum opening bid, whatever the player's stored price", () => {
  assert.equal(getOpeningBid({ basePrice: 200000 }, auction), 100000);
  assert.equal(getOpeningBid({ basePrice: 50000 }, auction), 100000);
});

test("each raise adds the increment of the current tier", () => {
  assert.deepEqual(getNextRaise(100000, auction), { increment: 50000, nextBid: 150000 });
  // tier boundary: at exactly 500000 the next tier applies
  assert.deepEqual(getNextRaise(500000, auction), { increment: 100000, nextBid: 600000 });
});

test("falls back to flat bidIncrement without rules", () => {
  assert.equal(getNextRaise(100000, { bidIncrement: 25000 }).nextBid, 125000);
});

test("buy is disabled when the budget is not enough", () => {
  const team = { status: "active", remainingBudget: 90000, players: [] };
  const r = getBuyEligibility({ team, amount: 100000, maxPlayersPerTeam: 5 });
  assert.equal(r.canBuy, false);
  assert.match(r.reason, /budget/i);
});

test("buy is enabled when the budget covers the bid (exactly equal too)", () => {
  const team = { status: "active", remainingBudget: 100000, players: [] };
  assert.equal(getBuyEligibility({ team, amount: 100000, maxPlayersPerTeam: 5 }).canBuy, true);
});

test("buy is disabled for a full squad, inactive team or no bid", () => {
  const full = { status: "active", remainingBudget: 1e7, players: [1, 2] };
  assert.equal(getBuyEligibility({ team: full, amount: 1, maxPlayersPerTeam: 2 }).canBuy, false);
  assert.equal(getBuyEligibility({ team: { status: "inactive", remainingBudget: 1e7 }, amount: 1 }).canBuy, false);
  assert.equal(getBuyEligibility({ team: full, amount: 0, maxPlayersPerTeam: 9 }).canBuy, false);
});

const purseAuction = { minimumBid: 100000, maxPlayersPerTeam: 15, requiredPlayersPerTeam: 11 };

test("reserve rule: buy is disabled when the bid would leave too little for the rest of the squad", () => {
  // purse 1 Cr, icon + owner already in squad => max bid 92 Lac
  const team = { status: "active", remainingBudget: 10000000, players: [1, 2] };
  const within = getBuyEligibility({ team, amount: 9200000, maxPlayersPerTeam: 15, auction: purseAuction });
  assert.equal(within.canBuy, true);
  assert.equal(within.maxBid, 9200000);
  const over = getBuyEligibility({ team, amount: 9300000, maxPlayersPerTeam: 15, auction: purseAuction });
  assert.equal(over.canBuy, false);
  assert.match(over.reason, /reserved for 8 more players/);
});

test("reserve rule: enough purse but the reserve would be broken", () => {
  // purse 20 Lac, 3 in squad, 7 more needed after this one: max bid 13 Lac
  const team = { status: "active", remainingBudget: 2000000, players: [1, 2, 3] };
  assert.equal(getBuyEligibility({ team, amount: 1300000, maxPlayersPerTeam: 15, auction: purseAuction }).canBuy, true);
  assert.equal(getBuyEligibility({ team, amount: 1400000, maxPlayersPerTeam: 15, auction: purseAuction }).canBuy, false);
});

test("opening bid is the auction's minimum opening bid for every player", () => {
  assert.equal(getOpeningBid({ basePrice: 999 }, purseAuction), 100000);
  assert.equal(getOpeningBid({ basePrice: 500000 }, purseAuction), 100000);
  // changing the opening bid 1 Lac -> 2 Lac changes it for all players
  assert.equal(getOpeningBid({ basePrice: 100000 }, { ...purseAuction, minimumBid: 200000 }), 200000);
});
