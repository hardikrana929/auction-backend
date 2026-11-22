const mongoose = require("mongoose");
const ExcelJS = require("exceljs");

const Auction = require("../models/Auction");
const Player = require("../models/Player");
const Team = require("../models/Team");
const asyncHandler = require("../utils/asyncHandler");
const {
  isTeamOwner,
  buildTeamReport,
  EXPORT_COLUMNS,
} = require("../utils/teamReport");

/*
|--------------------------------------------------------------------------
| Team owner area
|--------------------------------------------------------------------------
| Only the OWNER of a team can use these endpoints (role "user" whose account
| is linked to the team, or whose e-mail is the team's owner e-mail). Admins
| have their own screens, so they are refused here on purpose.
*/

const loadOwnedTeam = async (req, res) => {
  const { teamId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(teamId)) {
    res.status(400).json({ success: false, message: "Invalid team ID" });
    return null;
  }
  const team = await Team.findById(teamId);
  if (!team || req.user.role !== "user" || !isTeamOwner(team, req.user)) {
    res.status(403).json({
      success: false,
      message: "Only the owner of this team can view this.",
    });
    return null;
  }
  return team;
};

const loadReport = async (team) => {
  const auction = await Auction.findById(team.auction).select(
    "name requiredPlayersPerTeam maxPlayersPerTeam",
  );
  const players = await Player.find({
    auction: team.auction,
    $or: [
      { soldTo: team._id, status: "sold" },
      { team: team._id, status: "retained" },
    ],
  })
    .select(
      "fullName lastName role villageTown age battingHand bowlingStyle experience category soldPrice auctionNumber photo updatedAt",
    )
    .lean();
  return buildTeamReport({ team, auction, players });
};

// GET /api/team-owner/teams  -> the teams this account owns
const getMyTeams = asyncHandler(async (req, res) => {
  if (req.user.role !== "user") {
    return res.status(200).json({ success: true, teams: [] });
  }
  const email = String(req.user.email || "").toLowerCase();
  const teams = await Team.find({
    $or: [{ owner: req.user._id }, ...(email ? [{ ownerEmail: email }] : [])],
  })
    .populate("auction", "name status date")
    .select("name logo auction totalBudget remainingBudget players")
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    teams: teams.map((team) => ({
      _id: team._id,
      name: team.name,
      logo: team.logo,
      auction: team.auction,
      totalBudget: team.totalBudget,
      remainingBudget: team.remainingBudget,
      playersCount: (team.players || []).length,
    })),
  });
});

// GET /api/team-owner/teams/:teamId/report
const getMyTeamReport = asyncHandler(async (req, res) => {
  const team = await loadOwnedTeam(req, res);
  if (!team) return;
  res.status(200).json({ success: true, ...(await loadReport(team)) });
});

// GET /api/team-owner/teams/:teamId/export  -> .xlsx download
const exportMyTeam = asyncHandler(async (req, res) => {
  const team = await loadOwnedTeam(req, res);
  if (!team) return;
  const report = await loadReport(team);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AuctionPro";
  const sheet = workbook.addWorksheet("Team players");

  // title + purse summary above the table
  sheet.addRow([`${report.team.name} - ${report.auction.name}`]).font = { bold: true, size: 14 };
  sheet.addRow([
    "Total budget",
    report.summary.totalBudget,
    "Spent",
    report.summary.spent,
    "Remaining",
    report.summary.remainingBudget,
    "Players bought",
    report.summary.playersBought,
  ]);
  sheet.addRow([]);

  const headerRow = sheet.addRow(EXPORT_COLUMNS.map((column) => column.header));
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4338CA" } };
  });
  EXPORT_COLUMNS.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width;
  });

  report.players.forEach((row, index) => {
    const excelRow = sheet.addRow(EXPORT_COLUMNS.map((column) => column.value(row, index)));
    EXPORT_COLUMNS.forEach((column, i) => {
      if (column.money) excelRow.getCell(i + 1).numFmt = "#,##0";
    });
  });

  const priceColumn = EXPORT_COLUMNS.findIndex((column) => column.money) + 1;
  const total = sheet.addRow([]);
  total.getCell(3).value = "Total spent";
  total.getCell(priceColumn).value = report.summary.spent;
  total.getCell(priceColumn).numFmt = "#,##0";
  total.font = { bold: true };

  const safeName = String(report.team.name).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "team";
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${safeName}-players.xlsx"`);
  res.status(200).send(Buffer.from(await workbook.xlsx.writeBuffer()));
});

module.exports = { getMyTeams, getMyTeamReport, exportMyTeam };
