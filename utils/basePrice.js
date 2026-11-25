const Player = require("../models/Player");

/**
 * One base price for the whole auction. Whenever it is set or changed, every
 * player who has not been sold yet (available or unsold) gets the same
 * amount. A player already on the block keeps the price he started with, and
 * sold players keep their record. Players who come up later pick the price up
 * when their bidding starts (see startNextPlayer).
 *
 * @returns {Promise<number>} how many players were updated
 */
const syncPlayerBasePrices = async (auctionId, basePrice) => {
  const price = Number(basePrice);
  if (!(price > 0)) return 0;
  const result = await Player.updateMany(
    { auction: auctionId, status: { $in: ["available", "unsold"] } },
    { $set: { basePrice: price } },
  );
  return result.modifiedCount ?? result.nModified ?? 0;
};

module.exports = { syncPlayerBasePrices };
