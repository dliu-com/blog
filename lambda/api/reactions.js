'use strict';

// Reader reactions: one per visitor per post (Facebook style). Readers don't sign in; a visitor is the
// dl_vid cookie that the traffic monitor's CloudFront function gives every browser on .dliu.com, so a
// reaction can be matched with that visitor's visits.
const crypto = require('crypto');

const REACTIONS = ['like', 'love', 'haha', 'sad'];
const VISITOR_COOKIE = 'dl_vid';
// The traffic monitor's visitor IDs: 8 to 40 characters.
const VISITOR_ID = /^[a-z0-9]{8,40}$/;
// Changes allowed per IP address per hour, across all posts. Stops one machine from clearing its
// cookie in a loop to inflate counts; it can't stop someone with many addresses.
const RATE_LIMIT = 60;
const RATE_WINDOW_SECONDS = 3600;

class ReactionInputError extends Error {}

function parseReaction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('reaction' in body)) {
    throw new ReactionInputError('Send {"reaction": "like" | "love" | "haha" | "sad" | null}');
  }
  const { reaction } = body;
  if (reaction !== null && !REACTIONS.includes(reaction)) throw new ReactionInputError(`reaction must be one of ${REACTIONS.join(', ')} or null`);
  return reaction;
}

// The traffic monitor's viewer function issues dl_vid (signed, 40 characters starting with "s") and, when it replaces
// a legacy unsigned ID, also dl_vprev with the old one. The blog never creates a visitor ID itself.
const VISITOR_PREV_COOKIE = 'dl_vprev';
const isSignedVisitor = (id) => /^s[a-z0-9]{39}$/.test(id);
// The old ID is a legacy one: valid format, and not itself a signed ID.
const isLegacyVisitor = (id) => VISITOR_ID.test(id) && !isSignedVisitor(id);

// Expires dl_vprev once the reactions have moved, with the same attributes it was set with.
function clearPrevCookie(siteUrl, rootDomain) {
  const url = new URL(siteUrl);
  const host = url.hostname.toLowerCase();
  const root = String(rootDomain || '').toLowerCase();
  const domain = root && (host === root || host.endsWith(`.${root}`)) ? `Domain=.${root}; ` : '';
  return `${VISITOR_PREV_COOKIE}=; ${domain}Path=/; Max-Age=0; ${url.protocol === 'https:' ? 'Secure; ' : ''}HttpOnly; SameSite=Lax`;
}

// IP addresses are only kept hashed, in rate-limit windows that expire.
const viewerKey = (ip) => crypto.createHash('sha256').update(`viewer:${ip || 'unknown'}`).digest('hex');

// Always all four, never negative.
function toCounts(item) {
  return Object.fromEntries(REACTIONS.map((name) => [name, Math.max(0, Number((item && item[name]) || 0))]));
}

module.exports = {
  RATE_LIMIT, RATE_WINDOW_SECONDS, REACTIONS, ReactionInputError, VISITOR_COOKIE, VISITOR_ID,
  VISITOR_PREV_COOKIE, clearPrevCookie, isLegacyVisitor, isSignedVisitor, parseReaction, toCounts, viewerKey,
};
