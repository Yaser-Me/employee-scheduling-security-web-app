"use strict";

const crypto = require("crypto");

const LEGACY_HASH_PATTERN = /^[0-9a-f]{64}$/i;
const SCRYPT_PREFIX = "scrypt$16384$8$5$";
const SALT_PATTERN = /^[0-9a-f]{32}$/i;
const HASH_PATTERN = /^[0-9a-f]{128}$/i;

function derivePassword(password, salt) {
  return new Promise(function (resolve, reject) {
    crypto.scrypt(password, salt, 64, {
      N: 16384,
      r: 8,
      p: 5,
      maxmem: 64 * 1024 * 1024
    }, function (err, result) {
      if (err) {
        reject(err);
        return;
      }

      resolve(result);
    });
  });
}

function sameHash(left, right) {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");

  return leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

async function hashPassword(password) {
  if (typeof password !== "string") {
    throw new TypeError("Password must be a string");
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await derivePassword(password, salt);

  return SCRYPT_PREFIX + salt + "$" + hash.toString("hex");
}

async function verifyPassword(storedHash, password) {
  if (typeof storedHash !== "string" || typeof password !== "string") {
    return { ok: false, needsUpgrade: false };
  }

  if (LEGACY_HASH_PATTERN.test(storedHash)) {
    const legacyHash = crypto.createHash("sha256").update(password).digest("hex");
    const ok = sameHash(storedHash, legacyHash);
    return {
      ok: ok,
      needsUpgrade: ok
    };
  }

  if (!storedHash.startsWith(SCRYPT_PREFIX)) {
    return { ok: false, needsUpgrade: false };
  }

  const parts = storedHash.slice(SCRYPT_PREFIX.length).split("$");
  if (parts.length !== 2 || !SALT_PATTERN.test(parts[0]) || !HASH_PATTERN.test(parts[1])) {
    return { ok: false, needsUpgrade: false };
  }

  const hash = await derivePassword(password, parts[0]);
  return {
    ok: sameHash(parts[1], hash.toString("hex")),
    needsUpgrade: false
  };
}

module.exports = {
  hashPassword: hashPassword,
  verifyPassword: verifyPassword
};
