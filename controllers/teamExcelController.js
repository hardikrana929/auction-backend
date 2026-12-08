const mongoose = require("mongoose");
const ExcelJS = require("exceljs");

const Auction = require("../models/Auction");
const AuctionRegistration = require("../models/AuctionRegistration");
const Player = require("../models/Player");
const Team = require("../models/Team");
const User = require("../models/User");
const asyncHandler = require("../utils/asyncHandler");
const {
  looksLikeXlsx,
  sheetToRows,
  safeCell,
  styleHeader,
  sendWorkbook,
  fileSafe,
} = require("../utils/excelIO");
const { COLUMNS, MAX_IMPORT_ROWS, parseTeamRows, nameKey } = require("../utils/teamImport");
const { TYPE_LABELS } = require("../utils/teamReport");

/*
|--------------------------------------------------------------------------
| Teams <-> Excel
|--------------------------------------------------------------------------
*/

// GET /api/teams/import/format  (shown by the "File format" button)
const getTeamImportFormat = (req, res) => {
  const required = COLUMNS.filter((c) => c.required);
  res.status(200).json({
    success: true,
    totalColumns: COLUMNS.length,
    requiredColumns: required.length,
    optionalColumns: COLUMNS.length - required.length,
    maxRows: MAX_IMPORT_ROWS,
    fileType: ".xlsx (Excel)",
    columns: COLUMNS.map((c) => ({
      header: c.header,
      required: c.required,
      example: c.example,
      note: c.note || "",
      options: c.options || [],
    })),
  });
};

// GET /api/teams/import/template  -> sample .xlsx
const downloadTeamImportTemplate = asyncHandler(async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AuctionPro";

  const sheet = workbook.addWorksheet("Teams");
  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(18, c.header.length + 6) }));
  styleHeader(sheet, { requiredCount: COLUMNS.filter((c) => c.required).length });
  const examples = [
    { name: "Royal Strikers", ownerName: "Arjun Mehta", ownerEmail: "arjun@example.com", status: "active", logoUrl: "" },
    { name: "Rajkot Titans", ownerName: "Krishna Patel", ownerEmail: "krishna@example.com", status: "active", logoUrl: "" },
  ];
  examples.forEach((row) => sheet.addRow(row));

  const guide = workbook.addWorksheet("Instructions");
  guide.columns = [
    { header: "Column", key: "header", width: 20 },
    { header: "Required", key: "required", width: 12 },
    { header: "Allowed values / notes", key: "note", width: 90 },
  ];
  guide.getRow(1).font = { bold: true };
  COLUMNS.forEach((c) =>
    guide.addRow({ header: c.header, required: c.required ? "Yes" : "No", note: c.options?.length ? c.options.join(", ") : c.note || "" }),
  );
  guide.addRow({});
  guide.addRow({
    header: `Fill the "Teams" sheet and delete the example rows. Every team gets the auction's budget automatically. Maximum ${MAX_IMPORT_ROWS} teams per file.`,
  });

  await sendWorkbook(res, workbook, "team-import-format.xlsx");
});

// POST /api/teams/import   (multipart: file + auctionId)
const importTeams = asyncHandler(async (req, res) => {
  const { auctionId } = req.body;

  if (!req.file) {
    return res.status(400).json({ success: false, message: "Choose an Excel (.xlsx) file to import" });
  }
  if (!looksLikeXlsx(req.file.buffer)) {
    return res.status(400).json({ success: false, message: "This file is not a valid Excel .xlsx workbook" });
  }
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    return res.status(400).json({ success: false, message: "Invalid auction ID" });
  }
  const auction = await Auction.findById(auctionId);
  if (!auction) return res.status(404).json({ success: false, message: "Auction not found" });

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(req.file.buffer);
  } catch {
    return res.status(400).json({ success: false, message: "The Excel file could not be read. Download the sample file and try again." });
  }
  const worksheet = workbook.getWorksheet("Teams") || workbook.worksheets[0];
  if (!worksheet) return res.status(400).json({ success: false, message: "The Excel file has no sheets" });

  const [existing, approvedCount] = await Promise.all([
    Team.find({ auction: auctionId }).select("name").lean(),
    AuctionRegistration.countDocuments({ auction: auctionId, status: "approved" }),
  ]);
  const capacity = Math.max(0, Number(auction.maxTeams) - approvedCount);

  const parsed = parseTeamRows(sheetToRows(worksheet, { maxColumns: 20, maxRows: MAX_IMPORT_ROWS + 50 }), {
    existingNames: new Set(existing.map((t) => nameKey(t.name))),
    capacity,
  });
  if (parsed.fatal) return res.status(400).json({ success: false, message: parsed.fatal });

  // Owner accounts that happen to exist are linked (same rule as the Create team form).
  const emails = [...new Set(parsed.valid.map((r) => r.data.ownerEmail))];
  const owners = emails.length
    ? await User.find({ email: { $in: emails }, role: { $ne: "auction_manager" }, isActive: true }).select("_id email").lean()
    : [];
  const ownerByEmail = new Map(owners.map((u) => [u.email, u._id]));

  const budget = Number(auction.teamBudget ?? auction.startingBudget);
  const errors = [...parsed.errors];
  let imported = 0;

  for (const { row, data } of parsed.valid) {
    let team = null;
    try {
      team = await Team.create({
        auction: auctionId,
        name: data.name,
        owner: ownerByEmail.get(data.ownerEmail) || null,
        ownerEmail: data.ownerEmail,
        ownerName: data.ownerName,
        totalBudget: budget,
        remainingBudget: budget,
        logo: data.logo,
        status: data.status,
      });
      // Teams added by an admin are approved straight away (like the form).
      await AuctionRegistration.create({
        auction: auctionId,
        team: team._id,
        registeredBy: req.user._id,
        status: "approved",
        approvedAt: new Date(),
        approvedBy: req.user._id,
      });
      imported += 1;
    } catch (error) {
      if (team) await Team.deleteOne({ _id: team._id }).catch(() => {});
      errors.push({
        row,
        message: error?.code === 11000 ? "A team with this name already exists in this auction" : "This team could not be saved",
      });
    }
  }
  if (imported) await Auction.updateOne({ _id: auctionId }, { $inc: { approvedTeamsCount: imported } });

  errors.sort((a, b) => a.row - b.row);
  res.status(imported ? 201 : 200).json({
    success: true,
    message: imported
      ? `${imported} team(s) imported${errors.length ? `, ${errors.length} row(s) skipped` : ""}.`
      : "No teams were imported.",
    totalRows: parsed.total,
    imported,
    skipped: errors.length,
    errors: errors.slice(0, 200),
  });
});

