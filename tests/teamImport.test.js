const test = require("node:test");
const assert = require("node:assert/strict");
const { parseTeamRows, mapHeaders, COLUMNS, MAX_IMPORT_ROWS } = require("../utils/teamImport");

const header = ["Team Name", "Owner Name", "Owner Email", "Status", "Logo URL"];

test("three required columns, no price or phone columns", () => {
  assert.deepEqual(COLUMNS.filter((c) => c.required).map((c) => c.key), ["name", "ownerName", "ownerEmail"]);
  assert.ok(!COLUMNS.some((c) => /budget|price|phone/i.test(c.header)));
});

test("headers match loosely and a missing required column is fatal", () => {
  assert.deepEqual(mapHeaders(["team", "OWNER", "e-mail"]).missing, []);
  assert.match(parseTeamRows([["Team Name", "Owner Name"], ["A", "B"]]).fatal, /Owner Email/);
});

test("valid rows are cleaned: e-mail lower-cased, status defaults to active", () => {
  const r = parseTeamRows([header, ["  Royal Strikers ", "Arjun Mehta", "Arjun@Example.COM", "", ""], ["Titans", "Krishna", "k@x.com", "Inactive", "https://x.com/l.png"]]);
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.valid[0].data, { name: "Royal Strikers", ownerName: "Arjun Mehta", ownerEmail: "arjun@example.com", status: "active", logo: { url: "", publicId: "" } });
  assert.equal(r.valid[1].data.status, "inactive");
  assert.equal(r.valid[1].data.logo.url, "https://x.com/l.png");
});

test("bad rows are reported with their row number, good rows still import", () => {
  const r = parseTeamRows([header, ["A", "B", "a@x.com"], ["", "", "nope"], [], ["C", "D", "c@x.com", "paused"]]);
  assert.equal(r.valid.length, 1);
  assert.equal(r.errors[0].row, 3);
  assert.match(r.errors[0].message, /Team Name is required/);
  assert.match(r.errors[0].message, /not a valid e-mail/);
  assert.equal(r.errors[1].row, 5);
  assert.match(r.errors[1].message, /Status must be one of/);
});

test("duplicate team names (in the file or already in the auction) are skipped", () => {
  const r = parseTeamRows([header, ["Titans", "A", "a@x.com"], ["titans", "B", "b@x.com"], ["Kings", "C", "c@x.com"]], { existingNames: new Set(["kings"]) });
  assert.equal(r.valid.length, 1);
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0].message, /already exists/);
});

test("rows beyond the auction's free team slots are reported, not imported", () => {
  const r = parseTeamRows([header, ["A", "a", "a@x.com"], ["B", "b", "b@x.com"], ["C", "c", "c@x.com"]], { capacity: 2 });
  assert.equal(r.valid.length, 2);
  assert.match(r.errors[0].message, /can take only 2 more/);
  const full = parseTeamRows([header, ["A", "a", "a@x.com"]], { capacity: 0 });
  assert.equal(full.valid.length, 0);
  assert.match(full.errors[0].message, /can take only 0 more/);
});

test("too many rows is fatal", () => {
  const rows = [header, ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`T${i}`, "O", "o@x.com"])];
  assert.match(parseTeamRows(rows).fatal, /at most/);
});
