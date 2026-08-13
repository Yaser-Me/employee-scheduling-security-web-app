"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const createPersistence = require("../persistence");

test("malformed database IDs return not found instead of throwing", async function () {
    const persistence = createPersistence();

    assert.equal(await persistence.findEmployee("not-an-object-id"), null);
    assert.equal(await persistence.findShift("not-an-object-id"), null);
    assert.equal(await persistence.addShift("not-an-object-id", "2026-08-20", "09:00", "17:00"), null);
    assert.equal(await persistence.updateShift("not-an-object-id", ["also-invalid"], "2026-08-20", "09:00", "17:00"), false);
    assert.equal(await persistence.deleteShift("not-an-object-id", ["also-invalid"]), false);
    assert.equal(await persistence.findEmployeeDocument("not-an-object-id"), null);
    assert.equal(await persistence.updateEmployee("not-an-object-id", "Alice", "5555-0101"), false);
});

test("database query keys reject object values", async function () {
    const persistence = createPersistence();
    const craftedValue = { $ne: null };

    assert.equal(await persistence.findUser(craftedValue), null);
    assert.equal(await persistence.findUserByTwoFactorChallenge(craftedValue), null);
    assert.equal(await persistence.updatePassword(craftedValue, "old", "new"), false);
    assert.equal(await persistence.findSession(craftedValue), null);
    assert.equal(await persistence.deleteSession(craftedValue), undefined);
    assert.equal(await persistence.updateSessionExpiry(craftedValue, new Date()), undefined);
    assert.deepEqual(await persistence.getEmployeeDocuments(craftedValue), []);
    assert.equal(await persistence.countEmployeeDocuments(craftedValue), 0);
});

test("missing MongoDB configuration reports a clear startup error", async function () {
    const oldUri = process.env.MONGO_URI;
    delete process.env.MONGO_URI;

    try {
        const persistence = createPersistence();
        await assert.rejects(persistence.connect(), /MONGO_URI environment variable is required/);
    } finally {
        if (oldUri === undefined) {
            delete process.env.MONGO_URI;
        } else {
            process.env.MONGO_URI = oldUri;
        }
    }
});

test("missing MongoDB database name reports a clear startup error", async function () {
    const oldUri = process.env.MONGO_URI;
    const oldDbName = process.env.MONGO_DB_NAME;
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017";
    delete process.env.MONGO_DB_NAME;

    try {
        const persistence = createPersistence();
        await assert.rejects(persistence.connect(), /MONGO_DB_NAME environment variable is required/);
    } finally {
        if (oldUri === undefined) {
            delete process.env.MONGO_URI;
        } else {
            process.env.MONGO_URI = oldUri;
        }

        if (oldDbName === undefined) {
            delete process.env.MONGO_DB_NAME;
        } else {
            process.env.MONGO_DB_NAME = oldDbName;
        }
    }
});
