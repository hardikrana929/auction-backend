const express = require("express");
const {
  getMyTeams,
  getMyTeamReport,
  exportMyTeam,
} = require("../controllers/teamOwnerController");
const { protectRoute } = require("../middleware/authMiddleware");

const router = express.Router();

// Team owner only (ownership is checked in the controller).
router.get("/teams", protectRoute, getMyTeams);
router.get("/teams/:teamId/report", protectRoute, getMyTeamReport);
router.get("/teams/:teamId/export", protectRoute, exportMyTeam);

module.exports = router;
