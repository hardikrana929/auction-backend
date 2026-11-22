/**
 * "My team" report for a team owner: the players the team has, what each
 * one cost, and the purse summary. Used by the owner dashboard and the Excel
 * download, so both always show the same numbers.
 *
 * Contact numbers are deliberately NOT included (registration promises they
 * are visible to organisers only).
 */

const fullName = (player) =>
  [player.fullName, player.lastName].filter(Boolean).join(" ");

const TYPE_LABELS = { auction: "Bought in auction", icon: "Icon player", owner: "Team owner" };

/** Does this account own the team? (linked account, or matching owner e-mail) */
const isTeamOwner = (team, user) => {
  if (!team || !user) return false;
  if (team.owner && String(team.owner._id || team.owner) === String(user._id)) return true;
  const email = String(user.email || "").trim().toLowerCase();
  return Boolean(email) && String(team.ownerEmail || "").trim().toLowerCase() === email;
};

/**
 * @param {object} team     { name, totalBudget, remainingBudget }
 * @param {object} auction  { name, requiredPlayersPerTeam, maxPlayersPerTeam }
 * @param {object[]} players players of this team (sold to it, or icon/owner)
 */
const buildTeamReport = ({ team, auction, players }) => {
  const rows = (players || [])
    .map((player) => {
      const category = player.category || "auction";
      const price = category === "auction" ? Number(player.soldPrice || 0) : 0;
      return {
        id: String(player._id),
        auctionNumber: player.auctionNumber || null,
        name: fullName(player),
        role: player.role || "",
        villageTown: player.villageTown || "",
        age: player.age ?? null,
        battingHand: player.battingHand || "",
        bowlingStyle: player.bowlingStyle || "",
        experience: player.experience ?? 0,
        type: category,
        typeLabel: TYPE_LABELS[category] || TYPE_LABELS.auction,
        price,
        photo: player.photo?.url || "",
        soldAt: player.updatedAt || null,
      };
    })
    // icon player / owner first, then purchases in order of price
    .sort((a, b) => (a.price === 0) - (b.price === 0) || b.price - a.price);

  const spent = rows.reduce((sum, row) => sum + row.price, 0);
  const bought = rows.filter((row) => row.type === "auction").length;

  return {
    team: { name: team.name, totalBudget: Number(team.totalBudget || 0), remainingBudget: Number(team.remainingBudget || 0) },
    auction: { name: auction?.name || "" },
    summary: {
      totalBudget: Number(team.totalBudget || 0),
      spent,
      remainingBudget: Number(team.remainingBudget || 0),
      playersBought: bought,
      squadSize: rows.length,
      requiredPlayers: Number(auction?.requiredPlayersPerTeam || auction?.maxPlayersPerTeam || 0),
    },
    players: rows,
  };
};

/** Column definitions for the Excel sheet (header text + value getter). */
const EXPORT_COLUMNS = [
  { header: "Sr No", width: 7, value: (_, index) => index + 1 },
  { header: "Auction ID", width: 11, value: (row) => row.auctionNumber ?? "" },
  { header: "Player Name", width: 26, value: (row) => row.name },
  { header: "Type", width: 18, value: (row) => row.typeLabel },
  { header: "Role", width: 15, value: (row) => row.role },
  { header: "Village/Town", width: 18, value: (row) => row.villageTown },
  { header: "Age", width: 7, value: (row) => row.age ?? "" },
  { header: "Batting Hand", width: 14, value: (row) => row.battingHand },
  { header: "Bowling Style", width: 20, value: (row) => row.bowlingStyle },
  { header: "Experience (Years)", width: 18, value: (row) => row.experience },
  { header: "Purchase Price (₹)", width: 20, value: (row) => row.price, money: true },
];

module.exports = { isTeamOwner, buildTeamReport, EXPORT_COLUMNS, TYPE_LABELS };