// GET /api/teams/export/:auctionId  -> .xlsx (Teams sheet + Squads sheet)
const exportTeams = asyncHandler(async (req, res) => {
  const { auctionId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    return res.status(400).json({ success: false, message: "Invalid auction ID" });
  }
  const auction = await Auction.findById(auctionId).select("name").lean();
  if (!auction) return res.status(404).json({ success: false, message: "Auction not found" });

  const teams = await Team.find({ auction: auctionId }).sort({ name: 1 }).lean();
  const teamIds = teams.map((t) => t._id);
  const players = teamIds.length
    ? await Player.find({
        auction: auctionId,
        $or: [
          { soldTo: { $in: teamIds }, status: "sold" },
          { team: { $in: teamIds }, status: "retained" },
        ],
      })
        .select("fullName lastName role category soldTo soldPrice team auctionNumber")
        .lean()
    : [];

  const squadOf = (teamId) =>
    players.filter((p) => String(p.category === "auction" ? p.soldTo : p.team) === String(teamId));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AuctionPro";

  // The first five columns are the import columns, so this file can be imported again.
  const sheet = workbook.addWorksheet("Teams");
  sheet.columns = [
    ...COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(18, c.header.length + 6) })),
    { header: "Total Budget", key: "totalBudget", width: 16 },
    { header: "Spent", key: "spent", width: 16 },
    { header: "Remaining Budget", key: "remaining", width: 18 },
    { header: "Players", key: "players", width: 10 },
  ];
  styleHeader(sheet, { requiredCount: COLUMNS.filter((c) => c.required).length });
  teams.forEach((t) => {
    const row = sheet.addRow({
      name: safeCell(t.name),
      ownerName: safeCell(t.ownerName),
      ownerEmail: safeCell(t.ownerEmail || ""),
      status: t.status,
      logoUrl: safeCell(t.logo?.url || ""),
      totalBudget: Number(t.totalBudget || 0),
      spent: Number(t.totalBudget || 0) - Number(t.remainingBudget || 0),
      remaining: Number(t.remainingBudget || 0),
      players: squadOf(t._id).length,
    });
    ["totalBudget", "spent", "remaining"].forEach((key) => {
      row.getCell(key).numFmt = "#,##0";
    });
  });

  const squads = workbook.addWorksheet("Squads");
  squads.columns = [
    { header: "Team", key: "team", width: 26 },
    { header: "Auction ID", key: "no", width: 12 },
    { header: "Player", key: "player", width: 28 },
    { header: "Role", key: "role", width: 16 },
    { header: "Type", key: "type", width: 20 },
    { header: "Purchase Price", key: "price", width: 18 },
  ];
  styleHeader(squads);
  teams.forEach((t) => {
    squadOf(t._id)
      .sort((a, b) => (a.category === "auction") - (b.category === "auction") || Number(b.soldPrice || 0) - Number(a.soldPrice || 0))
      .forEach((p) => {
        const isAuction = (p.category || "auction") === "auction";
        const row = squads.addRow({
          team: safeCell(t.name),
          no: p.auctionNumber ?? "",
          player: safeCell([p.fullName, p.lastName].filter(Boolean).join(" ")),
          role: p.role || "",
          type: TYPE_LABELS[p.category || "auction"],
          price: isAuction ? Number(p.soldPrice || 0) : 0,
        });
        row.getCell("price").numFmt = "#,##0";
      });
  });

  await sendWorkbook(res, workbook, `${fileSafe(auction.name)}-teams.xlsx`);
});

module.exports = { getTeamImportFormat, downloadTeamImportTemplate, importTeams, exportTeams };
