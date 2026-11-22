const test = require("node:test");
const assert = require("node:assert/strict");
const { shouldReturnUnsold, countTeamsNeedingPlayers } = require("../utils/unsoldReturn");

const full = { status: "active", players: new Array(11).fill(1) };
const short = { status: "active", players: new Array(9).fill(1) };

test("unsold players return when the pool is empty and a team still needs players", () => {
  assert.equal(shouldReturnUnsold({ availableCount: 0, unsoldCount: 3, teams: [full, short], requiredPlayers: 11 }), true);
});

test("they do not return while other players are still available", () => {
  assert.equal(shouldReturnUnsold({ availableCount: 2, unsoldCount: 3, teams: [short], requiredPlayers: 11 }), false);
});

test("they do not return when every team has a full squad, or none is unsold", () => {
  assert.equal(shouldReturnUnsold({ availableCount: 0, unsoldCount: 3, teams: [full, full], requiredPlayers: 11 }), false);
  assert.equal(shouldReturnUnsold({ availableCount: 0, unsoldCount: 0, teams: [short], requiredPlayers: 11 }), false);
});

test("inactive teams are ignored", () => {
  assert.equal(countTeamsNeedingPlayers([{ status: "inactive", players: [] }, full], 11), 0);
});
