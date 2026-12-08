/**
 * Players -> Excel rows (pure, so it can be tested without a database).
 *
 * The first columns are the same as the import file, so an exported file can be
 * imported again (the import ignores the extra columns).
 */
const { safeCell } = require("./excelIO");

const TYPE_LABELS = { auction: "Auction player", icon: "Icon player", owner: "Team owner" };

// [header, width, getter(player)]
const FIXED_COLUMNS = [
  ["Auction ID", 11, (p) => p.auctionNumber ?? ""],
  ["First Name", 18, (p) => safeCell(p.fullName)],
  ["Last Name", 18, (p) => safeCell(p.lastName)],
  ["Village/Town", 18, (p) => safeCell(p.villageTown)],
  ["Role", 15, (p) => p.role || ""],
  ["Contact No", 14, (p) => safeCell(p.contactNo || "")],
  ["WhatsApp No", 14, (p) => safeCell(p.whatsappNo || "")],
  ["Age", 7, (p) => p.age ?? ""],
  ["Gender", 9, (p) => p.gender || ""],
  ["Batting Hand", 14, (p) => p.battingHand || ""],
  ["Bowling Style", 20, (p) => p.bowlingStyle || ""],
  ["Experience (Years)", 18, (p) => p.experience ?? ""],
  ["Specialization", 26, (p) => safeCell((p.specialization || []).join(", "))],
  ["Bio", 30, (p) => safeCell(p.bio || "")],
  ["Photo URL", 28, (p) => safeCell(p.photo?.url || "")],
  ["Status", 12, (p) => p.status || ""],
  ["Type", 15, (p) => TYPE_LABELS[p.category || "auction"] || "Auction player"],
  ["Team", 22, (p) => safeCell(p.category && p.category !== "auction" ? p.team?.name || "" : p.soldTo?.name || "")],
  ["Sold Price", 14, (p) => (p.status === "sold" ? Number(p.soldPrice || 0) : "")],
  ["Opening Bid", 14, (p) => (p.basePrice ? Number(p.basePrice) : "")],
  ["Source", 16, (p) => (p.registrationSource === "self_registered" ? "Self-registered" : "Added by admin")],
  ["Registered On", 20, (p) => (p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 16).replace("T", " ") : "")],
];

const MONEY_HEADERS = new Set(["Sold Price", "Opening Bid"]);

/**
 * Column list = fixed columns + one column per custom registration question
 * (the ones in the form, plus any label found on a player).
 */
const buildColumns = (players, formCustomLabels = []) => {
  const fixedHeaders = new Set(FIXED_COLUMNS.map((c) => c[0].toLowerCase()));
  const labels = [];
  const add = (label) => {
    const l = String(label || "").trim();
    if (l && !labels.some((x) => x.toLowerCase() === l.toLowerCase())) labels.push(l);
  };
  formCustomLabels.forEach(add);
  players.forEach((p) => (p.customFields || []).forEach((c) => add(c.label)));

  const custom = labels.map((label) => {
    // never clash with a built-in header
    const header = fixedHeaders.has(label.toLowerCase()) ? `${label} (custom)` : label;
    return [
      header,
      Math.max(16, Math.min(40, header.length + 4)),
      (p) => safeCell((p.customFields || []).find((c) => String(c.label).toLowerCase() === label.toLowerCase())?.value || ""),
    ];
  });
  return [...FIXED_COLUMNS, ...custom];
};

const playerRows = (players, columns) => players.map((p) => columns.map((c) => c[2](p)));

module.exports = { FIXED_COLUMNS, MONEY_HEADERS, TYPE_LABELS, buildColumns, playerRows };
