/**
 * Purse (budget) rules.
 *
 * A team must always be able to afford a full squad. Example:
 *   purse 1 Cr, squad of 11, base price 1 Lac, icon player + owner already in
 *   the squad (2 players). Buying the next player leaves 8 more to buy, so
 *   8 x 1 Lac = 8 Lac stays reserved and the most that team can pay is
 *   1 Cr - 8 Lac = 92 Lac. Every purchase lowers the purse and the number of
 *   players still needed, so the reserve shrinks as the squad fills.
 */

const rupees = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

/**
 * The base price every player starts with. It is set once, when the auction
 * is created. Auctions created before that setting existed fall back to the
 * player's own base price / the minimum bid, so they keep working.
 */
const getAuctionBasePrice = (auction, player) => {
  const fromAuction = Number(auction?.playerBasePrice || 0);
  if (fromAuction > 0) return fromAuction;
  return Math.max(
    Number(player?.basePrice || 0),
    Number(auction?.minimumBid || 0),
  );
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
  playerBasePrice,
  minimumBid,
  requiredPlayersPerTeam,
  maxPlayersPerTeam,
}) => {
  const budget = Number(teamBudget);
  const base = Number(playerBasePrice);
  if (!Number.isFinite(base) || base <= 0)
    return "Player base price must be greater than 0";
  if (base < Number(minimumBid || 0))
    return "Player base price cannot be lower than the minimum bid";
  if (base > budget)
    return "Player base price cannot exceed the total budget per team";

  const required = Number(requiredPlayersPerTeam || 0);
  if (required) {
    if (!Number.isInteger(required) || required < 1)
      return "Players required per team must be a whole number of at least 1";
    if (required > Number(maxPlayersPerTeam))
      return "Players required per team cannot exceed the maximum players per team";
    if (required * base > budget)
      return `Budget is too low: ${required} players at ${rupees(base)} need ${rupees(required * base)}, but the team budget is ${rupees(budget)}`;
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
