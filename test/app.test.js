"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { app, setDependencies } = require("../app");

const ALICE_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const BOB_ID = "bbbbbbbbbbbbbbbbbbbbbbbb";
const ALICE_SESSION = "11111111-1111-4111-8111-111111111111";
const BOB_SESSION = "22222222-2222-4222-8222-222222222222";
const ADMIN_SESSION = "33333333-3333-4333-8333-333333333333";
const ORPHAN_SESSION = "44444444-4444-4444-8444-444444444444";
const ALICE_CSRF = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOB_CSRF = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_CSRF = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORPHAN_CSRF = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function createRouteStore() {
    const users = [
        { username: "alice", role: "employee", employeeId: ALICE_ID, locked: false },
        { username: "bob", role: "employee", employeeId: BOB_ID, locked: false },
        { username: "admin", role: "admin", locked: false },
        { username: "orphan", role: "employee", locked: false }
    ];
    const employees = [
        { _id: ALICE_ID, name: "Alice", phone: "5555-0101", photo: "employee.png" },
        { _id: BOB_ID, name: "Bob", phone: "5555-0102", photo: "employee2.png" }
    ];
    const sessions = new Map([
        [ALICE_SESSION, { sessionKey: ALICE_SESSION, username: "alice", expiry: new Date(Date.now() + 60000), csrfToken: ALICE_CSRF }],
        [BOB_SESSION, { sessionKey: BOB_SESSION, username: "bob", expiry: new Date(Date.now() + 60000), csrfToken: BOB_CSRF }],
        [ADMIN_SESSION, { sessionKey: ADMIN_SESSION, username: "admin", expiry: new Date(Date.now() + 60000), csrfToken: ADMIN_CSRF }],
        [ORPHAN_SESSION, { sessionKey: ORPHAN_SESSION, username: "orphan", expiry: new Date(Date.now() + 60000), csrfToken: ORPHAN_CSRF }]
    ]);
    const documents = [];
    const shifts = [];
    const authorizationLogs = [];
    const accessLogs = [];
    let nextDocumentId = 1;
    let nextShiftId = 500;

    function findUser(username) {
        return users.find(function (user) {
            return user.username === username;
        }) || null;
    }

    function findEmployee(employeeId) {
        const id = String(employeeId).toLowerCase();
        return employees.find(function (employee) {
            return String(employee._id).toLowerCase() === id;
        }) || null;
    }

    const persistence = {
        async findSession(sessionKey) {
            return sessions.get(sessionKey) || null;
        },
        async deleteSession(sessionKey) {
            sessions.delete(sessionKey);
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
        async findUser(username) {
            return findUser(username);
        },
        async getEmployees() {
            return employees;
        },
        async findEmployee(employeeId) {
            return findEmployee(employeeId);
        },
        async getShifts() {
            return shifts;
        },
        async findShift(shiftId) {
            return shifts.find(function (shift) {
                return shift._id === String(shiftId).toLowerCase();
            }) || null;
        },
        async addShift(employeeId, date, startTime, endTime) {
            const shiftId = String(nextShiftId++).padStart(24, "0");
            shifts.push({
                _id: shiftId,
                date: date,
                startTime: startTime,
                endTime: endTime,
                employees: [employeeId]
            });
            return shiftId;
        },
        async updateShift(shiftId, employeeIds, date, startTime, endTime) {
            const shift = shifts.find(function (value) {
                const normalizedEmployeeIds = employeeIds.map(function (employeeId) {
                    return String(employeeId).toLowerCase();
                });
                const normalizedShiftEmployees = value.employees.map(function (employeeId) {
                    return String(employeeId).toLowerCase();
                });

                return value._id === shiftId &&
                    normalizedShiftEmployees.some(function (employeeId) {
                        return normalizedEmployeeIds.includes(employeeId);
                    }) &&
                    normalizedShiftEmployees.every(function (employeeId) {
                        return normalizedEmployeeIds.includes(employeeId);
                    });
            });

            if (!shift) {
                return false;
            }

            shift.date = date;
            shift.startTime = startTime;
            shift.endTime = endTime;
            return true;
        },
        async deleteShift(shiftId, employeeIds) {
            const index = shifts.findIndex(function (value) {
                const normalizedEmployeeIds = employeeIds.map(function (employeeId) {
                    return String(employeeId).toLowerCase();
                });
                const normalizedShiftEmployees = value.employees.map(function (employeeId) {
                    return String(employeeId).toLowerCase();
                });

                return value._id === shiftId &&
                    normalizedShiftEmployees.some(function (employeeId) {
                        return normalizedEmployeeIds.includes(employeeId);
                    }) &&
                    normalizedShiftEmployees.every(function (employeeId) {
                        return normalizedEmployeeIds.includes(employeeId);
                    });
            });

            if (index === -1) {
                return false;
            }

            shifts.splice(index, 1);
            return true;
        },
        async getEmployeeDocuments(employeeId) {
            return documents.filter(function (document) {
                return document.employeeId.toLowerCase() === employeeId.toLowerCase();
            });
        },
        async countEmployeeDocuments(employeeId) {
            return documents.filter(function (document) {
                return document.employeeId.toLowerCase() === employeeId.toLowerCase();
            }).length;
        },
        async addEmployeeDocument(employeeId, originalName, storedName) {
            documents.push({
                _id: String(nextDocumentId++).padStart(24, "0"),
                employeeId: employeeId,
                originalName: originalName,
                storedName: storedName
            });
        },
        async findEmployeeDocument(documentId) {
            return documents.find(function (document) {
                return document._id === String(documentId).toLowerCase();
            }) || null;
        },
        async updateEmployee(employeeId, name, phone) {
            const employee = findEmployee(employeeId);
            if (!employee) {
                return false;
            }
            employee.name = name;
            employee.phone = phone;
            return true;
        },
        async addAccessLog(username, url, method) {
            accessLogs.push({ username: username, url: url, method: method });
        },
        async addAuthorizationLog(event) {
            authorizationLogs.push({ timestamp: new Date(), ...event });
        }
    };

    return {
        accessLogs: accessLogs,
        authorizationLogs: authorizationLogs,
        documents: documents,
        employees: employees,
        persistence: persistence,
        sessions: sessions,
        shifts: shifts,
        users: users
    };
}

function makeForm(values) {
    return new URLSearchParams(values);
}

test("protected routes enforce employee scope and CSRF", async function (t) {
    const store = createRouteStore();
    const emailSystem = {
        async sendTwoFactorCode() {},
        async sendSuspiciousActivityEmail() {},
        async sendAccountLockedEmail() {}
    };
    setDependencies(store.persistence, emailSystem);

    const server = await new Promise(function (resolve) {
        const value = app.listen(0, "127.0.0.1", function () {
            resolve(value);
        });
    });
    const address = "http://127.0.0.1:" + server.address().port;
    const uploadedFiles = [];
    const documentsDirectory = path.join(__dirname, "..", "employee_docs");

    async function request(url, sessionKey, options) {
        const values = { redirect: "manual", ...options };
        values.headers = { ...(options && options.headers ? options.headers : {}) };

        if (sessionKey) {
            values.headers.Cookie = "sessionKey=" + sessionKey;
        }

        return await fetch(address + url, values);
    }

    try {
        await t.test("employee sees only their own list entry", async function () {
            const response = await request("/", ALICE_SESSION);
            const body = await response.text();

            assert.equal(response.status, 200);
            assert.equal(response.headers.get("cache-control"), "no-store");
            assert.match(body, /Alice/);
            assert.doesNotMatch(body, /Bob/);
        });

        await t.test("employee can view their own profile", async function () {
            const response = await request("/employee/" + ALICE_ID, ALICE_SESSION);
            const body = await response.text();

            assert.equal(response.status, 200);
            assert.match(body, /My workspace/);
            assert.match(body, /No shifts assigned yet/);
            assert.match(body, /No documents available yet/);
            assert.doesNotMatch(body, /Add a shift/);
        });

        await t.test("employee can access their own photo", async function () {
            const response = await request("/employee/" + ALICE_ID + "/photo", ALICE_SESSION);

            assert.equal(response.status, 200);
            assert.match(response.headers.get("content-type"), /^image\/png/);
        });

        await t.test("employee cannot access another employee's photo", async function () {
            const response = await request("/employee/" + BOB_ID + "/photo", ALICE_SESSION);
            const body = await response.text();

            assert.equal(response.status, 403);
            assert.match(body, /class="card error-panel"/);
            assert.match(body, /Access denied/);
        });

        await t.test("administrator can access an employee photo", async function () {
            const response = await request("/employee/" + BOB_ID + "/photo", ADMIN_SESSION);

            assert.equal(response.status, 200);
            assert.match(response.headers.get("content-type"), /^image\/png/);
        });

        await t.test("unauthenticated protected request is denied and audited", async function () {
            const response = await request("/employee/" + ALICE_ID);

            assert.equal(response.status, 302);
            assert.equal(response.headers.get("location"), "/login?message=please%20login");
            assert.ok(store.authorizationLogs.some(function (event) {
                return event.outcome === "denied" && event.reason === "authentication_required" &&
                    event.targetId === "/employee/" + ALICE_ID;
            }));
        });

        await t.test("direct cross-employee view is denied", async function () {
            const response = await request("/employee/" + BOB_ID, ALICE_SESSION);
            const body = await response.text();

            assert.equal(response.status, 403);
            assert.match(body, /class="card error-panel"/);
            assert.match(body, /Access denied/);
        });

        await t.test("administrator can use an explicit cross-employee permission", async function () {
            const response = await request("/employee/" + BOB_ID, ADMIN_SESSION);
            const body = await response.text();

            assert.equal(response.status, 200);
            assert.match(body, /Bob/);
            assert.match(body, /Administrator/);
            assert.match(body, /Add a shift/);
        });

        await t.test("missing employee mapping denies the list", async function () {
            const response = await request("/", ORPHAN_SESSION);

            assert.equal(response.status, 403);
        });

        await t.test("cross-employee edit is denied before data changes", async function () {
            const response = await request("/employee/" + BOB_ID + "/edit", ALICE_SESSION, {
                method: "POST",
                body: makeForm({ csrfToken: ALICE_CSRF, name: "Changed", phone: "5555-0199" })
            });

            assert.equal(response.status, 403);
            assert.equal(store.employees[1].name, "Bob");
        });

        await t.test("administrator can perform an explicitly allowed edit", async function () {
            const response = await request("/employee/" + BOB_ID + "/edit", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({ csrfToken: ADMIN_CSRF, name: "Bob Admin Updated", phone: "5555-0102" })
            });

            assert.equal(response.status, 302);
            assert.equal(store.employees[1].name, "Bob Admin Updated");
        });

        await t.test("missing CSRF token denies an allowed edit", async function () {
            const response = await request("/employee/" + ALICE_ID + "/edit", ALICE_SESSION, {
                method: "POST",
                body: makeForm({ name: "Changed", phone: "5555-0199" })
            });

            assert.equal(response.status, 403);
            assert.equal(store.employees[0].name, "Alice");
        });

        await t.test("employee can edit their own approved fields", async function () {
            const response = await request("/employee/" + ALICE_ID + "/edit", ALICE_SESSION, {
                method: "POST",
                body: makeForm({ csrfToken: ALICE_CSRF, name: "Alice Updated", phone: "5555-0199" })
            });

            assert.equal(response.status, 302);
            assert.equal(store.employees[0].name, "Alice Updated");
        });

        let managedShiftId = "";

        await t.test("administrator can add a shift", async function () {
            const response = await request("/employee/" + BOB_ID + "/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ADMIN_CSRF,
                    date: "2026-08-20",
                    startTime: "09:00",
                    endTime: "17:00"
                })
            });

            assert.equal(response.status, 302);
            assert.match(response.headers.get("location"), /notice=shift-added/);
            assert.equal(store.shifts.length, 1);
            managedShiftId = store.shifts[0]._id;

            const workspace = await request(response.headers.get("location"), ADMIN_SESSION);
            const body = await workspace.text();
            assert.equal(workspace.status, 200);
            assert.match(body, /Shift added/);
            assert.match(body, new RegExp("/employee/" + BOB_ID + "/shift/" + managedShiftId + "/edit"));
            assert.match(body, new RegExp("/employee/" + BOB_ID + "/shift/" + managedShiftId + "/delete"));
        });

        await t.test("employee sees an assigned schedule through the normal workspace", async function () {
            const response = await request("/employee/" + BOB_ID, BOB_SESSION);
            const body = await response.text();

            assert.equal(response.status, 200);
            assert.match(body, /2026-08-20/);
            assert.match(body, /09:00/);
            assert.doesNotMatch(body, /Add a shift/);
        });

        await t.test("employee cannot add a shift by direct request", async function () {
            const before = store.shifts.length;
            const response = await request("/employee/" + ALICE_ID + "/shifts", ALICE_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ALICE_CSRF,
                    date: "2026-08-21",
                    startTime: "09:00",
                    endTime: "17:00"
                })
            });

            assert.equal(response.status, 403);
            assert.equal(store.shifts.length, before);
        });

        await t.test("adding a shift requires CSRF and valid date and time values", async function () {
            const before = store.shifts.length;
            const missingCsrf = await request("/employee/" + BOB_ID + "/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({ date: "2026-08-21", startTime: "09:00", endTime: "17:00" })
            });
            const invalidDate = await request("/employee/" + BOB_ID + "/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ADMIN_CSRF,
                    date: "2026-02-30",
                    startTime: "09:00",
                    endTime: "17:00"
                })
            });
            const invalidOrder = await request("/employee/" + BOB_ID + "/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ADMIN_CSRF,
                    date: "2026-08-21",
                    startTime: "17:00",
                    endTime: "09:00"
                })
            });
            const invalidTime = await request("/employee/" + BOB_ID + "/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ADMIN_CSRF,
                    date: "2026-08-21",
                    startTime: "25:00",
                    endTime: "26:00"
                })
            });

            assert.equal(missingCsrf.status, 403);
            assert.equal(invalidDate.status, 400);
            assert.match(await invalidDate.text(), /valid schedule date/);
            assert.equal(invalidOrder.status, 400);
            assert.match(await invalidOrder.text(), /End time must be after start time/);
            assert.equal(invalidTime.status, 400);
            assert.match(await invalidTime.text(), /valid start and end times/);
            assert.equal(store.shifts.length, before);
        });

        await t.test("employee cannot edit a shift by direct request", async function () {
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/edit",
                BOB_SESSION,
                {
                    method: "POST",
                    body: makeForm({
                        csrfToken: BOB_CSRF,
                        date: "2026-08-22",
                        startTime: "10:00",
                        endTime: "18:00"
                    })
                }
            );

            assert.equal(response.status, 403);
            assert.equal(store.shifts[0].date, "2026-08-20");
        });

        await t.test("editing a shift requires CSRF", async function () {
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/edit",
                ADMIN_SESSION,
                {
                    method: "POST",
                    body: makeForm({ date: "2026-08-22", startTime: "10:00", endTime: "18:00" })
                }
            );

            assert.equal(response.status, 403);
            assert.equal(store.shifts[0].date, "2026-08-20");
        });

        await t.test("administrator can open and edit a shift", async function () {
            const editPage = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/edit",
                ADMIN_SESSION
            );
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/edit",
                ADMIN_SESSION,
                {
                    method: "POST",
                    body: makeForm({
                        csrfToken: ADMIN_CSRF,
                        date: "2026-08-22",
                        startTime: "10:00",
                        endTime: "18:00"
                    })
                }
            );

            assert.equal(editPage.status, 200);
            assert.match(await editPage.text(), /Edit shift/);
            assert.equal(response.status, 302);
            assert.equal(store.shifts[0].date, "2026-08-22");
            assert.equal(store.shifts[0].startTime, "10:00");
            assert.equal(store.shifts[0].endTime, "18:00");
        });

        await t.test("malformed and out-of-scope shift paths fail safely", async function () {
            const malformedEmployee = await request("/employee/not-an-id/shifts", ADMIN_SESSION, {
                method: "POST",
                body: makeForm({
                    csrfToken: ADMIN_CSRF,
                    date: "2026-08-23",
                    startTime: "09:00",
                    endTime: "17:00"
                })
            });
            const malformedShift = await request(
                "/employee/" + BOB_ID + "/shift/not-an-id/edit",
                ADMIN_SESSION
            );
            const wrongEmployee = await request(
                "/employee/" + ALICE_ID + "/shift/" + managedShiftId + "/edit",
                ADMIN_SESSION
            );

            assert.equal(malformedEmployee.status, 404);
            assert.match(await malformedEmployee.text(), /class="card error-panel"/);
            assert.equal(malformedShift.status, 404);
            assert.equal(wrongEmployee.status, 404);
        });

        await t.test("employee cannot delete a shift by direct request", async function () {
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/delete",
                BOB_SESSION,
                { method: "POST", body: makeForm({ csrfToken: BOB_CSRF }) }
            );

            assert.equal(response.status, 403);
            assert.equal(store.shifts.length, 1);
        });

        await t.test("deleting a shift requires CSRF", async function () {
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/delete",
                ADMIN_SESSION,
                { method: "POST", body: makeForm({}) }
            );

            assert.equal(response.status, 403);
            assert.equal(store.shifts.length, 1);
        });

        await t.test("administrator can delete a shift", async function () {
            const response = await request(
                "/employee/" + BOB_ID + "/shift/" + managedShiftId + "/delete",
                ADMIN_SESSION,
                { method: "POST", body: makeForm({ csrfToken: ADMIN_CSRF }) }
            );

            assert.equal(response.status, 302);
            assert.match(response.headers.get("location"), /notice=shift-deleted/);
            assert.equal(store.shifts.length, 0);
        });

        await t.test("shared shifts are visible but cannot be changed from an employee workspace", async function () {
            const sharedShiftId = "777777777777777777777777";
            store.shifts.push({
                _id: sharedShiftId,
                date: "2026-08-24",
                startTime: "08:00",
                endTime: "16:00",
                employees: [BOB_ID, ALICE_ID]
            });

            const workspace = await request("/employee/" + BOB_ID, ADMIN_SESSION);
            const workspaceBody = await workspace.text();
            const edit = await request(
                "/employee/" + BOB_ID + "/shift/" + sharedShiftId + "/edit",
                ADMIN_SESSION,
                {
                    method: "POST",
                    body: makeForm({
                        csrfToken: ADMIN_CSRF,
                        date: "2026-08-25",
                        startTime: "09:00",
                        endTime: "17:00"
                    })
                }
            );
            const remove = await request(
                "/employee/" + BOB_ID + "/shift/" + sharedShiftId + "/delete",
                ADMIN_SESSION,
                { method: "POST", body: makeForm({ csrfToken: ADMIN_CSRF }) }
            );

            assert.equal(workspace.status, 200);
            assert.match(workspaceBody, /Shared shift[^<]*view only/);
            assert.doesNotMatch(workspaceBody, new RegExp("/shift/" + sharedShiftId + "/edit"));
            assert.doesNotMatch(workspaceBody, new RegExp("/shift/" + sharedShiftId + "/delete"));
            assert.equal(edit.status, 409);
            assert.match(await edit.text(), /assigned to more than one employee/);
            assert.equal(remove.status, 409);
            assert.equal(store.shifts.length, 1);
            assert.equal(store.shifts[0].date, "2026-08-24");
            assert.deepEqual(store.shifts[0].employees, [BOB_ID, ALICE_ID]);
            assert.equal(store.authorizationLogs.at(-1).reason, "shared_shift_not_editable");
        });

        await t.test("cross-employee upload is denied before a file is stored", async function () {
            const before = store.documents.length;
            const filesBefore = await fs.promises.readdir(documentsDirectory);
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" }), "denied.pdf");

            const response = await request("/employee/" + BOB_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 403);
            assert.equal(store.documents.length, before);
            assert.deepEqual(await fs.promises.readdir(documentsDirectory), filesBefore);
        });

        await t.test("upload without a CSRF token creates no file or metadata", async function () {
            const before = store.documents.length;
            const filesBefore = await fs.promises.readdir(documentsDirectory);
            const data = new FormData();
            data.append("document", new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" }), "no-csrf.pdf");

            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 403);
            assert.equal(store.documents.length, before);
            assert.deepEqual(await fs.promises.readdir(documentsDirectory), filesBefore);
        });

        await t.test("employee can upload and download their own PDF", async function () {
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" }), "allowed.pdf");

            const uploadResponse = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            if (store.documents[0]) {
                uploadedFiles.push(store.documents[0].storedName);
            }

            assert.equal(uploadResponse.status, 302);
            assert.equal(store.documents.length, 1);

            const downloadResponse = await request("/document/" + store.documents[0]._id, ALICE_SESSION);
            assert.equal(downloadResponse.status, 200);
            assert.match(downloadResponse.headers.get("content-disposition"), /attachment/);
        });

        await t.test("administrator can download an employee document", async function () {
            const response = await request("/document/" + store.documents[0]._id, ADMIN_SESSION);

            assert.equal(response.status, 200);
            assert.match(response.headers.get("content-disposition"), /attachment/);
        });

        await t.test("another employee cannot download the uploaded document", async function () {
            const response = await request("/document/" + store.documents[0]._id, BOB_SESSION);

            assert.equal(response.status, 403);
        });

        await t.test("fake PDF content is rejected without metadata", async function () {
            const before = store.documents.length;
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob(["not a pdf"], { type: "application/pdf" }), "fake.pdf");

            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 400);
            assert.equal(store.documents.length, before);
        });

        await t.test("wrong upload MIME type is rejected", async function () {
            const before = store.documents.length;
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob(["%PDF-1.7\n%%EOF"], { type: "text/plain" }), "wrong-mime.pdf");

            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 400);
            assert.equal(store.documents.length, before);
        });

        await t.test("malformed multipart upload is rejected", async function () {
            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                headers: { "Content-Type": "multipart/form-data" },
                body: "invalid multipart body"
            });

            assert.equal(response.status, 400);
            const body = await response.text();
            assert.match(body, /class="card error-panel"/);
            assert.match(body, /document upload was not valid/);
        });

        await t.test("oversized upload is rejected", async function () {
            const before = store.documents.length;
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob([Buffer.alloc(2 * 1024 * 1024 + 1)], {
                type: "application/pdf"
            }), "too-large.pdf");

            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 413);
            assert.equal(store.documents.length, before);
        });

        await t.test("document quota rejection leaves no uploaded file", async function () {
            while (store.documents.length < 5) {
                store.documents.push({
                    _id: String(store.documents.length + 100).padStart(24, "0"),
                    employeeId: ALICE_ID,
                    originalName: "existing.pdf",
                    storedName: "existing.pdf"
                });
            }

            const before = store.documents.length;
            const filesBefore = await fs.promises.readdir(documentsDirectory);
            const data = new FormData();
            data.append("csrfToken", ALICE_CSRF);
            data.append("document", new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" }), "sixth.pdf");

            const response = await request("/employee/" + ALICE_ID + "/upload", ALICE_SESSION, {
                method: "POST",
                body: data
            });

            assert.equal(response.status, 400);
            assert.match(await response.text(), /maximum of five documents/);
            assert.equal(store.documents.length, before);
            assert.deepEqual(await fs.promises.readdir(documentsDirectory), filesBefore);
        });

        await t.test("missing document file returns 404", async function () {
            store.documents.push({
                _id: "999999999999999999999999",
                employeeId: ALICE_ID,
                originalName: "missing.pdf",
                storedName: "missing-file.pdf"
            });

            const response = await request("/document/999999999999999999999999", ALICE_SESSION);

            assert.equal(response.status, 404);
        });

        await t.test("malformed employee identifier returns 404", async function () {
            const response = await request("/employee/not-an-object-id", ALICE_SESSION);

            assert.equal(response.status, 404);
        });

        await t.test("malformed document identifier returns 404", async function () {
            const response = await request("/document/not-an-object-id", ALICE_SESSION);

            assert.equal(response.status, 404);
        });

        await t.test("role changes affect an existing session", async function () {
            try {
                store.users[0].role = "unknown";

                const response = await request("/employee/" + ALICE_ID, ALICE_SESSION);

                assert.equal(response.status, 403);
            } finally {
                store.users[0].role = "employee";
            }
        });

        await t.test("logout requires the session CSRF token", async function () {
            const denied = await request("/logout", BOB_SESSION, {
                method: "POST",
                body: makeForm({})
            });

            assert.equal(denied.status, 403);
            assert.equal(store.sessions.has(BOB_SESSION), true);

            const allowed = await request("/logout", BOB_SESSION, {
                method: "POST",
                body: makeForm({ csrfToken: BOB_CSRF })
            });

            assert.equal(allowed.status, 302);
            assert.equal(store.sessions.has(BOB_SESSION), false);
        });

        await t.test("crafted session cookie cannot match another session", async function () {
            const response = await fetch(address + "/", {
                redirect: "manual",
                headers: { Cookie: "sessionKey=j:%7B%22%24ne%22%3Anull%7D" }
            });

            assert.equal(response.status, 302);
            assert.equal(response.headers.get("location"), "/login?message=please%20login");
            assert.equal(store.sessions.has(ALICE_SESSION), true);
        });

        await t.test("security logs do not store query string secrets", async function () {
            const marker = "NEVER_LOG_THIS_TOKEN";
            const response = await request(
                "/employee/" + BOB_ID + "?csrfToken=" + marker,
                ALICE_SESSION
            );

            assert.equal(response.status, 403);
            assert.equal(JSON.stringify(store.authorizationLogs).includes(marker), false);
            assert.equal(JSON.stringify(store.accessLogs).includes(marker), false);
        });

        await t.test("authorization decisions include allowed and denied evidence", function () {
            const deniedEvent = store.authorizationLogs.find(function (event) {
                return event.username === "alice" && event.outcome === "denied" &&
                    event.reason === "outside_employee_scope" && event.targetId === BOB_ID &&
                    event.url === "/employee/" + BOB_ID;
            });
            assert.ok(deniedEvent);
            assert.ok(deniedEvent.timestamp instanceof Date);
            assert.match(deniedEvent.eventId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
            assert.match(deniedEvent.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
            assert.equal(deniedEvent.eventType, "authorization_decision");
            assert.equal(deniedEvent.role, "employee");
            assert.equal(deniedEvent.targetType, "employee");
            assert.equal(deniedEvent.action, "view");
            assert.equal(deniedEvent.url, "/employee/" + BOB_ID);
            assert.equal(deniedEvent.method, "GET");
            assert.ok(store.authorizationLogs.some(function (event) {
                return event.username === "admin" && event.outcome === "allowed" &&
                    event.reason === "admin_permission" && event.targetId === BOB_ID;
            }));
            assert.ok(store.authorizationLogs.some(function (event) {
                return event.username === "admin" && event.outcome === "allowed" &&
                    event.targetType === "employee_schedule" && event.action === "add";
            }));
            assert.ok(store.authorizationLogs.some(function (event) {
                return event.username === "alice" && event.outcome === "denied" &&
                    event.reason === "administrator_required" && event.action === "add";
            }));
            assert.ok(store.authorizationLogs.every(function (event) {
                return !event.sessionKey && !event.csrfToken;
            }));
        });
    } finally {
        await new Promise(function (resolve) {
            server.close(resolve);
        });

        for (const fileName of uploadedFiles) {
            const filePath = path.join(documentsDirectory, fileName);
            await fs.promises.unlink(filePath).catch(function (err) {
                if (err.code !== "ENOENT") {
                    throw err;
                }
            });
        }
    }
});
