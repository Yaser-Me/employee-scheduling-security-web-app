"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const { createBusiness } = require("../business");

const SESSION_KEY = "11111111-1111-4111-8111-111111111111";
const CHALLENGE_KEY = "22222222-2222-4222-8222-222222222222";
const EMPLOYEE_ID = "abcdefabcdefabcdefabcdef";

function hashPassword(password) {
    return crypto.createHash("sha256").update(password).digest("hex");
}

function waitForTurn() {
    return new Promise(function (resolve) {
        setTimeout(resolve, 5);
    });
}

function createFakeStore(options) {
    const values = options || {};
    const users = (values.users || []).map(function (user) {
        return { ...user };
    });
    const sessions = new Map();
    const employees = values.employees || [];
    const shifts = values.shifts || [];
    const documents = values.documents || [];
    const sentEmails = [];
    const accessLogs = [];

    function getUser(username) {
        return users.find(function (user) {
            return user.username === username;
        });
    }

    function getChallengeUser(challengeKey) {
        return users.find(function (user) {
            return user.twoFactorChallenge === challengeKey;
        });
    }

    function clearTwoFactor(user) {
        user.twoFactorCode = "";
        user.twoFactorExpiry = null;
        user.twoFactorChallenge = "";
        user.twoFactorAttempts = 0;
    }

    const persistence = {
        async findUser(username) {
            const user = getUser(username);
            return user ? { ...user } : null;
        },
        async findUserByTwoFactorChallenge(challengeKey) {
            const user = getChallengeUser(challengeKey);
            return user ? { ...user } : null;
        },
        async updatePassword(username, oldHash, newHash) {
            const user = getUser(username);
            if (!user || user.password !== oldHash) {
                return false;
            }
            user.password = newHash;
            return true;
        },
        async resetFailedLogins(username) {
            const user = getUser(username);
            if (user) {
                user.failedLogins = 0;
            }
        },
        async incrementFailedLogins(username) {
            const user = getUser(username);
            if (!user) {
                return 0;
            }
            user.failedLogins = Number(user.failedLogins || 0) + 1;
            return user.failedLogins;
        },
        async lockUser(username) {
            const user = getUser(username);
            if (user) {
                user.locked = true;
            }
        },
        async saveTwoFactorCode(username, code, expiry, challengeKey) {
            const user = getUser(username);
            user.twoFactorCode = code;
            user.twoFactorExpiry = expiry;
            user.twoFactorChallenge = challengeKey;
            user.twoFactorAttempts = 0;
        },
        async clearTwoFactorCode(username) {
            const user = getUser(username);
            if (user) {
                clearTwoFactor(user);
            }
        },
        async clearTwoFactorChallenge(challengeKey) {
            const user = getChallengeUser(challengeKey);
            if (user) {
                clearTwoFactor(user);
            }
        },
        async incrementTwoFactorAttempts(challengeKey) {
            const user = getChallengeUser(challengeKey);
            if (!user) {
                return 0;
            }
            user.twoFactorAttempts = Number(user.twoFactorAttempts || 0) + 1;
            return user.twoFactorAttempts;
        },
        async consumeTwoFactorCode(challengeKey, code, now) {
            const user = getChallengeUser(challengeKey);
            if (!user || user.locked || user.twoFactorCode !== code ||
                !(user.twoFactorExpiry instanceof Date) || user.twoFactorExpiry <= now) {
                return null;
            }
            const result = { ...user };
            clearTwoFactor(user);
            return result;
        },
        async saveSession(sessionKey, username, expiry, csrfToken) {
            sessions.set(sessionKey, {
                sessionKey: sessionKey,
                username: username,
                expiry: expiry,
                csrfToken: csrfToken
            });
        },
        async findSession(sessionKey) {
            const session = sessions.get(sessionKey);
            return session ? { ...session } : null;
        },
        async deleteSession(sessionKey) {
            sessions.delete(sessionKey);
        },
        async deleteUserSessions(username) {
            for (const [key, session] of sessions) {
                if (session.username === username) {
                    sessions.delete(key);
                }
            }
        },
        async updateSessionExpiry(sessionKey, expiry) {
            const session = sessions.get(sessionKey);
            if (session) {
                session.expiry = expiry;
            }
        },
        async updateSessionCsrfToken(sessionKey, csrfToken) {
            const session = sessions.get(sessionKey);
            if (session) {
                session.csrfToken = csrfToken;
            }
        },
        async addAccessLog(username, url, method) {
            accessLogs.push({ username: username, url: url, method: method });
        },
        async getEmployees() {
            return employees;
        },
        async addEmployee(employee) {
            employees.push(employee);
            return true;
        },
        async findEmployee(employeeId) {
            const id = String(employeeId).toLowerCase();
            return employees.find(function (employee) {
                return String(employee._id).toLowerCase() === id;
            }) || null;
        },
        async getShifts() {
            return shifts;
        },
        async getEmployeeDocuments(employeeId) {
            return documents.filter(function (document) {
                return document.employeeId.toLowerCase() === employeeId.toLowerCase();
            });
        },
        async countEmployeeDocuments(employeeId) {
            const count = documents.filter(function (document) {
                return document.employeeId.toLowerCase() === employeeId.toLowerCase();
            }).length;
            await waitForTurn();
            return count;
        },
        async addEmployeeDocument(employeeId, originalName, storedName) {
            await waitForTurn();
            documents.push({
                employeeId: employeeId,
                originalName: originalName,
                storedName: storedName
            });
        },
        async findEmployeeDocument() {
            return null;
        },
        async updateEmployee() {
            return false;
        }
    };

    const emailSystem = {
        async sendTwoFactorCode(email, code) {
            sentEmails.push({ type: "code", email: email, code: code });
        },
        async sendSuspiciousActivityEmail(email) {
            sentEmails.push({ type: "suspicious", email: email });
        },
        async sendAccountLockedEmail(email) {
            sentEmails.push({ type: "locked", email: email });
        }
    };

    return {
        accessLogs: accessLogs,
        documents: documents,
        emailSystem: emailSystem,
        employees: employees,
        persistence: persistence,
        sentEmails: sentEmails,
        sessions: sessions,
        users: users
    };
}

