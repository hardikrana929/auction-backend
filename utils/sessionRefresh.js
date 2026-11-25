/**
 * Silent session renewal.
 *
 * A login token expires after JWT_EXPIRES_IN (default 30 days). Instead of
 * throwing the person back to the login page the next time they open the
 * app, the frontend swaps the expired token for a fresh one - as long as it
 * expired no more than the grace period ago (default 30 days) and the
 * account was not logged out / disabled in the meantime (tokenVersion).
 */
const DEFAULT_GRACE_DAYS = 30;

const getGraceSeconds = () => {
  const days = Number(process.env.JWT_REFRESH_GRACE_DAYS);
  return (Number.isFinite(days) && days >= 0 ? days : DEFAULT_GRACE_DAYS) * 86400;
};

/** @param exp token expiry in seconds since epoch */
const isWithinRefreshGrace = ({ exp, nowSec = Math.floor(Date.now() / 1000), graceSec = getGraceSeconds() }) =>
  Number.isFinite(exp) && nowSec <= exp + graceSec;

module.exports = { isWithinRefreshGrace, getGraceSeconds, DEFAULT_GRACE_DAYS };
