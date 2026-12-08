/**
 * Excel import of teams.
 *
 * COLUMNS drives the "file format" help in the UI, the sample file and the row
 * validation. The first columns match what the team export writes, so an
 * exported file can be imported again (e.g. into another auction).
 *
 * The purse is NOT in the file: every team receives the auction's budget, exactly
 * like a team created with the form.
 */
const MAX_IMPORT_ROWS = 100;

const STATUSES = ["active", "inactive"];

const COLUMNS = [
  { key: "name", header: "Team Name", required: true, example: "Royal Strikers", note: "Up to 100 characters, must be unique in the auction" },
  { key: "ownerName", header: "Owner Name", required: true, example: "Arjun Mehta", note: "Up to 100 characters" },
  { key: "ownerEmail", header: "Owner Email", required: true, example: "arjun@example.com", note: "Contact e-mail; it does not have to belong to a registered account" },
  { key: "status", header: "Status", required: false, example: "active", options: STATUSES, note: "Blank = active" },
  { key: "logoUrl", header: "Logo URL", required: false, example: "https://example.com/logo.png", note: "Direct http(s) image link" },
];

const normalizeHeader = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const HEADER_LOOKUP = (() => {
  const lookup = new Map();
  COLUMNS.forEach((c) => lookup.set(normalizeHeader(c.header), c.key));
  Object.entries({
    team: "name",
    teamname: "name",
    franchise: "name",
    owner: "ownerName",
    ownername: "ownerName",
    email: "ownerEmail",
    owneremail: "ownerEmail",
    logo: "logoUrl",
    teamstatus: "status",
  }).forEach(([alias, key]) => lookup.set(alias, key));
  return lookup;
})();

const mapHeaders = (headerCells) => {
  const mapping = {};
  (headerCells || []).forEach((cell, index) => {
    const key = HEADER_LOOKUP.get(normalizeHeader(cell));
    if (key && mapping[key] === undefined) mapping[key] = index;
  });
  const missing = COLUMNS.filter((c) => c.required && mapping[c.key] === undefined).map((c) => c.header);
  return { mapping, missing };
};

const text = (value) => String(value ?? "").trim();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One row -> { data } or { errors } */
const normalizeTeamRow = (raw) => {
  const errors = [];
  const name = text(raw.name);
  const ownerName = text(raw.ownerName);
  const ownerEmail = text(raw.ownerEmail).toLowerCase();
  const statusText = text(raw.status).toLowerCase();
  const logoUrl = text(raw.logoUrl);

  if (!name) errors.push("Team Name is required");
  else if (name.length > 100) errors.push("Team Name can be at most 100 characters");
  if (!ownerName) errors.push("Owner Name is required");
  else if (ownerName.length > 100) errors.push("Owner Name can be at most 100 characters");
  if (!ownerEmail) errors.push("Owner Email is required");
  else if (!EMAIL.test(ownerEmail)) errors.push("Owner Email is not a valid e-mail address");
  if (statusText && !STATUSES.includes(statusText)) errors.push(`Status must be one of: ${STATUSES.join(", ")}`);
  if (logoUrl && !/^https?:\/\/\S+$/i.test(logoUrl)) errors.push("Logo URL must start with http:// or https://");

  if (errors.length) return { errors };
  return {
    errors,
    data: { name, ownerName, ownerEmail, status: statusText || "active", logo: { url: logoUrl, publicId: "" } },
  };
};

const nameKey = (name) => text(name).toLowerCase();

/**
 * @param {any[][]} rows           first row = headers
 * @param {object}  options
 * @param {Set<string>} options.existingNames  lower-cased team names already in the auction
 * @param {number}  options.capacity           how many more teams the auction can take (maxTeams - approved)
 */
const parseTeamRows = (rows, { existingNames = new Set(), capacity = Infinity } = {}) => {
  const [headerRow, ...dataRows] = rows || [];
  const { mapping, missing } = mapHeaders(headerRow);
  if (missing.length) {
    return {
      fatal: `Missing required column(s): ${missing.join(", ")}. Download the sample file to see the format.`,
      valid: [],
      errors: [],
    };
  }

  const valid = [];
  const errors = [];
  const seen = new Set(existingNames);
  let counted = 0;

  dataRows.forEach((cells, index) => {
    const rowNumber = index + 2;
    if (!(cells || []).some((cell) => text(cell) !== "")) return;
    counted += 1;

    const raw = {};
    Object.entries(mapping).forEach(([key, column]) => {
      raw[key] = cells[column];
    });
    const { data, errors: rowErrors } = normalizeTeamRow(raw);
    if (rowErrors.length) {
      errors.push({ row: rowNumber, message: rowErrors.join("; ") });
      return;
    }
    const key = nameKey(data.name);
    if (seen.has(key)) {
      errors.push({ row: rowNumber, message: "A team with this name already exists in this auction (or earlier in the file)" });
      return;
    }
    if (valid.length >= capacity) {
      errors.push({ row: rowNumber, message: `Not imported: the auction can take only ${capacity < 0 ? 0 : capacity} more team(s) (maximum teams reached)` });
      return;
    }
    seen.add(key);
    valid.push({ row: rowNumber, data });
  });

  if (counted > MAX_IMPORT_ROWS) {
    return { fatal: `A file can contain at most ${MAX_IMPORT_ROWS} teams (found ${counted}).`, valid: [], errors: [] };
  }
  return { valid, errors, total: counted };
};

module.exports = { COLUMNS, STATUSES, MAX_IMPORT_ROWS, mapHeaders, normalizeTeamRow, parseTeamRows, nameKey };
