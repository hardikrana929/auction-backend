const mongoose = require("mongoose");
const Auction = require("../models/Auction");
const AuctionRegistration = require("../models/AuctionRegistration");
const Team = require("../models/Team");
const Player = require("../models/Player");
const Bid = require("../models/Bid");
const AuctionSession = require("../models/AuctionSession");
const AuctionTransaction = require("../models/AuctionTransaction");
const AuctionNotification = require("../models/AuctionNotification");
const asyncHandler = require("../utils/asyncHandler");
const {
  uploadToCloudinary,
  deleteFromCloudinary,
} = require("../utils/cloudinaryUpload");
const { validateImageBuffer } = require("../utils/imageValidation");
const { canTransition, STATUSES } = require("../utils/auctionTransitions");
const {
  normalizeSelectionMode,
  SELECTION_MODES,
} = require("../utils/playerSelection");
const { emitPublicUpdate } = require("../socket/auctionSocket");
const { validatePurseConfig } = require("../utils/purseRules");
const provisionManager = require("../utils/provisionManager");

const parseBidRules = (value) => {
  if (!value) return [];
  try {
    const rules = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(rules)) return [];
    return rules.map((rule) => ({
      upTo:
        rule.upTo === "" || rule.upTo === null || rule.upTo === undefined
          ? null
          : Number(rule.upTo),
      increment: Number(rule.increment),
    }));
  } catch {
    return [];
  }
};

// Auction creation

const createAuction = asyncHandler(async (req, res) => {
  // Tracks whether we've uploaded a banner this request, so it can be
  // cleaned up on Cloudinary if the DB write below fails for any reason
  // (validation error, etc). Without this, a failed create still leaves
  // a billed, orphaned asset — same pattern as createTeam.
  let uploadedImage = null;

  try {
    if (req.file && !validateImageBuffer(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message: "Invalid banner image",
      });
    }

    const {
      name,
      description,
      date,
      startingBudget,
      teamBudget,
      minimumBid,
      bidIncrement,
      bidRules,
      maxTeams,
      maxPlayersPerTeam,
      playerSelectionMode,
      playerBasePrice,
      requiredPlayersPerTeam,
    } = req.body;

    if (
      playerSelectionMode !== undefined &&
      playerSelectionMode !== "" &&
      !SELECTION_MODES.includes(playerSelectionMode)
    ) {
      return res.status(400).json({
        success: false,
        message: `Player selection must be one of: ${SELECTION_MODES.join(", ")}`,
      });
    }

    // Required fields
    if (
      !name ||
      !date ||
      (teamBudget === undefined && startingBudget === undefined) ||
      minimumBid === undefined ||
      bidIncrement === undefined ||
      maxTeams === undefined ||
      maxPlayersPerTeam === undefined ||
      playerBasePrice === undefined ||
      playerBasePrice === ""
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required auction details",
      });
    }

    // Validate date
    const auctionDate = new Date(date);

    if (isNaN(auctionDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid auction date",
      });
    }

    // Date should be future
    if (auctionDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Auction date must be in the future",
      });
    }

    // teamBudget is the budget each created team receives. startingBudget
    // remains as a legacy field so older clients and records still work.
    const effectiveTeamBudget = Number(teamBudget ?? startingBudget);
    const effectiveStartingBudget = Number(startingBudget ?? teamBudget);
    if (!Number.isFinite(effectiveTeamBudget) || effectiveTeamBudget <= 0) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Total budget per team must be greater than 0",
        });
    }
    if (
      !Number.isFinite(effectiveStartingBudget) ||
      effectiveStartingBudget <= 0
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Starting budget must be greater than 0",
        });
    }

    if (Number(minimumBid) > effectiveTeamBudget) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Minimum bid cannot exceed the total budget per team",
        });
    }

    if (minimumBid <= 0) {
      return res.status(400).json({
        success: false,
        message: "Minimum bid must be greater than 0",
      });
    }

    if (bidIncrement <= 0) {
      return res.status(400).json({
        success: false,
        message: "Bid increment must be greater than 0",
      });
    }

    if (maxTeams < 2) {
      return res.status(400).json({
        success: false,
        message: "Auction must have at least 2 teams",
      });
    }

    if (maxPlayersPerTeam < 1) {
      return res.status(400).json({
        success: false,
        message: "Players per team must be at least 1",
      });
    }

    // Base price every player starts with + squad size used for the purse reserve.
    const purseError = validatePurseConfig({
      teamBudget: effectiveTeamBudget,
      playerBasePrice,
      minimumBid,
      requiredPlayersPerTeam,
      maxPlayersPerTeam,
    });
    if (purseError) {
      return res.status(400).json({ success: false, message: purseError });
    }

    let image = "";
    if (req.file) {
      const result = await uploadToCloudinary(
        req.file.buffer,
        "auctionpro/auctions",
      );
      image = result.secure_url;
      uploadedImage = result.public_id;
    }

    // Create auction
    const auction = await Auction.create({
      name,
      description,
      image,
      imagePublicId: uploadedImage || "",
      date: auctionDate,
      startingBudget: effectiveStartingBudget,
      teamBudget: effectiveTeamBudget,
      minimumBid,
      bidIncrement: Number(
        bidIncrement || parseBidRules(bidRules)[0]?.increment || 1,
      ),
      bidRules: parseBidRules(bidRules),
      maxTeams,
      maxPlayersPerTeam,
      playerBasePrice: Number(playerBasePrice),
      requiredPlayersPerTeam: Number(requiredPlayersPerTeam || 0),
      playerSelectionMode: normalizeSelectionMode(playerSelectionMode),
      status: "upcoming",
      createdBy: req.user._id,
    });
    let managerCredentials = null;
    let managerError = null;
    if (String(req.body.assignManager ?? "true").toLowerCase() !== "false") {
      try {
        managerCredentials = await provisionManager(auction);
      } catch (managerProvisionError) {
        console.error(
          "Manager provisioning failed; auction remains created:",
          managerProvisionError.message,
        );
        managerError =
          "Auction created, but the admin credentials could not be generated. Use the key button in Auction Management to create them.";
      }
    }

    res.status(201).json({
      success: true,
      message: "Auction created successfully",
      auction,
      ...(managerCredentials ? { managerCredentials } : {}),
      ...(managerError ? { managerError } : {}),
    });
  } catch (error) {
    // The DB write failed after the banner was already uploaded —
    // delete it rather than leaving it billed and unreferenced.
    if (uploadedImage) {
      try {
        await deleteFromCloudinary(uploadedImage);
      } catch (cleanupError) {
        console.error(
          "Failed to clean up orphaned auction banner:",
          cleanupError.message,
        );
      }
    }
    throw error;
  }
});

