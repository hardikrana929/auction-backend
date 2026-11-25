/**
 * Purse (budget) rules.
 *
 * A team must always be able to afford a full squad. Example:
 *   purse 1 Cr, squad of 11, opening bid 1 Lac, icon player + owner already in
 *   the squad (2 players). Buying the next player leaves 8 more to buy, so
 *   8 x 1 Lac = 8 Lac stays reserved and the most that team can pay is
 *   1 Cr - 8 Lac = 92 Lac. Every purchase lowers the purse and the number of
 *   players still needed, so the reserve shrinks as the squad fills.
 */

const rupees = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

/**
 * The price every player starts bidding at = the auction's "Minimum opening
 * bid", chosen when the auction is created. Change it there and it applies to
 * all players. (The player's own stored base price is only a fallback for an
 * auction that somehow has no opening bid.)
 */
const getAuctionBasePrice = (auction, player) => {
  const opening = Number(auction?.minimumBid || 0);
  return opening > 0 ? opening : Number(player?.basePrice || 0);
};

/** Players a team has to have in its squad (11 in a cricket team). */
const getRequiredPlayers = (auction) => {
  const required = Number(auction?.requiredPlayersPerTeam || 0);
  if (required > 0) return required;
  return Number(auction?.maxPlayersPerTeam || 0);
};

/**
 * What a team may spend on the player currently on the block.
 * `squadCount` = players the team already has (icon player and owner count).
 */
const computePurseLimits = ({
  remainingBudget,
  squadCount,
  requiredPlayers,
  basePrice,
}) => {
  const remaining = Number(remainingBudget || 0);
  const squad = Number(squadCount || 0);
  const required = Number(requiredPlayers || 0);
  const base = Number(basePrice || 0);

  // After buying this player, how many more are still needed?
  const slotsAfter = Math.max(0, required - squad - 1);
  const reserve = slotsAfter * base;
  return {
    slotsAfter,
    reserve,
    maxBid: Math.max(0, remaining - reserve),
  };
};

/** Sanity check of the purse settings chosen when an auction is created/edited. */
const validatePurseConfig = ({
  teamBudget,
  minimumBid,
  requiredPlayersPerTeam,
  maxPlayersPerTeam,
}) => {
  const budget = Number(teamBudget);
  const base = Number(minimumBid); // the opening bid is the starting price
  if (!Number.isFinite(base) || base <= 0)
    return "Minimum opening bid must be greater than 0";
  if (base > budget)
    return "Minimum opening bid cannot exceed the total budget per team";

  const required = Number(requiredPlayersPerTeam || 0);
  if (required) {
    if (!Number.isInteger(required) || required < 1)
      return "Players required per team must be a whole number of at least 1";
    if (required > Number(maxPlayersPerTeam))
      return "Players required per team cannot exceed the maximum players per team";
    if (required * base > budget)
      return `Budget is too low: ${required} players at the opening bid of ${rupees(base)} need ${rupees(required * base)}, but the team budget is ${rupees(budget)}`;
  }
  return null;
};

module.exports = {
  rupees,
  getAuctionBasePrice,
  getRequiredPlayers,
  computePurseLimits,
  validatePurseConfig,
};
