"use strict";

const fs = require("fs");
const path = require("path");
const { MongoClient, ObjectId } = require("mongodb");
const passwords = require("../passwords");

const uri = process.env.MONGO_URI;
const databaseName = typeof process.env.MONGO_DB_NAME === "string" ?
  process.env.MONGO_DB_NAME.trim() : "";

async function clearUploadedFiles() {
  const directory = path.join(__dirname, "..", "employee_docs");
  await fs.promises.mkdir(directory, { recursive: true });
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isFile() && entry.name !== ".gitkeep") {
      await fs.promises.unlink(path.join(directory, entry.name));
    }
  }
}

async function seed() {
  if (typeof uri !== "string" || uri.trim().length === 0) {
    throw new Error("MONGO_URI environment variable is required");
  }

  if (!/_demo$/i.test(databaseName)) {
    throw new Error("MONGO_DB_NAME must end with _demo before demo data can be replaced");
  }

  const client = new MongoClient(uri.trim());

  try {
    await client.connect();
    const db = client.db(databaseName);
    const aliceId = new ObjectId("aaaaaaaaaaaaaaaaaaaaaaaa");
    const bobId = new ObjectId("bbbbbbbbbbbbbbbbbbbbbbbb");
    const passwordHashes = await Promise.all([
      passwords.hashPassword("AliceDemo!2026"),
      passwords.hashPassword("BobDemo!2026"),
      passwords.hashPassword("AdminDemo!2026")
    ]);

    await Promise.all([
      db.collection("users").deleteMany({}),
      db.collection("employees").deleteMany({}),
      db.collection("shifts").deleteMany({}),
      db.collection("sessions").deleteMany({}),
      db.collection("security_log").deleteMany({}),
      db.collection("employee_docs").deleteMany({})
    ]);

    await db.collection("employees").insertMany([
      { _id: aliceId, name: "Alice Employee", phone: "5555-0101", photo: "employee.png" },
      { _id: bobId, name: "Bob Employee", phone: "5555-0102", photo: "employee2.png" }
    ]);

    await db.collection("users").insertMany([
      {
        username: "alice",
        password: passwordHashes[0],
        email: "alice@example.test",
        role: "employee",
        employeeId: String(aliceId),
        failedLogins: 0,
        locked: false
      },
      {
        username: "bob",
        password: passwordHashes[1],
        email: "bob@example.test",
        role: "employee",
        employeeId: String(bobId),
        failedLogins: 0,
        locked: false
      },
      {
        username: "admin",
        password: passwordHashes[2],
        email: "admin@example.test",
        role: "admin",
        employeeId: "",
        failedLogins: 0,
        locked: false
      }
    ]);

    await db.collection("shifts").insertMany([
      { date: "2026-07-22", startTime: "09:00", endTime: "17:00", employees: [aliceId] },
      { date: "2026-07-23", startTime: "13:00", endTime: "21:00", employees: [bobId] }
    ]);

    await Promise.all([
      db.collection("users").createIndex({ username: 1 }, { unique: true }),
      db.collection("sessions").createIndex({ expiry: 1 }, { expireAfterSeconds: 0 }),
      db.collection("sessions").createIndex({ sessionKey: 1 }, { unique: true }),
      db.collection("employee_docs").createIndex({ employeeId: 1 })
    ]);

    await clearUploadedFiles();

    console.log("Demo database seeded:", databaseName);
    console.log("Employee: alice / AliceDemo!2026");
    console.log("Employee: bob / BobDemo!2026");
    console.log("Administrator: admin / AdminDemo!2026");
  } finally {
    await client.close();
  }
}

seed().catch(function (err) {
  console.log(err.message);
  process.exitCode = 1;
});
