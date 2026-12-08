"use strict";
/*
 * Excel export / import of players and teams.
 * exceljs and the database are replaced by tiny fakes, so the real controller
 * logic (filters, capacity, owner linking, clean-up, safe cells) runs here.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("module");

// ---- fakes ---------------------------------------------------------------
class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; this._columns = []; }
  set columns(cols) { this._columns = cols; this.rows[0] = cols.map((c) => c.header); }
  get columns() { return this._columns; }
  addRow(r) {
    const arr = Array.isArray(r) ? r : this._columns.map((c) => r[c.key]);
    this.rows.push(arr);
    return { getCell: () => ({}), font: {} };
  }
  getRow(i) { return { font: {}, fill: {}, alignment: {}, getCell: (j) => ({ value: (this.rows[i - 1] || [])[j - 1] }) }; }
  get columnCount() { return Math.max(0, ...this.rows.map((r) => r.length)); }
  get rowCount() { return this.rows.length; }
}
class FakeWorkbook {
  constructor() {
    this.worksheets = [];
    this.xlsx = {
      load: async (buf) => {
        const data = JSON.parse(buf.slice(2).toString());
        this.worksheets = data.map((s) => { const sh = new FakeSheet(s.name); sh.rows = s.rows; return sh; });
      },
      writeBuffer: async () => Buffer.concat([Buffer.from("PK"), Buffer.from(JSON.stringify(this.worksheets.map((s) => ({ name: s.name, rows: s.rows }))))]),
    };
  }
  addWorksheet(name) { const s = new FakeSheet(name); this.worksheets.push(s); return s; }
  getWorksheet(name) { return this.worksheets.find((s) => s.name === name); }
}
const fileOf = (sheets) => ({ buffer: Buffer.concat([Buffer.from("PK"), Buffer.from(JSON.stringify(sheets))]) });

const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "mongoose") return path.join(__dirname, "__fake_mg4.js");
  if (request === "exceljs") return path.join(__dirname, "__fake_xl4.js");
  return orig.call(this, request, ...rest);
};
require.cache[path.join(__dirname, "__fake_mg4.js")] = { id: "m", filename: "m", loaded: true, exports: { Types: { ObjectId: { isValid: (v) => /^[a-f0-9]{24}$/i.test(String(v)) } } } };
require.cache[path.join(__dirname, "__fake_xl4.js")] = { id: "x", filename: "x", loaded: true, exports: { Workbook: FakeWorkbook } };

const stub = (rel, exports) => { const full = require.resolve(path.join("..", rel)); require.cache[full] = { id: full, filename: full, loaded: true, exports }; };
const chain = (get) => { const a = { select: () => a, sort: () => a, populate: () => a, limit: () => a, lean: () => a, then: (f, r) => Promise.resolve().then(get).then(f, r) }; return a; };

const AID = "a".repeat(24);
let db;
const reset = () => {
  db = {
    auction: { _id: AID, name: "Shree Ram Cup", maxTeams: 4, teamBudget: 10000000, playerRegistrationForm: { fields: {}, customFields: [{ label: "Shirt size", type: "text" }] } },
    teams: [], regs: 3, users: [], players: [], created: [], deleted: [], approvedInc: 0, failName: null, filter: null,
  };
};
reset();
stub("models/Auction.js", { findById: () => chain(() => db.auction), updateOne: async (f, u) => { db.approvedInc += u.$inc.approvedTeamsCount; } });
stub("models/Team.js", {
  find: () => chain(() => db.teams),
  create: async (doc) => { if (doc.name === db.failName) { const e = new Error("dup"); e.code = 11000; throw e; } const t = { _id: "t" + db.created.length, ...doc }; db.created.push(t); return t; },
  deleteOne: async (f) => { db.deleted.push(f._id); },
});
stub("models/AuctionRegistration.js", { countDocuments: async () => db.regs, create: async () => ({}) });
stub("models/User.js", { find: () => chain(() => db.users) });
stub("models/Player.js", { find: (f) => { db.filter = f; return chain(() => db.players); } });

const teamCtl = require("../controllers/teamExcelController");
const playerCtl = require("../controllers/playerExportController");
const { parsePlayerRows } = require("../utils/playerImport");
const { safeCell } = require("../utils/excelIO");

const run = (fn, req) => new Promise((resolve, reject) => {
  const r = { code: 200, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => ((r.body = b), resolve(r));
  r.send = (b) => ((r.sent = b), resolve(r));
  r.setHeader = (k, v) => { r.headers[k] = v; };
  fn(req, r, reject);
});
const sheetsOf = (res) => JSON.parse(res.sent.slice(2).toString());
const TEAM_HEADER = ["Team Name", "Owner Name", "Owner Email", "Status", "Logo URL"];

// ---- tests ---------------------------------------------------------------
test("safeCell turns text that looks like a formula into plain text", () => {
  assert.equal(safeCell("=HYPERLINK(\"http://x\")"), "'=HYPERLINK(\"http://x\")");
  assert.equal(safeCell("+91 98765"), "'+91 98765");
  assert.equal(safeCell("-5"), "'-5");
  assert.equal(safeCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(safeCell("Rohit"), "Rohit");
  assert.equal(safeCell(42), 42);
  assert.equal(safeCell(undefined), "");
});

test("team import: valid rows become approved teams with the auction budget; the owner account is linked when it exists", async () => {
  reset(); db.regs = 0; db.users = [{ _id: "u9", email: "krishna@x.com" }];
  const file = fileOf([{ name: "Teams", rows: [TEAM_HEADER, ["Royal Strikers", "Arjun", "arjun@x.com"], ["Titans", "Krishna", "Krishna@X.com"]] }]);
  const r = await run(teamCtl.importTeams, { body: { auctionId: AID }, file, user: { _id: "admin1" } });
  assert.equal(r.code, 201, JSON.stringify(r.body));
  assert.equal(r.body.imported, 2);
  assert.equal(db.created[0].totalBudget, 10000000);
  assert.equal(db.created[0].remainingBudget, 10000000);
  assert.equal(db.created[0].owner, null);
  assert.equal(db.created[1].owner, "u9");
  assert.equal(db.approvedInc, 2);
});

test("team import respects the maximum number of teams (4 allowed, 3 already approved)", async () => {
  reset();
  const file = fileOf([{ name: "Teams", rows: [TEAM_HEADER, ["A", "a", "a@x.com"], ["B", "b", "b@x.com"]] }]);
  const r = await run(teamCtl.importTeams, { body: { auctionId: AID }, file, user: { _id: "admin1" } });
  assert.equal(r.body.imported, 1);
  assert.equal(r.body.skipped, 1);
  assert.match(r.body.errors[0].message, /can take only 1 more/);
});

test("team import skips names that already exist and a row the database refuses is cleaned up and reported", async () => {
  reset(); db.regs = 0; db.teams = [{ name: "Existing" }]; db.failName = "Broken";
  const file = fileOf([{ name: "Teams", rows: [TEAM_HEADER, ["existing", "a", "a@x.com"], ["Broken", "b", "b@x.com"], ["Fine", "c", "c@x.com"]] }]);
  const r = await run(teamCtl.importTeams, { body: { auctionId: AID }, file, user: { _id: "admin1" } });
  assert.equal(r.body.imported, 1);
  assert.deepEqual(r.body.errors.map((e) => e.row), [2, 3]);
});

test("team import refuses a missing file, a non-Excel file and a wrong auction", async () => {
  reset();
  assert.equal((await run(teamCtl.importTeams, { body: { auctionId: AID } })).code, 400);
  assert.equal((await run(teamCtl.importTeams, { body: { auctionId: AID }, file: { buffer: Buffer.from("hello world") } })).code, 400);
  assert.equal((await run(teamCtl.importTeams, { body: { auctionId: "nope" }, file: fileOf([]) })).code, 400);
});

test("team export: Teams sheet starts with the import columns; Squads sheet lists players with prices; text is formula-safe", async () => {
  reset();
  db.teams = [{ _id: "t1", name: "=EVIL()", ownerName: "Arjun", ownerEmail: "a@x.com", status: "active", logo: { url: "" }, totalBudget: 10000000, remainingBudget: 8150000 }];
  db.players = [
    { fullName: "Jasprit", lastName: "Bumrah", role: "Bowler", category: "auction", soldTo: "t1", soldPrice: 1850000, auctionNumber: 2 },
    { fullName: "Amit", lastName: "Shah", role: "Batsman", category: "icon", team: "t1", auctionNumber: 12 },
  ];
  const r = await run(teamCtl.exportTeams, { params: { auctionId: AID } });
  assert.match(r.headers["Content-Disposition"], /Shree-Ram-Cup-teams\.xlsx/);
  const [teams, squads] = sheetsOf(r);
  assert.deepEqual(teams.rows[0].slice(0, 5), TEAM_HEADER);
  assert.equal(teams.rows[1][0], "'=EVIL()");
  assert.deepEqual(teams.rows[1].slice(5), [10000000, 1850000, 8150000, 2]);
  assert.equal(squads.rows.length, 3);
  assert.equal(squads.rows[1][2], "Amit Shah");        // icon player first
  assert.equal(squads.rows[2][5], 1850000);            // purchase price
});

test("player export: filters, custom question columns, formula-safe cells and contact numbers", async () => {
  reset();
  db.players = [{
    auctionNumber: 3, fullName: "Rohit", lastName: "Sharma", villageTown: "Rajkot", role: "Batsman", contactNo: "9876543210",
    age: 24, status: "sold", category: "auction", soldTo: { name: "Royal Strikers" }, soldPrice: 1850000, basePrice: 100000,
    registrationSource: "self_registered", specialization: ["Opener", "Fielding"], bio: "=1+1",
    customFields: [{ label: "Shirt size", value: "M" }, { label: "Left over", value: "x" }], createdAt: "2026-12-01T10:30:00Z",
  }];
  const r = await run(playerCtl.exportPlayers, { params: { auctionId: AID }, query: { status: "sold", source: "self_registered", search: "roh(" } });
  assert.equal(db.filter.status, "sold");
  assert.equal(db.filter.registrationSource, "self_registered");
  assert.ok(db.filter.$or[0].fullName.test("ROH("), "search is escaped, not treated as a pattern");
  const [sheet] = sheetsOf(r);
  const header = sheet.rows[0];
  const row = Object.fromEntries(header.map((h, i) => [h, sheet.rows[1][i]]));
  assert.equal(row["First Name"], "Rohit");
  assert.equal(row["Contact No"], "9876543210");
  assert.equal(row.Team, "Royal Strikers");
  assert.equal(row["Sold Price"], 1850000);
  assert.equal(row.Source, "Self-registered");
  assert.equal(row.Specialization, "Opener, Fielding");
  assert.equal(row.Bio, "'=1+1");
  assert.equal(row["Shirt size"], "M");
  assert.equal(row["Left over"], "x");
  assert.equal(row["Registered On"], "2026-12-01 10:30");
});

test("an exported player file can be imported again (round trip)", async () => {
  reset();
  db.players = [{ auctionNumber: 1, fullName: "Rohit", lastName: "Sharma", villageTown: "Rajkot", role: "Batsman", contactNo: "9876543210", age: 24, status: "available", category: "auction", gender: "Male", battingHand: "Right Hand", bowlingStyle: "Does Not Bowl", experience: 3, basePrice: 100000, specialization: ["Opener"] }];
  const r = await run(playerCtl.exportPlayers, { params: { auctionId: AID }, query: {} });
  const [sheet] = sheetsOf(r);
  const parsed = parsePlayerRows(sheet.rows, { minimumBid: 100000 });
  assert.equal(parsed.fatal, undefined);
  assert.equal(parsed.valid.length, 1);
  assert.equal(parsed.valid[0].data.fullName, "Rohit");
  assert.equal(parsed.valid[0].data.contactNo, "9876543210");
});
