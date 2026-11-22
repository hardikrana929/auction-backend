const { getBidIncrement } = require("./bidRules");
const {
  getAuctionBasePrice,
  getRequiredPlayers,
  computePurseLimits,
  rupees,
} = require("./purseRules");

/**
 * Admin-controlled bidding (IPL style).
 *
 * Teams do not bid themselves. The admin watches the room, and every time a
 * team "raises a hand" presses the Bidding button, which moves the current bid
 * up by the increment that applies at the current price (auction.bidRules, or
 * the flat auction.bidIncrement as a fallback).
 */

/**
 * Price shown when a player first comes up: the auction's base price
 * (chosen when the auction was created), never below the minimum bid.
 */
const getOpeningBid = (player, auction) =>
  Math.max(getAuctionBasePrice(auction, player), Number(auction?.minimumBid || 0));

/** Increment that applies at the given price. */
const getRaiseIncrement = (currentBid, auction) =>
  getBidIncrement(currentBid, auction?.bidRules, auction?.bidIncrement);

/** The amount the current bid becomes after one raise. */
const getNextRaise = (currentBid, auction) => {
  const current = Number(currentBid || 0);
  const increment = getRaiseIncrement(current, auction);
  return { increment, nextBid: current + increment };
};

/**
 * Can this team buy the player at the current bid?
 *
 * Besides the plain purse check, the team must keep enough money to still
 * fill its squad at the base price (see utils/purseRules.js). Pass the auction
 * to switch that reserve rule on.
 *
 * Returns { canBuy, reason, reserve, maxBid, slotsAfter }.
 */
const getBuyEligibility = ({ team, amount, maxPlayersPerTeam, auction, player }) => {
  const none = { reserve: 0, maxBid: 0, slotsAfter: 0 };
  if (!team) return { canBuy: false, reason: "Team not found", ...none };

  const squad = Array.isArray(team.players)
    ? team.players.length
    : Number(team.playersCount || 0);
  const remaining = Number(team.remainingBudget || 0);

  const limits = auction
    ? computePurseLimits({
        remainingBudget: remaining,
        squadCount: squad,
        requiredPlayers: getRequiredPlayers(auction),
        basePrice: getAuctionBasePrice(auction, player),
      })
    : { slotsAfter: 0, reserve: 0, maxBid: remaining };

  const result = (canBuy, reason = "") => ({ canBuy, reason, ...limits });

  if (team.status && team.status !== "active")
    return result(false, "Team is inactive");

  const bid = Number(amount || 0);
  if (!(bid > 0)) return result(false, "No bid to buy");

  const limit = Number(maxPlayersPerTeam || 0);
  if (limit > 0 && squad >= limit) return result(false, "Squad is full");

  if (remaining < bid) return result(false, "Not enough budget");

  if (bid > limits.maxBid)
    return result(
      false,
      `Must keep ${rupees(limits.reserve)} reserved for ${limits.slotsAfter} more player${limits.slotsAfter === 1 ? "" : "s"}`,
    );

  return result(true);
};

module.exports = {
  getOpeningBid,
  getRaiseIncrement,
  getNextRaise,
  getBuyEligibility,
};
