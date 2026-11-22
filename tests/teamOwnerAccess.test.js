"use strict";
/* Access rules of the team-owner endpoints, with the models mocked. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const stub = (rel, exports) => {
  const full = require.resolve(path.join("..", rel));
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};
const q = (value) => { const a = { select: () => a, lean: () => a, populate: () => a, sort: () => a, then: (f, r) => Promise.resolve(value).then(f, r) }; return a; };

const TEAM_ID = "a".repeat(24);
const db = { team: { _id: TEAM_ID, name: "Royals", auction: "b".repeat(24), owner: "owner1", ownerEmail: "", totalBudget: 100, remainingBudget: 60 } };
stub("models/Auction.js", { findById: () => q({ name: "IPL", maxPlayersPerTeam: 15 }) });
stub("models/Player.js", { find: () => q([{ _id: "p1", fullName: "Amit", lastName: "S", category: "auction", soldPrice: 40 }]) });
stub("models/Team.js", { findById: () => q(db.team), find: () => q([db.team]) });
// exceljs / mongoose may not be installed where this test runs: fake them
// (only the report endpoint is exercised, not the Excel export).
const Module = require("module");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "exceljs" || request === "mongoose") return path.join(__dirname, "__fake_" + request + ".js");
  return origResolve.call(this, request, ...rest);
};
require.cache[path.join(__dirname, "__fake_exceljs.js")] = { id: "x", filename: "x", loaded: true, exports: {} };
require.cache[path.join(__dirname, "__fake_mongoose.js")] = { id: "y", filename: "y", loaded: true, exports: { Types: { ObjectId: { isValid: (v) => /^[a-f0-9]{24}$/.test(String(v)) } } } };

const { getMyTeamReport } = require("../controllers/teamOwnerController");

// asyncHandler does not return its promise, so wait until the response is sent.
const call = (user, teamId = TEAM_ID) =>
  new Promise((resolve, reject) => {
    const r = { code: 200 };
    r.status = (c) => ((r.code = c), r);
    r.json = (b) => ((r.body = b), resolve(r));
    getMyTeamReport({ user, params: { teamId } }, r, reject);
  });

test("the team owner gets the report with players and prices", async () => {
  const r = await call({ _id: "owner1", role: "user", email: "o@x.com" });
  assert.equal(r.code, 200);
  assert.equal(r.body.summary.spent, 40);
  assert.equal(r.body.players[0].price, 40);
});

test("another user is refused", async () => {
  assert.equal((await call({ _id: "someone", role: "user", email: "z@x.com" })).code, 403);
});

test("admins and auction admins are refused (owner-only feature)", async () => {
  assert.equal((await call({ _id: "owner1", role: "admin", email: "a@x.com" })).code, 403);
  assert.equal((await call({ _id: "owner1", role: "auction_manager", email: "a@x.com" })).code, 403);
});

test("an owner linked only by e-mail is recognised; bad id is a 400", async () => {
  db.team.owner = null; db.team.ownerEmail = "o@x.com";
  assert.equal((await call({ _id: "u7", role: "user", email: "O@x.com" })).code, 200);
  assert.equal((await call({ _id: "u7", role: "user", email: "o@x.com" }, "bad")).code, 400);
});
