const test = require("node:test");
const assert = require("node:assert/strict");
const { REQUIRED_PLAYER_FIELDS } = require("../utils/playerFields");
const { parsePlayerRows, mapHeaders, duplicateKey, COLUMNS, MAX_IMPORT_ROWS } = require("../utils/playerImport");

const auction = { minimumBid: 100000, playerBasePrice: 150000, teamBudget: 10000000 };
const header = ["First Name", "Last Name", "Village/Town", "Role", "Contact No"];

test("format has 5 required columns and no base price column", () => {
  assert.equal(COLUMNS.filter((c) => c.required).length, 5);
  assert.ok(!COLUMNS.some((c) => /price/i.test(c.header)));
});

test("import requires exactly the same fields as create player / registration", () => {
  assert.deepEqual(
    COLUMNS.filter((c) => c.required).map((c) => c.key).sort(),
    [...REQUIRED_PLAYER_FIELDS].sort(),
  );
});

test("headers are matched case/punctuation-insensitively, with aliases", () => {
  const { mapping, missing } = mapHeaders(["first name *", "LAST NAME", "village", "role", "mobile"]);
  assert.deepEqual(missing, []);
  assert.equal(mapping.villageTown, 2);
});

test("missing required column is a fatal error", () => {
  const r = parsePlayerRows([["First Name", "Role"], ["A", "Bowler"]], auction);
  assert.match(r.fatal, /Last Name/);
});

test("valid rows are normalized and get the auction base price", () => {
  const r = parsePlayerRows(
    [
      header,
      ["Rohit", "Sharma", "Rajkot", "batsman", 9876543210],
      ["Jasprit", "Bumrah", "Surat", "Bowler", "9876543211"],
    ],
    auction,
  );
  assert.equal(r.errors.length, 0);
  assert.equal(r.valid[0].data.role, "Batsman");
  assert.equal(r.valid[0].data.contactNo, "9876543210");
  assert.equal(r.valid[0].data.basePrice, 150000);
  assert.equal(r.valid[1].data.basePrice, 150000);
});

test("contact number is required and must be 10 digits", () => {
  const r = parsePlayerRows([header, ["A", "B", "C", "Bowler", ""], ["A", "C", "C", "Bowler", "123"]], auction);
  assert.equal(r.valid.length, 0);
  assert.match(r.errors[0].message, /Contact No is required/);
  assert.match(r.errors[1].message, /10 digits/);
});

test("bad rows are reported with their sheet row number; good rows still import", () => {
  const r = parsePlayerRows(
    [
      header,
      ["Rohit", "Sharma", "Rajkot", "Batsman", "9876543210"],
      ["R2D2", "X", "", "Pilot", "123"],
      [],
      ["Rohit", "Sharma", "rajkot", "Bowler", "9876543210"],
    ],
    auction,
  );
  assert.equal(r.valid.length, 1);
  assert.equal(r.errors.length, 2);
  assert.equal(r.errors[0].row, 3);
  assert.match(r.errors[0].message, /Role must be one of/);
  assert.match(r.errors[0].message, /Village\/Town is required/);
  assert.equal(r.errors[1].row, 5);
  assert.match(r.errors[1].message, /Duplicate/);
});

test("duplicates against existing players are skipped", () => {
  const existing = new Set([duplicateKey({ fullName: "Rohit", lastName: "Sharma", villageTown: "Rajkot" })]);
  const r = parsePlayerRows([header, ["rohit", "sharma", "RAJKOT", "Batsman", "9876543210"]], auction, existing);
  assert.equal(r.valid.length, 0);
  assert.match(r.errors[0].message, /Duplicate/);
});

test("too many rows is fatal", () => {
  const rows = [header, ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ["Name", "L" + "x".repeat(i % 5), "V" + i, "Bowler", "9876543210"])];
  assert.match(parsePlayerRows(rows, auction).fatal, /at most/);
});