test("session operations reject crafted and malformed keys", async function () {
    let lookups = 0;
    const persistence = {
        async findSession() {
            lookups++;
            return { username: "alice", expiry: new Date(Date.now() + 60000) };
        },
        async deleteSession() {
            throw new Error("delete should not be called");
        },
        async updateSessionExpiry() {
            throw new Error("update should not be called");
        },
        async addAccessLog() {},
        async findUser() {
            return { username: "alice", locked: false };
        }
    };
    const business = createBusiness(persistence, {});

    assert.equal(await business.isValidSession({ $ne: null }), false);
    await business.logout({ $ne: null });
    await business.refreshSession("not-a-session-key");
    await business.logAccess({ $ne: null }, "/", "GET");
    assert.equal(lookups, 0);
});

test("sessions fail closed when expiry or account state is invalid", async function (t) {
    await t.test("active session returns a safe identity", async function () {
        const store = createFakeStore({
            users: [{ username: "alice", role: "employee", employeeId: EMPLOYEE_ID, locked: false }]
        });
        store.sessions.set(SESSION_KEY, {
            sessionKey: SESSION_KEY,
            username: "alice",
            expiry: new Date(Date.now() + 60000)
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        const identity = await business.getSessionIdentity(SESSION_KEY);

        assert.equal(identity.username, "alice");
        assert.equal(identity.role, "employee");
        assert.equal(identity.employeeId, EMPLOYEE_ID);
        assert.match(identity.csrfToken, /^[0-9a-f-]{36}$/);
        assert.equal(identity.password, undefined);
    });

    await t.test("missing expiry is deleted", async function () {
        const store = createFakeStore({ users: [{ username: "alice", locked: false }] });
        store.sessions.set(SESSION_KEY, { sessionKey: SESSION_KEY, username: "alice" });
        const business = createBusiness(store.persistence, store.emailSystem);

        assert.equal(await business.isValidSession(SESSION_KEY), false);
        assert.equal(store.sessions.has(SESSION_KEY), false);
    });

    await t.test("locked account session is deleted", async function () {
        const store = createFakeStore({ users: [{ username: "alice", locked: true }] });
        store.sessions.set(SESSION_KEY, {
            sessionKey: SESSION_KEY,
            username: "alice",
            expiry: new Date(Date.now() + 60000)
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        assert.equal(await business.isValidSession(SESSION_KEY), false);
        assert.equal(store.sessions.has(SESSION_KEY), false);
    });
});

test("login preserves password whitespace, migrates its hash, and creates a browser-bound challenge", async function () {
    const store = createFakeStore({
        users: [{
            username: "alice",
            password: hashPassword(" password "),
            email: "alice@example.test",
            failedLogins: 0,
            locked: false
        }]
    });
    const business = createBusiness(store.persistence, store.emailSystem);

    const result = await business.startLogin("alice", " password ");

    assert.equal(result.ok, true);
    assert.match(store.users[0].password, /^scrypt\$16384\$8\$5\$/);
    assert.match(result.challengeKey, /^[0-9a-f-]{36}$/);
    assert.equal(store.users[0].twoFactorChallenge, result.challengeKey);
    assert.match(store.users[0].twoFactorCode, /^\d{6}$/);
    assert.equal(store.sentEmails.length, 1);
});

test("two factor code is limited, locked-account aware, and consumed once", async function (t) {
    await t.test("one code creates at most one session", async function () {
        const store = createFakeStore({
            users: [{
                username: "alice",
                locked: false,
                twoFactorCode: "123456",
                twoFactorExpiry: new Date(Date.now() + 60000),
                twoFactorChallenge: CHALLENGE_KEY,
                twoFactorAttempts: 0
            }]
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        const results = await Promise.all([
            business.verifyTwoFactor(CHALLENGE_KEY, "123456"),
            business.verifyTwoFactor(CHALLENGE_KEY, "123456")
        ]);

        assert.equal(results.filter(function (result) { return result.ok; }).length, 1);
        assert.equal(store.sessions.size, 1);
        assert.match(Array.from(store.sessions.values())[0].csrfToken, /^[0-9a-f-]{36}$/);
    });

    await t.test("five bad codes invalidate the challenge", async function () {
        const store = createFakeStore({
            users: [{
                username: "alice",
                locked: false,
                twoFactorCode: "123456",
                twoFactorExpiry: new Date(Date.now() + 60000),
                twoFactorChallenge: CHALLENGE_KEY,
                twoFactorAttempts: 0
            }]
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        let result;
        for (let i = 0; i < 5; i++) {
            result = await business.verifyTwoFactor(CHALLENGE_KEY, "000000");
        }

        assert.deepEqual(result, { ok: false, message: "too many invalid attempts" });
        assert.equal(store.users[0].twoFactorChallenge, "");
        assert.equal(store.sessions.size, 0);
    });

    await t.test("locked user cannot use an existing code", async function () {
        const store = createFakeStore({
            users: [{
                username: "alice",
                locked: true,
                twoFactorCode: "123456",
                twoFactorExpiry: new Date(Date.now() + 60000),
                twoFactorChallenge: CHALLENGE_KEY
            }]
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        const result = await business.verifyTwoFactor(CHALLENGE_KEY, "123456");

        assert.deepEqual(result, { ok: false, message: "account is locked" });
        assert.equal(store.sessions.size, 0);
    });

    await t.test("invalid expiry cannot create a permanent code", async function () {
        const store = createFakeStore({
            users: [{
                username: "alice",
                locked: false,
                twoFactorCode: "123456",
                twoFactorExpiry: "not-a-date",
                twoFactorChallenge: CHALLENGE_KEY
            }]
        });
        const business = createBusiness(store.persistence, store.emailSystem);

        const result = await business.verifyTwoFactor(CHALLENGE_KEY, "123456");

        assert.deepEqual(result, { ok: false, message: "code expired" });
        assert.equal(store.users[0].twoFactorChallenge, "");
        assert.equal(store.sessions.size, 0);
    });
});

test("locking an account revokes its sessions and pending code", async function () {
    const store = createFakeStore({
        users: [{
            username: "alice",
            password: hashPassword("correct"),
            email: "alice@example.test",
            failedLogins: 9,
            locked: false,
            twoFactorCode: "123456",
            twoFactorExpiry: new Date(Date.now() + 60000),
            twoFactorChallenge: CHALLENGE_KEY
        }]
    });
    store.sessions.set(SESSION_KEY, {
        sessionKey: SESSION_KEY,
        username: "alice",
        expiry: new Date(Date.now() + 60000)
    });
    const business = createBusiness(store.persistence, store.emailSystem);

    const result = await business.startLogin("alice", "wrong");

    assert.deepEqual(result, { ok: false, message: "account is locked" });
    assert.equal(store.users[0].locked, true);
    assert.equal(store.users[0].twoFactorChallenge, "");
    assert.equal(store.sessions.size, 0);
    assert.equal(store.sentEmails.filter(function (email) { return email.type === "locked"; }).length, 1);
});

test("employee references are canonical and legacy schedules do not duplicate", async function () {
    const store = createFakeStore({
        employees: [{ _id: EMPLOYEE_ID, employeeId: "E001", name: "Alice" }],
        shifts: [
            {
                date: new Date("2026-07-23T00:00:00.000Z"),
                startTime: "09:00",
                endTime: "17:00",
                employees: [EMPLOYEE_ID.toUpperCase(), EMPLOYEE_ID]
            },
            {
                date: new Date("2026-07-22T00:00:00.000Z"),
                startTime: "13:00",
                endTime: "17:00",
                employees: ["E001"]
            }
        ],
        documents: [
            { employeeId: EMPLOYEE_ID, originalName: "one.pdf" },
            { employeeId: EMPLOYEE_ID.toUpperCase(), originalName: "wrong-bucket.pdf" }
        ]
    });
    const business = createBusiness(store.persistence, store.emailSystem);

    const schedule = await business.getEmployeeSchedule(EMPLOYEE_ID.toUpperCase());
    const documents = await business.getEmployeeDocuments(EMPLOYEE_ID.toUpperCase());

    assert.equal(schedule.ok, true);
    assert.equal(schedule.rows.length, 2);
    assert.equal(schedule.rows[0].date.toISOString(), "2026-07-22T00:00:00.000Z");
    assert.deepEqual(documents.map(function (document) { return document.originalName; }), ["one.pdf", "wrong-bucket.pdf"]);
});

test("mixed schedule date values sort by date and start time", async function () {
    const store = createFakeStore({
        employees: [{ _id: EMPLOYEE_ID, name: "Alice" }],
        shifts: [
            {
                date: "2026-07-22",
                startTime: "17:00",
                endTime: "21:00",
                employees: [EMPLOYEE_ID]
            },
            {
                date: new Date("2026-07-22T00:00:00.000Z"),
                startTime: "08:00",
                endTime: "12:00",
                employees: [EMPLOYEE_ID]
            }
        ]
    });
    const business = createBusiness(store.persistence, store.emailSystem);

    const schedule = await business.getEmployeeSchedule(EMPLOYEE_ID);

    assert.equal(schedule.rows[0].startTime, "08:00");
    assert.equal(schedule.rows[1].startTime, "17:00");
});

test("concurrent uploads cannot pass the five-document limit", async function () {
    const documents = [];
    for (let i = 0; i < 4; i++) {
        documents.push({ employeeId: EMPLOYEE_ID, originalName: i + ".pdf" });
    }
    const store = createFakeStore({
        employees: [{ _id: EMPLOYEE_ID, name: "Alice" }],
        documents: documents
    });
    const business = createBusiness(store.persistence, store.emailSystem);

    const results = await Promise.all([
        business.uploadEmployeeDocument(EMPLOYEE_ID.toUpperCase(), "a.pdf", "a-stored.pdf"),
        business.uploadEmployeeDocument(EMPLOYEE_ID, "b.pdf", "b-stored.pdf")
    ]);

    assert.equal(results.filter(function (result) { return result.ok; }).length, 1);
    assert.equal(store.documents.length, 5);
});

test("adding an employee uses MongoDB identity without replacing the collection", async function () {
    const store = createFakeStore({
        employees: [{ _id: EMPLOYEE_ID, employeeId: "E001", name: "Alice" }]
    });
    store.persistence.saveEmployees = async function () {
        throw new Error("full collection replacement should not be used");
    };
    const business = createBusiness(store.persistence, store.emailSystem);

    const result = await business.addNewEmployee("Bob", "5555-0102");

    assert.equal(result, "Employee added");
    assert.equal(store.employees.length, 2);
    assert.equal(store.employees[1].name, "Bob");
    assert.equal(store.employees[1].employeeId, undefined);
});
