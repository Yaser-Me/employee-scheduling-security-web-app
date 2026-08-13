"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const oldNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";

const { app, setDependencies } = require("../app");

const CHALLENGE_KEY = "55555555-5555-4555-8555-555555555555";

test("production session cookie is HttpOnly, SameSite, and Secure", async function () {
    const user = {
        username: "alice",
        locked: false,
        twoFactorCode: "123456",
        twoFactorExpiry: new Date(Date.now() + 60000),
        twoFactorChallenge: CHALLENGE_KEY
    };
    let codeUsed = false;
    const sessions = [];
    const persistence = {
        async findUserByTwoFactorChallenge(challengeKey) {
            if (!codeUsed && challengeKey === CHALLENGE_KEY) {
                return { ...user };
            }
            return null;
        },
        async consumeTwoFactorCode(challengeKey, code, now) {
            if (codeUsed || challengeKey !== CHALLENGE_KEY || code !== user.twoFactorCode ||
                user.twoFactorExpiry <= now) {
                return null;
            }

            codeUsed = true;
            return { ...user };
        },
        async saveSession(sessionKey, username, expiry, csrfToken) {
            sessions.push({
                sessionKey: sessionKey,
                username: username,
                expiry: expiry,
                csrfToken: csrfToken
            });
        }
    };
    setDependencies(persistence, {});

    const server = await new Promise(function (resolve) {
        const value = app.listen(0, "127.0.0.1", function () {
            resolve(value);
        });
    });
    const address = "http://127.0.0.1:" + server.address().port;

    try {
        const response = await fetch(address + "/twofactor", {
            method: "POST",
            redirect: "manual",
            headers: { Cookie: "twoFactorChallenge=" + CHALLENGE_KEY },
            body: new URLSearchParams({ code: "123456" })
        });
        const sessionCookie = response.headers.getSetCookie().find(function (cookie) {
            return cookie.startsWith("sessionKey=");
        });

        assert.equal(response.status, 302);
        assert.equal(response.headers.get("location"), "/");
        assert.equal(sessions.length, 1);
        assert.ok(sessionCookie);
        assert.match(sessionCookie, /; HttpOnly/i);
        assert.match(sessionCookie, /; SameSite=Lax/i);
        assert.match(sessionCookie, /; Secure/i);
    } finally {
        await new Promise(function (resolve) {
            server.close(resolve);
        });

        if (oldNodeEnv === undefined) {
            delete process.env.NODE_ENV;
        } else {
            process.env.NODE_ENV = oldNodeEnv;
        }
    }
});
