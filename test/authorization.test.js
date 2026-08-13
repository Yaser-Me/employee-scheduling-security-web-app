"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const authorization = require("../authorization");

const ALICE_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const BOB_ID = "bbbbbbbbbbbbbbbbbbbbbbbb";

test("employee access is limited to the mapped employee", function () {
    const identity = authorization.makeIdentity({
        username: "alice",
        role: "employee",
        employeeId: ALICE_ID.toUpperCase()
    });

    assert.deepEqual(
        authorization.getEmployeeDecision(identity, ALICE_ID, "view"),
        { allowed: true, reason: "self_access" }
    );
    assert.deepEqual(
        authorization.getEmployeeDecision(identity, BOB_ID, "view"),
        { allowed: false, reason: "outside_employee_scope" }
    );
});

test("administrator permissions are explicit and unknown actions deny", function () {
    const identity = authorization.makeIdentity({ username: "admin", role: "admin" });

    assert.deepEqual(
        authorization.getEmployeeDecision(identity, BOB_ID, "edit"),
        { allowed: true, reason: "admin_permission" }
    );
    assert.deepEqual(
        authorization.getEmployeeDecision(identity, BOB_ID, "delete"),
        { allowed: false, reason: "action_not_allowed" }
    );
});

test("missing mappings and unknown roles deny by default", function () {
    const missingMapping = authorization.makeIdentity({ username: "orphan", role: "employee" });
    const unknownRole = authorization.makeIdentity({ username: "manager", role: "manager", employeeId: ALICE_ID });

    assert.equal(authorization.getEmployeeDecision(missingMapping, ALICE_ID, "view").allowed, false);
    assert.equal(authorization.getListDecision(missingMapping).allowed, false);
    assert.equal(authorization.getEmployeeDecision(unknownRole, ALICE_ID, "view").allowed, false);
    assert.equal(authorization.getListDecision(unknownRole).allowed, false);
});

test("near-match role values do not gain administrator permissions", function () {
    const capitalized = authorization.makeIdentity({ username: "admin", role: "Admin" });
    const padded = authorization.makeIdentity({ username: "admin", role: " admin " });

    assert.equal(authorization.getEmployeeDecision(capitalized, BOB_ID, "edit").allowed, false);
    assert.equal(authorization.getEmployeeDecision(padded, BOB_ID, "edit").allowed, false);
});

test("schedule mutations are explicit administrator-only permissions", function () {
    const employee = authorization.makeIdentity({
        username: "alice",
        role: "employee",
        employeeId: ALICE_ID
    });
    const administrator = authorization.makeIdentity({ username: "admin", role: "admin" });

    assert.deepEqual(
        authorization.getScheduleDecision(administrator, BOB_ID, "add"),
        { allowed: true, reason: "admin_permission" }
    );
    assert.equal(authorization.getScheduleDecision(administrator, BOB_ID, "edit").allowed, true);
    assert.equal(authorization.getScheduleDecision(administrator, BOB_ID, "delete").allowed, true);
    assert.deepEqual(
        authorization.getScheduleDecision(administrator, BOB_ID, "edit", true),
        { allowed: false, reason: "shared_shift_not_editable" }
    );
    assert.deepEqual(
        authorization.getScheduleDecision(employee, ALICE_ID, "edit"),
        { allowed: false, reason: "administrator_required" }
    );
    assert.deepEqual(
        authorization.getScheduleDecision(administrator, BOB_ID, "publish"),
        { allowed: false, reason: "action_not_allowed" }
    );
});