// Get all Auctions

const getAllAuctions = asyncHandler(async (req, res) => {
  const filter =
    req.user?.role === "auction_manager" ? { assignedUser: req.user._id } : {};
  const auctions = await Auction.find(filter)
    .select("-accessCode -assignedUser")
    .populate("createdBy", "name")
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    count: auctions.length,
    auctions,
  });
});

// GET SINGLE AUCTION

const getAuctionById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid auction ID",
    });
  }

  const auction = await Auction.findById(id)
    .select("-accessCode -assignedUser")
    .populate("createdBy", "name");

  if (!auction) {
    return res
      .status(404)
      .json({ success: false, message: "Auction not found" });
  }
  if (req.user?.role === "auction_manager") {
    const owns = await Auction.exists({ _id: id, assignedUser: req.user._id });
    if (!owns)
      return res
        .status(403)
        .json({ success: false, message: "You cannot access another auction" });
  }

  // Registration records are authoritative. Refresh the cached counter so
  // an old/stale approvedTeamsCount cannot falsely mark a 10-team auction full.
  const actualApprovedTeamsCount = await AuctionRegistration.countDocuments({
    auction: auction._id,
    status: "approved",
  });
  if (Number(auction.approvedTeamsCount || 0) !== actualApprovedTeamsCount) {
    auction.approvedTeamsCount = actualApprovedTeamsCount;
    await Auction.updateOne(
      { _id: auction._id },
      { $set: { approvedTeamsCount: actualApprovedTeamsCount } },
    );
  }

  res.status(200).json({
    success: true,
    auction,
  });
});

// UPDATE AUCTION

