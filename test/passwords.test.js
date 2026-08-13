"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const passwords = require("../passwords");

test("passwords use salted scrypt hashes", async function () {
  const first = await passwords.hashPassword("correct horse battery staple");
  const second = await passwords.hashPassword("correct horse battery staple");

  assert.match(first, /^scrypt\$16384\$8\$5\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(first, second);
  assert.deepEqual(await passwords.verifyPassword(first, "correct horse battery staple"), {
    ok: true,
    needsUpgrade: false
  });
  assert.deepEqual(await passwords.verifyPassword(first, "wrong password"), {
    ok: false,
    needsUpgrade: false
  });
});

test("valid legacy hashes are marked for migration", async function () {
  const legacyHash = crypto.createHash("sha256").update("old password").digest("hex");

  assert.deepEqual(await passwords.verifyPassword(legacyHash, "old password"), {
    ok: true,
    needsUpgrade: true
  });
  assert.deepEqual(await passwords.verifyPassword(legacyHash, "wrong password"), {
    ok: false,
    needsUpgrade: false
  });
});
