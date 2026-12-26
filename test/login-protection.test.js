"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const { app, setDependencies } = require("../app");
const { createBusiness } = require("../business");
const { createRequestLimit } = require("../requestLimit");
const passwords = require("../passwords");

const emailSystem = {
    async sendTwoFactorCode() {},
    async sendSuspiciousActivityEmail() {},
    async sendAccountLockedEmail() {}
};

function createLoginStore(users) {
    return {
        async findUser(username) {
            return users[username] || null;
        },
        async incrementFailedLogins() {
            return 1;
        }
    };
}

async function startServer() {
    return await new Promise(function (resolve) {
        const server = app.listen(0, "127.0.0.1", function () {
            resolve(server);
        });
    });
}

test("unknown, locked and wrong-password logins do the same password work", async function (t) {
    const hash = await passwords.hashPassword("correct");
    const oldHash = crypto.createHash("sha256").update("correct").digest("hex");
    const business = createBusiness(createLoginStore({
        alice: { username: "alice", password: hash, locked: false },
        locked: { username: "locked", password: hash, locked: true },
        old: { username: "old", password: oldHash, locked: false }
    }), emailSystem);
    const scrypt = t.mock.method(crypto, "scrypt");

    for (const username of ["nobody", "locked", "alice", "old"]) {
        scrypt.mock.resetCalls();
        const result = await business.startLogin(username, "wrong");

        assert.deepEqual(result, { ok: false, message: "invalid login" }, username);
        assert.equal(scrypt.mock.callCount(), 1, username);
    }
});

test("a locked account stays locked with the correct password", async function () {
    const hash = await passwords.hashPassword("correct");
    const business = createBusiness(createLoginStore({
        locked: { username: "locked", password: hash, locked: true }
    }), emailSystem);

    assert.deepEqual(await business.startLogin("locked", "correct"), {
        ok: false,
        message: "invalid login"
    });
});

test("request limit counts each address and opens again after the window", function (t) {
    t.mock.timers.enable({ apis: ["Date"] });
    const isAllowed = createRequestLimit(2, 1000);

    assert.equal(isAllowed("a"), true);
    assert.equal(isAllowed("a"), true);
    assert.equal(isAllowed("a"), false);
    assert.equal(isAllowed("b"), true);

    t.mock.timers.tick(1000);
    assert.equal(isAllowed("a"), true);
});

test("pages have security headers and login tries are limited", async function (t) {
    setDependencies(createLoginStore({}), emailSystem);
    const server = await startServer();
    t.after(function () {
        server.close();
    });
    const address = "http://127.0.0.1:" + server.address().port;

    const page = await fetch(address + "/login");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
    assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(page.headers.get("x-content-type-options"), "nosniff");
    assert.equal(page.headers.get("x-frame-options"), "DENY");
    assert.equal(page.headers.get("referrer-policy"), "same-origin");
    assert.equal(page.headers.get("x-powered-by"), null);

    for (const path of ["/login", "/twofactor"]) {
        const options = {
            method: "POST",
            redirect: "manual",
            body: new URLSearchParams({ username: "nobody", password: "wrong", code: "000000" })
        };

        let i = 0;
        while (i < 8) {
            assert.equal((await fetch(address + path, options)).status, 302, path);
            i++;
        }

        const blocked = await fetch(address + path, options);
        assert.equal(blocked.status, 429, path);
        assert.match(await blocked.text(), /Too many attempts/);
    }
});
