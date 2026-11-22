const test = require("node:test");
const assert = require("node:assert/strict");
const { planCategoryChange } = require("../utils/playerCategory");

test("auction player stays unchanged", () => {
  const r = planCategoryChange({ category: "auction", status: "available" }, {});
  assert.deepEqual(r.changes, {});
});

test("auction -> icon needs a team and becomes retained", () => {
  assert.match(planCategoryChange({ status: "available" }, { category: "icon" }).error, /select the team/i);
  const r = planCategoryChange({ status: "available" }, { category: "icon", teamId: "t1" });
  assert.deepEqual(r.changes, { category: "icon", status: "retained", team: "t1" });
  assert.equal(r.pushToTeam, "t1");
});

test("an assigned icon player / owner cannot be given to another team", () => {
  const r = planCategoryChange({ category: "icon", status: "retained", team: "t1" }, { teamId: "t2" });
  assert.match(r.error, /already assigned/);
  // same team is fine (e.g. switching icon <-> owner of the same team)
  const same = planCategoryChange({ category: "icon", status: "retained", team: "t1" }, { category: "owner", teamId: "t1" });
  assert.equal(same.error, undefined);
  assert.equal(same.pushToTeam, null);
});

test("to move one, first make him an auction player (frees him), then assign the new team", () => {
  const freed = planCategoryChange({ category: "icon", status: "retained", team: "t1" }, { category: "auction" });
  assert.equal(freed.pullFromTeam, "t1");
  const again = planCategoryChange({ category: "auction", status: "available", team: null }, { category: "icon", teamId: "t2" });
  assert.equal(again.pushToTeam, "t2");
});

test("icon -> auction returns the player to the pool", () => {
  const r = planCategoryChange({ category: "owner", status: "retained", team: "t1" }, { category: "auction" });
  assert.deepEqual(r.changes, { category: "auction", status: "available", team: null });
  assert.equal(r.pullFromTeam, "t1");
});

test("sold / auctioning players cannot change category", () => {
  assert.ok(planCategoryChange({ category: "auction", status: "sold" }, { category: "icon", teamId: "t" }).error);
  assert.ok(planCategoryChange({ category: "icon", status: "auctioning" }, { category: "auction" }).error);
  assert.ok(planCategoryChange({}, { category: "nope" }).error);
});
