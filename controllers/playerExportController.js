const mongoose = require("mongoose");
const ExcelJS = require("exceljs");

const Auction = require("../models/Auction");
const Player = require("../models/Player");
const asyncHandler = require("../utils/asyncHandler");
const { styleHeader, sendWorkbook, fileSafe } = require("../utils/excelIO");
const { buildColumns, playerRows, MONEY_HEADERS } = require("../utils/playerExport");
const { getEffectiveForm } = require("../utils/registrationForm");

const STATUSES = ["available", "auctioning", "sold", "unsold", "retained"];
const SOURCES = ["admin", "self_registered"];
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/*
 * GET /api/players/export/:auctionId?status=&source=&search=
 * Exports the players of an auction (the same filters as the Player Management
 * screen, so "export what I see" works). Admin / assigned auction admin only,
 * so contact numbers are included.
 */
const exportPlayers = asyncHandler(async (req, res) => {
  const { auctionId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    return res.status(400).json({ success: false, message: "Invalid auction ID" });
  }
  const auction = await Auction.findById(auctionId).select("name playerRegistrationForm").lean();
  if (!auction) return res.status(404).json({ success: false, message: "Auction not found" });

  const filter = { auction: auctionId };
  const { status, source, search } = req.query;
  if (STATUSES.includes(status)) filter.status = status;
  if (source === "admin") filter.registrationSource = { $ne: "self_registered" };
  else if (SOURCES.includes(source)) filter.registrationSource = source;
  const term = typeof search === "string" ? search.trim().slice(0, 60) : "";
  if (term) {
    const rx = new RegExp(escapeRegex(term), "i");
    filter.$or = [{ fullName: rx }, { lastName: rx }, { role: rx }, { villageTown: rx }];
  }

  const players = await Player.find(filter)
    .populate("soldTo", "name")
    .populate("team", "name")
    .sort({ auctionNumber: 1, createdAt: 1 })
    .limit(5000)
    .lean();

  const customLabels = getEffectiveForm(auction).customFields.map((f) => f.label);
  const columns = buildColumns(players, customLabels);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AuctionPro";
  const sheet = workbook.addWorksheet("Players");
  sheet.columns = columns.map(([header, width]) => ({ header, width }));
  styleHeader(sheet, { requiredCount: 5 });
  playerRows(players, columns).forEach((cells) => {
    const row = sheet.addRow(cells);
    columns.forEach(([header], index) => {
      if (MONEY_HEADERS.has(header)) row.getCell(index + 1).numFmt = "#,##0";
    });
  });

  await sendWorkbook(res, workbook, `${fileSafe(auction.name)}-players.xlsx`);
});

module.exports = { exportPlayers };
