const mongoose = require("mongoose");

const auctionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Auction name is required"],
      trim: true,
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },

    image: { type: String, default: "" },
    imagePublicId: { type: String, default: "" },
    accessCode: { type: String, trim: true, uppercase: true, minlength: 8 },
    assignedUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    date: {
      type: Date,
      required: [true, "Auction date is required"],
    },

    startingBudget: {
      type: Number,
      required: [true, "Starting budget is required"],
      min: [0, "Budget cannot be negative"],
    },

    // Explicit per-team purse. Optional at schema level for compatibility
    // with auctions created before this field existed; new API requests require it.
    teamBudget: {
      type: Number,
      min: [1, "Team budget must be greater than 0"],
    },

    minimumBid: {
      type: Number,
      required: [true, "Minimum bid is required"],
      min: [0, "Minimum bid cannot be negative"],
    },

    // Players every team must end up with (e.g. 11). Drives the purse reserve.
    // 0 = not set: maxPlayersPerTeam is used.
    requiredPlayersPerTeam: { type: Number, default: 0, min: 0 },

    bidIncrement: {
      type: Number,
      required: [true, "Bid increment is required"],
      min: [1, "Bid increment must be at least 1"],
    },
    bidRules: {
      type: [
        {
          upTo: { type: Number, default: null, min: 0 },
          increment: { type: Number, required: true, min: 1 },
        },
      ],
      default: [],
      validate: {
        validator: (rules) =>
          !rules.length ||
          rules.every(
            (rule, index) =>
              Number(rule.increment) > 0 &&
              (index === 0 ||
                rules[index - 1].upTo == null ||
                rule.upTo == null ||
                Number(rule.upTo) > Number(rules[index - 1].upTo)),
          ),
        message:
          "Bid rule thresholds must increase and increments must be positive",
      },
    },

    maxTeams: {
      type: Number,
      required: [true, "Maximum teams are required"],
      min: [2, "Auction must have at least 2 teams"],
    },

    maxPlayersPerTeam: {
      type: Number,
      required: [true, "Maximum players per team are required"],
      min: [1, "Players per team must be at least 1"],
    },

    /* Tracks how many teams are currently APPROVED for this auction.
         Kept in sync by atomic $inc/$dec operations in
         auctionRegistrationController.js (approve/cancel) rather than
         by counting AuctionRegistration documents at check time, because
         a count-then-approve check across separate documents does NOT
         get protected by MongoDB's transaction conflict detection —
         two concurrent approvals of two different pending registrations
         can both read the same "under the cap" count and both commit.
         Writing this field on the Auction document itself forces real
         document-level contention, which transactions DO protect.*/

    approvedTeamsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    status: {
      type: String,
      enum: ["draft", "upcoming", "live", "completed", "cancelled"],
      default: "draft",
    },

    /* How the next player is picked while the auction is running:
       order  - by auctionOrder
       manual - admin picks a player (by auction ID / from the list)
       random - random player from those still available
       Chosen when the auction is created and can be changed from the
       auction-control dashboard. */
    playerSelectionMode: {
      type: String,
      enum: ["order", "manual", "random"],
      default: "order",
    },

    /* Last auction number handed out to a player ("Player ID" inside this
       auction). Incremented atomically ($inc) so numbers never repeat. */
    playerCounter: { type: Number, default: 0, min: 0 },

    /* Public "register as a player" link.
       The token is an unguessable random string embedded in the shareable URL.
       select:false keeps it out of every normal auction query/response, so it
       is only ever returned to admins / the auction manager through the
       dedicated /api/players/registration-link endpoints. */
    playerRegistrationToken: { type: String, select: false },
    playerRegistrationOpen: { type: Boolean, default: false },
    /* What the public registration form asks (chosen when the link is
       generated): { fields: { key: required|optional|hidden }, customFields: [...] }.
       Empty = the original default form. Sanitised by utils/registrationForm.js. */
    playerRegistrationForm: { type: mongoose.Schema.Types.Mixed, default: undefined },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

auctionSchema.index({ accessCode: 1 }, { unique: true, sparse: true });
auctionSchema.index({ playerRegistrationToken: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Auction", auctionSchema);
