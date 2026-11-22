/**
 * Fields that MUST be filled when a player is created, whether by an admin
 * ("Create player") or by the player himself (public registration link).
 * Both forms use this one list, so they can never drift apart again.
 * Base price is not a player field: it is set once, on the auction.
 */
const REQUIRED_PLAYER_FIELDS = [
  "fullName",
  "lastName",
  "contactNo",
  "villageTown",
  "role",
];

module.exports = { REQUIRED_PLAYER_FIELDS };
