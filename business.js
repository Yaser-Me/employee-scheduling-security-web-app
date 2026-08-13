"use strict";
const crypto = require("crypto");
const authorization = require("./authorization");
const passwords = require("./passwords");

const MAX_TWO_FACTOR_ATTEMPTS = 5;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value) {
    return typeof value === "string" && UUID_PATTERN.test(value);
}

function isFutureDate(value) {
    return value instanceof Date && !Number.isNaN(value.getTime()) && value.getTime() > Date.now();
}

function sameText(left, right) {
    if (typeof left !== "string" || typeof right !== "string") {
        return false;
    }

    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);

    if (leftBuffer.length !== rightBuffer.length) {
        return false;
    }

    return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function getEmployeeScheduleIds(employee) {
    const values = [authorization.normalizeEmployeeId(employee ? employee._id : "")];

    if (employee && employee.employeeId) {
        values.push(authorization.normalizeEmployeeId(employee.employeeId));
    }

    return values.filter(function (value, index) {
        return value && values.indexOf(value) === index;
    });
}

function getShiftScope(shift, employee) {
    const employeeIds = getEmployeeScheduleIds(employee);
    const shiftEmployeeIds = Array.isArray(shift && shift.employees) ?
        shift.employees.map(authorization.normalizeEmployeeId).filter(Boolean) : [];
    const belongsToEmployee = shiftEmployeeIds.some(function (value) {
        return employeeIds.includes(value);
    });
    const shared = belongsToEmployee && shiftEmployeeIds.some(function (value) {
        return !employeeIds.includes(value);
    });

    return {
        belongsToEmployee: belongsToEmployee,
        employeeIds: employeeIds,
        shared: shared
    };
}





/**
 * business layer
 *
 * @param {Object} persistence
 * @returns {Object}
 */
