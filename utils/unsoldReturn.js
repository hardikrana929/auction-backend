/**
 * Unsold players get another chance.
 *
 * When every player has been through the auction (none left "available") but
 * some teams still do not have enough players for a full squad, the unsold
 * players are put back into the auction instead of ending it.
 */

/** Teams that still need players: squad smaller than the required size. */
const countTeamsNeedingPlayers = (teams, requiredPlayers) => {
  const required = Number(requiredPlayers || 0);
  if (required <= 0) return 0;
  return (teams || []).filter(
    (team) =>
      (!team.status || team.status === "active") &&
      (team.players || []).length < required,
  ).length;
};

const shouldReturnUnsold = ({
  availableCount,
  unsoldCount,
  teams,
  requiredPlayers,
}) =>
  Number(availableCount) === 0 &&
  Number(unsoldCount) > 0 &&
  countTeamsNeedingPlayers(teams, requiredPlayers) > 0;

module.exports = { countTeamsNeedingPlayers, shouldReturnUnsold };
