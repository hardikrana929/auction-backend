const test = require("node:test");
const assert = require("node:assert/strict");
const { isTeamOwner, buildTeamReport, EXPORT_COLUMNS } = require("../utils/teamReport");

const team = { name: "Royals", totalBudget: 10000000, remainingBudget: 6500000 };
const auction = { name: "IPL", requiredPlayersPerTeam: 11, maxPlayersPerTeam: 15 };
const players = [
  { _id: "1", fullName: "Amit", lastName: "Shah", category: "auction", soldPrice: 1000000, role: "Bowler", contactNo: "9999999999" },
  { _id: "2", fullName: "Ravi", lastName: "Jain", category: "icon", soldPrice: 0, role: "Batsman" },
  { _id: "3", fullName: "Neel", lastName: "Patel", category: "auction", soldPrice: 2500000, role: "All Rounder" },
];

test("only the linked owner or the owner e-mail counts as the team owner", () => {
  assert.equal(isTeamOwner({ owner: "u1" }, { _id: "u1" }), true);
  assert.equal(isTeamOwner({ owner: { _id: "u1" } }, { _id: "u1" }), true);
  assert.equal(isTeamOwner({ owner: null, ownerEmail: "Own@x.com" }, { _id: "u9", email: "own@X.com" }), true);
  assert.equal(isTeamOwner({ owner: "u1", ownerEmail: "a@x.com" }, { _id: "u2", email: "b@x.com" }), false);
  assert.equal(isTeamOwner({ owner: null, ownerEmail: "" }, { _id: "u2", email: "" }), false);
});

test("report totals: spent, bought count, squad size", () => {
  const r = buildTeamReport({ team, auction, players });
  assert.equal(r.summary.spent, 3500000);
  assert.equal(r.summary.playersBought, 2);
  assert.equal(r.summary.squadSize, 3);
  assert.equal(r.summary.requiredPlayers, 11);
  assert.equal(r.summary.remainingBudget, 6500000);
});

test("icon player is listed at price 0, purchases sorted by price", () => {
  const r = buildTeamReport({ team, auction, players });
  assert.deepEqual(r.players.map((p) => p.name), ["Neel Patel", "Amit Shah", "Ravi Jain"]);
  const icon = r.players.find((p) => p.type === "icon");
  assert.equal(icon.price, 0);
  assert.equal(icon.typeLabel, "Icon player");
});

test("contact numbers are never part of the report or the Excel columns", () => {
  const r = buildTeamReport({ team, auction, players });
  assert.ok(!JSON.stringify(r).includes("9999999999"));
  assert.ok(!EXPORT_COLUMNS.some((c) => /contact|mobile|phone/i.test(c.header)));
  assert.ok(EXPORT_COLUMNS.some((c) => /purchase price/i.test(c.header)));
});

test("export columns read values from a row", () => {
  const r = buildTeamReport({ team, auction, players });
  const cells = EXPORT_COLUMNS.map((c) => c.value(r.players[0], 0));
  assert.equal(cells[0], 1);
  assert.equal(cells[2], "Neel Patel");
  assert.equal(cells[cells.length - 1], 2500000);
});