function createBusiness(persistence, emailSystem) {

    const documentUploadLocks = new Map();

    async function passwordMatches(user, password) {
        const result = await passwords.verifyPassword(user.password, password);

        if (result.ok && result.needsUpgrade) {
            const newHash = await passwords.hashPassword(password);
            await persistence.updatePassword(user.username, user.password, newHash);
        }

        return result.ok;
    }

    /**
     * checks login
     * @param {string} username
     * @param {string} password
     * @returns {Promise<boolean>}
     */
    async function checkLogin(username, password) {
        const user = await persistence.findUser(username);

        if (!user || user.locked) {
            return false;
        }

        if (!await passwordMatches(user, password)) {
            return false;
        }

        return true;
    }



    /**
     * makes a session for login
     * @param {string} username
     * @returns {Promise<Object>}
     */
    async function createLoginSession(username) {
        const now = new Date();
        const expiry = new Date(now.getTime() + 300000); // 5 minutes
        const sessionKey = crypto.randomUUID();
        const csrfToken = crypto.randomUUID();

        await persistence.saveSession(sessionKey, username, expiry, csrfToken);

        return { sessionKey: sessionKey, csrfToken: csrfToken };
    }


    /**
     * checks if session is ok
     * @param {string} sessionKey
     * @returns {Promise<boolean>}
     */
    async function getSessionIdentity(sessionKey) {
        if (!isUuid(sessionKey)) {
            return null;
        }

        const session = await persistence.findSession(sessionKey);

        if (!session) {
            return null;
        }

        if (!isFutureDate(session.expiry)) {
            await persistence.deleteSession(sessionKey);
            return null;
        }

        const user = await persistence.findUser(session.username);

        if (!user || user.locked) {
            await persistence.deleteSession(sessionKey);
            return null;
        }

        let csrfToken = session.csrfToken;

        if (!isUuid(csrfToken)) {
            csrfToken = crypto.randomUUID();
            await persistence.updateSessionCsrfToken(sessionKey, csrfToken);
        }

        const identity = authorization.makeIdentity(user);
        identity.csrfToken = csrfToken;

        return identity;
    }

    async function isValidSession(sessionKey) {
        return await getSessionIdentity(sessionKey) !== null;
    }


    /**
     * removes one session
     * @param {string} sessionKey
     * @returns {Promise<void>}
     */
    async function logout(sessionKey) {
        if (!isUuid(sessionKey)) {
            return;
        }

        await persistence.deleteSession(sessionKey);
    }



    /**
     * sets session expiry to 5 minutes from now
     * @param {string} sessionKey
     * @returns {Promise<void>}
     */
    async function refreshSession(sessionKey) {
        if (!isUuid(sessionKey)) {
            return;
        }

        const now = new Date();
        const expiry = new Date(now.getTime() + 300000); // 5 minutes

        await persistence.updateSessionExpiry(sessionKey, expiry);
    }




    /**
     * writes one access log
     * @param {string} sessionKey
     * @param {string} url
     * @param {string} method
     * @returns {Promise<void>}
     */
    async function logAccess(sessionKey, url, method) {
        let username = "";

        if (isUuid(sessionKey)) {
            const session = await persistence.findSession(sessionKey);

            if (session) {
                username = session.username;
            }
        }

        await persistence.addAccessLog(username, url, method);
    }

    function isValidCsrfToken(identity, csrfToken) {
        if (!identity || !isUuid(identity.csrfToken) || !isUuid(csrfToken)) {
            return false;
        }

        return sameText(identity.csrfToken, csrfToken);
    }

    async function authorizeEmployee(identity, employeeId, action) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return {
                ok: false,
                status: 404,
                message: "Employee not found",
                outcome: "denied",
                reason: "resource_not_found",
                targetType: "employee",
                targetId: employeeId,
                action: action
            };
        }

        const targetId = String(emp._id);
        const decision = authorization.getEmployeeDecision(identity, targetId, action);

        return {
            ok: decision.allowed,
            status: decision.allowed ? 200 : 403,
            message: decision.allowed ? "" : "Access denied",
            outcome: decision.allowed ? "allowed" : "denied",
            reason: decision.reason,
            targetType: "employee",
            targetId: targetId,
            action: action,
            employee: decision.allowed ? emp : null
        };
    }

    async function authorizeDocument(identity, documentId, action) {
        const doc = await persistence.findEmployeeDocument(documentId);

        if (!doc) {
            return {
                ok: false,
                status: 404,
                message: "Document not found",
                outcome: "denied",
                reason: "resource_not_found",
                targetType: "document",
                targetId: documentId,
                action: action
            };
        }

        const emp = await persistence.findEmployee(String(doc.employeeId || ""));

        if (!emp) {
            return {
                ok: false,
                status: 404,
                message: "Document not found",
                outcome: "denied",
                reason: "employee_mapping_not_found",
                targetType: "document",
                targetId: String(doc._id),
                action: action
            };
        }

        const decision = authorization.getEmployeeDecision(identity, String(emp._id), action);

        return {
            ok: decision.allowed,
            status: decision.allowed ? 200 : 403,
            message: decision.allowed ? "" : "Access denied",
            outcome: decision.allowed ? "allowed" : "denied",
            reason: decision.reason,
            targetType: "document",
            targetId: String(doc._id),
            targetEmployeeId: String(emp._id),
            action: action,
            document: decision.allowed ? doc : null,
            employee: decision.allowed ? emp : null
        };
    }

    async function authorizeSchedule(identity, employeeId, shiftId, action) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return {
                ok: false,
                status: 404,
                message: "Employee not found",
                outcome: "denied",
                reason: "resource_not_found",
                targetType: "employee_schedule",
                targetId: employeeId,
                action: action
            };
        }

        const targetEmployeeId = String(emp._id);
        const decision = authorization.getScheduleDecision(identity, targetEmployeeId, action);

        if (!decision.allowed) {
            return {
                ok: false,
                status: 403,
                message: "Access denied",
                outcome: "denied",
                reason: decision.reason,
                targetType: "employee_schedule",
                targetId: targetEmployeeId,
                targetEmployeeId: targetEmployeeId,
                action: action
            };
        }

        let shift = null;

        if (shiftId) {
            shift = await persistence.findShift(shiftId);

            const scope = getShiftScope(shift, emp);

            if (!scope.belongsToEmployee) {
                return {
                    ok: false,
                    status: 404,
                    message: "Shift not found",
                    outcome: "denied",
                    reason: "resource_not_found",
                    targetType: "shift",
                    targetId: shiftId,
                    targetEmployeeId: targetEmployeeId,
                    action: action
                };
            }

            const scopeDecision = authorization.getScheduleDecision(
                identity,
                targetEmployeeId,
                action,
                scope.shared
            );

            if (!scopeDecision.allowed) {
                return {
                    ok: false,
                    status: 409,
                    message: "Shared shifts cannot be changed from an individual employee workspace",
                    outcome: "denied",
                    reason: scopeDecision.reason,
                    targetType: "shift",
                    targetId: String(shift._id),
                    targetEmployeeId: targetEmployeeId,
                    action: action
                };
            }
        }

        return {
            ok: true,
            status: 200,
            message: "",
            outcome: "allowed",
            reason: decision.reason,
            targetType: shift ? "shift" : "employee_schedule",
            targetId: shift ? String(shift._id) : targetEmployeeId,
            targetEmployeeId: targetEmployeeId,
            action: action,
            employee: emp,
            shift: shift
        };
    }

    async function getAuthorizedEmployees(identity) {
        const decision = authorization.getListDecision(identity);

        if (!decision.allowed) {
            return {
                ok: false,
                status: 403,
                message: "Access denied",
                outcome: "denied",
                reason: decision.reason,
                targetType: "employee_list",
                targetId: "",
                action: "list",
                employees: []
            };
        }

        let employees = [];

        if (identity.role === "admin") {
            employees = await persistence.getEmployees();
        } else {
            const emp = await persistence.findEmployee(identity.employeeId);

            if (!emp) {
                return {
                    ok: false,
                    status: 403,
                    message: "Access denied",
                    outcome: "denied",
                    reason: "employee_mapping_not_found",
                    targetType: "employee_list",
                    targetId: identity.employeeId,
                    action: "list",
                    employees: []
                };
            }

            employees.push(emp);
        }

        return {
            ok: true,
            status: 200,
            message: "",
            outcome: "allowed",
            reason: decision.reason,
            targetType: "employee_list",
            targetId: identity.employeeId || "all",
            action: "list",
            employees: employees
        };
    }

    async function logAuthorizationDecision(identity, decision, url, method, requestId) {
        await persistence.addAuthorizationLog({
            eventId: crypto.randomUUID(),
            requestId: isUuid(requestId) ? requestId : "",
            eventType: "authorization_decision",
            outcome: decision.outcome,
            reason: decision.reason,
            username: identity && identity.username ? identity.username : "",
            role: identity && identity.role ? identity.role : "",
            targetType: decision.targetType,
            targetId: decision.targetId,
            targetEmployeeId: decision.targetEmployeeId || "",
            action: decision.action,
            url: url,
            method: method
        });
    }





    /**
     * return all employees
     * @returns {Promise<Array>}
     */
    async function getAllEmployees() {
        return await persistence.getEmployees();
    }

    /**
     * get one employee by id
     * @param {string} employeeId
     * @returns {Promise<Object|null>}
     */
    async function getEmployee(employeeId) {
        return await persistence.findEmployee(employeeId);
    }



    /**
     * updates employee details
     * @param {string} employeeId
     * @param {string} name
     * @param {string} phone
     * @returns {Promise<boolean>}
     */
    async function updateEmployeeDetails(employeeId, name, phone) {
        return await persistence.updateEmployee(employeeId, name, phone);
    }



    /**
     *  add employee and saves to database
     * @param {string} name
     * @param {string} phone
     * @returns {Promise<string>}
     */
    async function addNewEmployee(name, phone) {
        const employee = {
            name: name,
            phone: phone
        };

        const ok = await persistence.addEmployee(employee);
        if (ok) {
            return "Employee added";
        }
        return "Could not save employee";
    }

    /**
  * get schedule rows for an employee
  * @param {string} employeeId
  * @returns {Promise<Object>}
  */
    async function getEmployeeSchedule(employeeId) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return { ok: false, message: "Employee doesn't exist", rows: [] };
        }

        const shifts = await persistence.getShifts();
        const rows = [];
        const employeeIds = getEmployeeScheduleIds(emp);

        let i = 0;
        while (i < shifts.length) {
            const shift = shifts[i];

            if (shift && shift.employees) {
                let j = 0;

                while (j < shift.employees.length) {
                    if (employeeIds.includes(authorization.normalizeEmployeeId(shift.employees[j]))) {
                        rows.push({
                            shiftId: shift._id ? String(shift._id) : "",
                            date: shift.date,
                            startTime: shift.startTime,
                            endTime: shift.endTime,
                            isShared: getShiftScope(shift, emp).shared
                        });
                        break;
                    }

                    j++;
                }
            }

            i++;
        }

        sortScheduleRows(rows);

        return { ok: true, message: "", rows: rows };
    }

    async function addEmployeeShift(employeeId, date, startTime, endTime) {
        return await persistence.addShift(employeeId, date, startTime, endTime);
    }

    async function updateEmployeeShift(shiftId, employeeId, date, startTime, endTime) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return false;
        }

        return await persistence.updateShift(
            shiftId,
            getEmployeeScheduleIds(emp),
            date,
            startTime,
            endTime
        );
    }

    async function deleteEmployeeShift(shiftId, employeeId) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return false;
        }

        return await persistence.deleteShift(shiftId, getEmployeeScheduleIds(emp));
    }






    /**
     * gets documents for one employee
     * @param {string} employeeId
     * @returns {Promise<Array>}
     */
    async function getEmployeeDocuments(employeeId) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return [];
        }

        return await persistence.getEmployeeDocuments(String(emp._id));
    }

    /**
     * saves one uploaded document
     * @param {string} employeeId
     * @param {string} originalName
     * @param {string} storedName
     * @returns {Promise<Object>}
     */
    async function uploadEmployeeDocument(employeeId, originalName, storedName) {
        const emp = await persistence.findEmployee(employeeId);

        if (!emp) {
            return { ok: false, message: "Employee not found" };
        }

        const canonicalId = String(emp._id);

        return await withDocumentUploadLock(canonicalId, async function () {
            const count = await persistence.countEmployeeDocuments(canonicalId);

            if (count >= 5) {
                return { ok: false, message: "Max 5 documents allowed" };
            }

            await persistence.addEmployeeDocument(canonicalId, originalName, storedName);

            return { ok: true, message: "" };
        });
    }

    async function withDocumentUploadLock(employeeId, action) {
        const previous = documentUploadLocks.get(employeeId) || Promise.resolve();
        let release;
        const current = new Promise(function (resolve) {
            release = resolve;
        });

        documentUploadLocks.set(employeeId, current);
        await previous;

        try {
            return await action();
        } finally {
            release();

            if (documentUploadLocks.get(employeeId) === current) {
                documentUploadLocks.delete(employeeId);
            }
        }
    }



    /**
 * gets one document by id
 * @param {string} docId
 * @returns {Promise<Object|null>}
 */
    async function getEmployeeDocument(docId) {
        return await persistence.findEmployeeDocument(docId);
    }



    /**
     * sort schedule rows by date then startTime
     * @param {Array} rows
     * @returns {void}
     */
    function sortScheduleRows(rows) {
        let x = 0;
        while (x < rows.length - 1) {
            let minIndex = x;

            let j = x + 1;
            while (j < rows.length) {
                const a = getScheduleDateText(rows[j].date) + " " + rows[j].startTime;
                const b = getScheduleDateText(rows[minIndex].date) + " " + rows[minIndex].startTime;

                if (a < b) {
                    minIndex = j;
                }
                j++;
            }

            if (minIndex !== x) {
                const temp = rows[x];
                rows[x] = rows[minIndex];
                rows[minIndex] = temp;
            }

            x++;
        }
    }

    function getScheduleDateText(value) {
        if (value instanceof Date && !Number.isNaN(value.getTime())) {
            return value.toISOString().slice(0, 10);
        }

        return String(value || "");
    }




    async function startLogin(username, password) {
        const user = await persistence.findUser(username);

        if (!user) {
            return { ok: false, message: "invalid login" };
        }

        if (user.locked) {
            return { ok: false, message: "account is locked" };
        }

        if (!await passwordMatches(user, password)) {
            const failedLogins = await persistence.incrementFailedLogins(username);

            if (failedLogins === 3) {
                await emailSystem.sendSuspiciousActivityEmail(user.email);
            }

            if (failedLogins >= 10) {
                await persistence.lockUser(username);
                await persistence.clearTwoFactorCode(username);
                await persistence.deleteUserSessions(username);

                if (failedLogins === 10) {
                    await emailSystem.sendAccountLockedEmail(user.email);
                }

                return { ok: false, message: "account is locked" };
            }

            return { ok: false, message: "invalid login" };
        }

        await persistence.resetFailedLogins(username);

        const code = makeSixDigitCode();
        const expiry = new Date(Date.now() + 180000);
        const challengeKey = crypto.randomUUID();

        await persistence.saveTwoFactorCode(username, code, expiry, challengeKey);
        await emailSystem.sendTwoFactorCode(user.email, code);

        return { ok: true, message: "", challengeKey: challengeKey };
    }

    async function verifyTwoFactor(challengeKey, code) {
        if (!isUuid(challengeKey)) {
            return { ok: false, message: "no active code" };
        }

        const user = await persistence.findUserByTwoFactorChallenge(challengeKey);

        if (!user) {
            return { ok: false, message: "no active code" };
        }

        if (user.locked) {
            await persistence.clearTwoFactorCode(user.username);
            return { ok: false, message: "account is locked" };
        }

        if (!user.twoFactorCode || !user.twoFactorExpiry) {
            await persistence.clearTwoFactorChallenge(challengeKey);
            return { ok: false, message: "no active code" };
        }

        if (!isFutureDate(user.twoFactorExpiry)) {
            await persistence.clearTwoFactorChallenge(challengeKey);
            return { ok: false, message: "code expired" };
        }

        if (!sameText(user.twoFactorCode, code)) {
            const attempts = await persistence.incrementTwoFactorAttempts(challengeKey);

            if (attempts === 0) {
                return { ok: false, message: "no active code" };
            }

            if (attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
                await persistence.clearTwoFactorChallenge(challengeKey);
                return { ok: false, message: "too many invalid attempts" };
            }

            return { ok: false, message: "invalid code" };
        }

        const consumedUser = await persistence.consumeTwoFactorCode(challengeKey, code, new Date());

        if (!consumedUser) {
            return { ok: false, message: "invalid code" };
        }

        const session = await createLoginSession(consumedUser.username);

        return {
            ok: true,
            sessionKey: session.sessionKey
        };
    }

    function makeSixDigitCode() {
        let code = "";
        let i = 0;

        while (i < 6) {
            const n = crypto.randomInt(0, 10);
            code += String(n);
            i++;
        }

        return code;
    }









    return {
        getAllEmployees: getAllEmployees,
        getEmployee: getEmployee,
        addNewEmployee: addNewEmployee,
        getEmployeeSchedule: getEmployeeSchedule,
        updateEmployeeDetails: updateEmployeeDetails,
        checkLogin: checkLogin,
        createLoginSession: createLoginSession,
        getSessionIdentity: getSessionIdentity,
        isValidSession: isValidSession,
        logout: logout,
        refreshSession: refreshSession,
        logAccess: logAccess,
        isValidCsrfToken: isValidCsrfToken,
        authorizeEmployee: authorizeEmployee,
        authorizeDocument: authorizeDocument,
        authorizeSchedule: authorizeSchedule,
        getAuthorizedEmployees: getAuthorizedEmployees,
        logAuthorizationDecision: logAuthorizationDecision,
        startLogin: startLogin,
        verifyTwoFactor: verifyTwoFactor,
        getEmployeeDocuments: getEmployeeDocuments,
        uploadEmployeeDocument: uploadEmployeeDocument,
        getEmployeeDocument: getEmployeeDocument,
        addEmployeeShift: addEmployeeShift,
        updateEmployeeShift: updateEmployeeShift,
        deleteEmployeeShift: deleteEmployeeShift,
    };
}

module.exports = { createBusiness };
