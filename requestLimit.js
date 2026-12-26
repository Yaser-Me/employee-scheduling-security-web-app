"use strict";

/**
 * counts requests from each address and says no after the limit
 * the counts stay in memory, so they reset when the app restarts
 * @param {number} limit
 * @param {number} windowMs
 * @returns {Function}
 */
function createRequestLimit(limit, windowMs) {
  const counts = new Map();

  return function isAllowed(address) {
    const now = Date.now();

    for (const [key, entry] of counts) {
      if (entry.resetAt <= now) {
        counts.delete(key);
      }
    }

    if (!counts.has(address)) {
      counts.set(address, { count: 0, resetAt: now + windowMs });
    }

    const entry = counts.get(address);
    entry.count++;

    return entry.count <= limit;
  };
}

module.exports = { createRequestLimit: createRequestLimit };
