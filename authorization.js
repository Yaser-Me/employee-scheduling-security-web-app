"use strict";

const EMPLOYEE_ACTIONS = ["view", "edit", "upload", "download"];
const ADMIN_ACTIONS = ["view", "edit", "upload", "download"];
const SCHEDULE_ACTIONS = ["add", "edit", "delete"];

function normalizeEmployeeId(value) {
    if (value === undefined || value === null) {
        return "";
    }

    const employeeId = String(value).trim();

    if (/^[0-9a-f]{24}$/i.test(employeeId)) {
        return employeeId.toLowerCase();
    }

    return employeeId;
}

function makeIdentity(user) {
    let role = "";

    if (user && (user.role === "employee" || user.role === "admin")) {
        role = user.role;
    }

    return {
        username: user && typeof user.username === "string" ? user.username : "",
        role: role,
        employeeId: normalizeEmployeeId(user ? user.employeeId : "")
    };
}

function getEmployeeDecision(identity, targetEmployeeId, action) {
    if (!identity || !identity.role) {
        return { allowed: false, reason: "role_not_allowed" };
    }

    const targetId = normalizeEmployeeId(targetEmployeeId);

    if (!targetId || !EMPLOYEE_ACTIONS.includes(action)) {
        return { allowed: false, reason: "action_not_allowed" };
    }

    if (identity.role === "admin") {
        return {
            allowed: ADMIN_ACTIONS.includes(action),
            reason: ADMIN_ACTIONS.includes(action) ? "admin_permission" : "action_not_allowed"
        };
    }

    if (identity.role !== "employee") {
        return { allowed: false, reason: "role_not_allowed" };
    }

    if (!identity.employeeId) {
        return { allowed: false, reason: "missing_employee_mapping" };
    }

    if (normalizeEmployeeId(identity.employeeId) !== targetId) {
        return { allowed: false, reason: "outside_employee_scope" };
    }

    return { allowed: true, reason: "self_access" };
}

function getListDecision(identity) {
    if (!identity || (identity.role !== "employee" && identity.role !== "admin")) {
        return { allowed: false, reason: "role_not_allowed" };
    }

    if (identity.role === "employee" && !identity.employeeId) {
        return { allowed: false, reason: "missing_employee_mapping" };
    }

    return {
        allowed: true,
        reason: identity.role === "admin" ? "admin_permission" : "self_access"
    };
}

function getScheduleDecision(identity, targetEmployeeId, action, sharedShift) {
    if (!identity || !identity.role) {
        return { allowed: false, reason: "role_not_allowed" };
    }

    const targetId = normalizeEmployeeId(targetEmployeeId);

    if (!targetId || !SCHEDULE_ACTIONS.includes(action)) {
        return { allowed: false, reason: "action_not_allowed" };
    }

    if (identity.role === "employee") {
        return { allowed: false, reason: "administrator_required" };
    }

    if (identity.role !== "admin") {
        return { allowed: false, reason: "role_not_allowed" };
    }

    if (sharedShift) {
        return { allowed: false, reason: "shared_shift_not_editable" };
    }

    return { allowed: true, reason: "admin_permission" };
}

module.exports = {
    getEmployeeDecision: getEmployeeDecision,
    getListDecision: getListDecision,
    getScheduleDecision: getScheduleDecision,
    makeIdentity: makeIdentity,
    normalizeEmployeeId: normalizeEmployeeId
};