const updateAuction = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid auction ID",
    });
  }

  if (req.file && !validateImageBuffer(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({
      success: false,
      message: "Invalid banner image",
    });
  }

  const auction = await Auction.findById(id);

  if (!auction) {
    return res.status(404).json({
      success: false,
      message: "Auction not found",
    });
  }

  // Do not modify completed/live auctions
  if (auction.status === "live" || auction.status === "completed") {
    return res.status(400).json({
      success: false,
      message: `Cannot update a ${auction.status} auction`,
    });
  }

  // "image" is handled separately below (file upload / removal), so it's
  // deliberately left out of this generic text-field loop.
  const allowedFields = [
    "name",
    "description",
    "date",
    "startingBudget",
    "teamBudget",
    "minimumBid",
    "bidIncrement",
    "maxTeams",
    "maxPlayersPerTeam",
  ];

  allowedFields.forEach((field) => {
    if (req.body[field] !== undefined) {
      auction[field] = req.body[field];
    }
  });
  if (req.body.playerSelectionMode !== undefined) {
    if (!SELECTION_MODES.includes(req.body.playerSelectionMode))
      return res.status(400).json({
        success: false,
        message: `Player selection must be one of: ${SELECTION_MODES.join(", ")}`,
      });
    auction.playerSelectionMode = req.body.playerSelectionMode;
  }
  if (req.body.teamBudget !== undefined) {
    auction.teamBudget = Number(req.body.teamBudget);
    // Keep older consumers compatible while they migrate to teamBudget.
    if (req.body.startingBudget === undefined)
      auction.startingBudget = Number(req.body.teamBudget);
  }
  if (req.body.bidRules !== undefined)
    auction.bidRules = parseBidRules(req.body.bidRules);

  const numericFields = [
    "startingBudget",
    "teamBudget",
    "minimumBid",
    "bidIncrement",
    "maxTeams",
    "maxPlayersPerTeam",
    "playerBasePrice",
    "requiredPlayersPerTeam",
  ];
  const previousBasePrice = Number(auction.playerBasePrice || 0);
  for (const field of numericFields) {
    if (req.body[field] !== undefined) {
      const value = Number(req.body[field]);
      if (!Number.isFinite(value))
        return res
          .status(400)
          .json({ success: false, message: `${field} must be a valid number` });
      auction[field] = value;
    }
  }
  const effectiveBudget = Number(auction.teamBudget ?? auction.startingBudget);
  if (effectiveBudget <= 0)
    return res
      .status(400)
      .json({ success: false, message: "Team budget must be greater than 0" });
  if (
    Number(auction.minimumBid) <= 0 ||
    Number(auction.minimumBid) > effectiveBudget
  )
    return res
      .status(400)
      .json({
        success: false,
        message:
          "Minimum bid must be greater than 0 and cannot exceed team budget",
      });
  if (Number(auction.bidIncrement) < 1)
    return res
      .status(400)
      .json({ success: false, message: "Bid increment must be at least 1" });
  // Only validate the purse settings when they are (or were already) in use.
  if (Number(auction.playerBasePrice) > 0 || req.body.playerBasePrice !== undefined) {
    const purseError = validatePurseConfig({
      teamBudget: effectiveBudget,
      playerBasePrice: auction.playerBasePrice,
      minimumBid: auction.minimumBid,
      requiredPlayersPerTeam: auction.requiredPlayersPerTeam,
      maxPlayersPerTeam: auction.maxPlayersPerTeam,
    });
    if (purseError)
      return res.status(400).json({ success: false, message: purseError });
  }
  if (
    Number(auction.maxTeams) < 2 ||
    Number(auction.maxTeams) < Number(auction.approvedTeamsCount || 0)
  )
    return res
      .status(400)
      .json({
        success: false,
        message:
          "Maximum teams must be at least 2 and cannot be lower than approved teams",
      });
  if (Number(auction.maxPlayersPerTeam) < 1)
    return res
      .status(400)
      .json({
        success: false,
        message: "Maximum players per team must be at least 1",
      });

  // Validate date if changed
  if (req.body.date) {
    const newDate = new Date(req.body.date);

    if (isNaN(newDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid auction date",
      });
    }

    if (newDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Auction date must be in the future",
      });
    }

    auction.date = newDate;
  }

  // runValidators isn't needed here since auction.save() always
  // re-validates the whole document; a bad value in one of the
  // allowedFields (e.g. a negative startingBudget) now surfaces as
  // a clean field-level 400 via errorMiddleware.js instead of a
  // generic 500.
  await auction.save();

  // A new base price applies to every player who has not been sold yet.
  if (
    Number(auction.playerBasePrice) > 0 &&
    Number(auction.playerBasePrice) !== previousBasePrice
  ) {
    await Player.updateMany(
      { auction: auction._id, status: { $in: ["available", "unsold"] } },
      { $set: { basePrice: Number(auction.playerBasePrice) } },
    );
  }

  res.status(200).json({
    success: true,
    message: "Auction updated successfully",
    auction,
  });
});

// UPDATE AUCTION STATUS
//
// The cycle draft -> upcoming -> live -> completed is NOT strict: any status
// can be set from any other (e.g. completed -> upcoming, or re-opening a
// completed auction as live). Two statuses still go through the
// auction-control endpoints because they drive the live session:
//   live      -> POST /api/auction-control/start     (also re-opens completed)
//   completed -> POST /api/auction-control/complete  (when currently live)

const updateAuctionStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid auction ID",
    });
  }

  if (!STATUSES.includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Invalid auction status",
    });
  }

  const auction = await Auction.findById(id);

  if (!auction) {
    return res.status(404).json({
      success: false,
      message: "Auction not found",
    });
  }

  if (status === "live") {
    return res.status(400).json({
      success: false,
      message: "Use the auction-control start endpoint to make an auction live.",
    });
  }
  if (status === "completed" && auction.status === "live") {
    return res.status(400).json({
      success: false,
      message:
        "Use the auction-control complete endpoint to complete a live auction.",
    });
  }
  if (!canTransition(auction.status, status)) {
    return res.status(400).json({
      success: false,
      message: `Auction is already ${auction.status}.`,
    });
  }

  // Leaving "live" while a player is on the block would strand that player.
  if (auction.status === "live") {
    const onTheBlock = await Player.exists({ auction: id, status: "auctioning" });
    if (onTheBlock) {
      return res.status(409).json({
        success: false,
        message:
          "A player is currently being auctioned. Sell the player or mark them unsold first.",
      });
    }
  }

  auction.status = status;
  await auction.save();

  emitPublicUpdate(req.app.get("io"), auction._id, "status");

  res.status(200).json({
    success: true,
    message: `Auction status changed to ${status}`,
    auction,
  });
});

// DELETE AUCTION

const deleteAuction = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id))
    return res
      .status(400)
      .json({ success: false, message: "Invalid auction ID" });
  const auction = await Auction.findById(id);
  if (!auction)
    return res
      .status(404)
      .json({ success: false, message: "Auction not found" });
  if (["live", "completed"].includes(auction.status))
    return res
      .status(409)
      .json({
        success: false,
        message: `Cannot delete a ${auction.status} auction`,
      });
  const [teams, players] = await Promise.all([
    Team.find({ auction: id }).select("logo.publicId"),
    Player.find({ auction: id }).select("photo.publicId"),
  ]);
  const cloudinaryIds = [
    auction.imagePublicId,
    ...teams.map((item) => item.logo?.publicId),
    ...players.map((item) => item.photo?.publicId),
  ].filter(Boolean);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await Bid.deleteMany({ auction: id }, { session });
      await AuctionTransaction.deleteMany({ auction: id }, { session });
      await AuctionNotification.deleteMany({ auction: id }, { session });
      await AuctionRegistration.deleteMany({ auction: id }, { session });
      await AuctionSession.deleteMany({ auction: id }, { session });
      await Player.deleteMany({ auction: id }, { session });
      await Team.deleteMany({ auction: id }, { session });
      if (auction.assignedUser)
        await require("../models/User").deleteOne(
          { _id: auction.assignedUser, role: "auction_manager" },
          { session },
        );
      await Auction.deleteOne({ _id: id }, { session });
    });
  } finally {
    await session.endSession();
  }
  await Promise.allSettled(
    cloudinaryIds.map((publicId) => deleteFromCloudinary(publicId)),
  );
  return res
    .status(200)
    .json({
      success: true,
      message: "Auction and related records deleted successfully",
    });
});

const getAuctionManager = asyncHandler(async (req, res) => {
  const auction = await Auction.findById(req.params.id).populate(
    "assignedUser",
    "name username role",
  );
  if (!auction)
    return res
      .status(404)
      .json({ success: false, message: "Auction not found" });
  const manager = auction.assignedUser
    ? {
        _id: auction.assignedUser._id,
        name: auction.assignedUser.name,
        username: auction.assignedUser.username,
        role: auction.assignedUser.role,
      }
    : null;
  return res
    .status(200)
    .json({ success: true, manager, auctionId: auction.accessCode });
});
const resetAuctionManager = asyncHandler(async (req, res) => {
  const auction = await Auction.findById(req.params.id);
  if (!auction)
    return res
      .status(404)
      .json({ success: false, message: "Auction not found" });
  const managerCredentials = await provisionManager(auction);
  return res.status(200).json({ success: true, managerCredentials });
});
const removeAuctionManager = asyncHandler(async (req, res) => {
  const auction = await Auction.findById(req.params.id);
  if (!auction)
    return res
      .status(404)
      .json({ success: false, message: "Auction not found" });
  if (auction.assignedUser)
    await require("../models/User").deleteOne({
      _id: auction.assignedUser,
      role: "auction_manager",
    });
  auction.assignedUser = null;
  auction.accessCode = undefined;
  await auction.save();
  return res
    .status(200)
    .json({ success: true, message: "Auction manager removed" });
});

module.exports = {
  getAuctionManager,
  resetAuctionManager,
  removeAuctionManager,
  createAuction,
  getAllAuctions,
  getAuctionById,
  updateAuction,
  updateAuctionStatus,
  deleteAuction,
};
