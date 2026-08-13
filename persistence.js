const { MongoClient, ObjectId } = require("mongodb");

let client;
let db;

function makeObjectId(value) {
  if (typeof value !== "string" || !ObjectId.isValid(value)) {
    return null;
  }

  return new ObjectId(value);
}

function isValidDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function makeEmployeeDocumentFilter(employeeId) {
  if (/^[0-9a-f]{24}$/i.test(employeeId)) {
    return { employeeId: { $regex: "^" + employeeId + "$", $options: "i" } };
  }

  return { employeeId: employeeId };
}

function makeShiftEmployeeFilter(shiftId, employeeIds) {
  const shiftObjectId = makeObjectId(shiftId);

  if (!shiftObjectId || !Array.isArray(employeeIds) || employeeIds.length === 0) {
    return null;
  }

  const allowedValues = [];

  employeeIds.forEach(function (value) {
    if (typeof value !== "string" || value.length === 0) {
      return;
    }

    const objectId = makeObjectId(value);
    if (objectId) {
      allowedValues.push(objectId, value.toLowerCase(), value.toUpperCase());
    } else {
      allowedValues.push(value);
    }
  });

  if (allowedValues.length === 0) {
    return null;
  }

  return {
    _id: shiftObjectId,
    employees: {
      $in: allowedValues,
      $not: { $elemMatch: { $nin: allowedValues } }
    }
  };
}

/**
 * connects to mongodb
 * @returns {Promise<void>}
 */
async function connect() {
  const uri = process.env.MONGO_URI;
  const dbName = process.env.MONGO_DB_NAME;

  if (typeof uri !== "string" || uri.trim().length === 0) {
    throw new Error("MONGO_URI environment variable is required");
  }

  if (typeof dbName !== "string" || dbName.trim().length === 0) {
    throw new Error("MONGO_DB_NAME environment variable is required");
  }

  client = new MongoClient(uri.trim());

  try {
    await client.connect();
    db = client.db(dbName.trim());

    await Promise.all([
      db.collection("users").createIndex({ username: 1 }, { unique: true }),
      db.collection("sessions").createIndex({ expiry: 1 }, { expireAfterSeconds: 0 }),
      db.collection("sessions").createIndex({ sessionKey: 1 }, { unique: true }),
      db.collection("employee_docs").createIndex({ employeeId: 1 })
    ]);
  } catch (err) {
    await client.close().catch(function () {});
    client = undefined;
    db = undefined;
    throw err;
  }
}

/**
 * closes mongodb connection
 * @returns {Promise<void>}
 */
async function close() {
  if (client) {
    await client.close();
  }
}

/**
 * gets all employees
 * @returns {Promise<Array>}
 */
async function getEmployees() {
  return await db.collection("employees").find({}).toArray();
}

async function addEmployee(employee) {
  if (!employee || typeof employee !== "object") {
    return false;
  }

  const result = await db.collection("employees").insertOne(employee);
  return result.acknowledged;
}

/**
 * finds employee by id
 * @param {string} employeeId
 * @returns {Promise<Object|null>}
 */
async function findEmployee(employeeId) {
  const objectId = makeObjectId(employeeId);

  if (!objectId) {
    return null;
  }

  return await db.collection("employees").findOne({ _id: objectId });
}

/**
 * gets all shifts
 * @returns {Promise<Array>}
 */
async function getShifts() {
  return await db.collection("shifts").find({}).toArray();
}

/**
 * finds shift by id
 * @param {string} shiftId
 * @returns {Promise<Object|null>}
 */
async function findShift(shiftId) {
  const objectId = makeObjectId(shiftId);

  if (!objectId) {
    return null;
  }

  return await db.collection("shifts").findOne({ _id: objectId });
}

async function addShift(employeeId, date, startTime, endTime) {
  const employeeObjectId = makeObjectId(employeeId);

  if (!employeeObjectId) {
    return null;
  }

  const result = await db.collection("shifts").insertOne({
    date: date,
    startTime: startTime,
    endTime: endTime,
    employees: [employeeObjectId]
  });

  return result.acknowledged ? String(result.insertedId) : null;
}

async function updateShift(shiftId, employeeIds, date, startTime, endTime) {
  const filter = makeShiftEmployeeFilter(shiftId, employeeIds);

  if (!filter) {
    return false;
  }

  const result = await db.collection("shifts").updateOne(
    filter,
    { $set: { date: date, startTime: startTime, endTime: endTime } }
  );

  return result.matchedCount > 0;
}

async function deleteShift(shiftId, employeeIds) {
  const filter = makeShiftEmployeeFilter(shiftId, employeeIds);

  if (!filter) {
    return false;
  }

  const result = await db.collection("shifts").deleteOne(filter);
  return result.deletedCount > 0;
}

/**
 * updates employee name and phone
 * @param {string} employeeId
 * @param {string} name
 * @param {string} phone
 * @returns {Promise<boolean>}
 */
async function updateEmployee(employeeId, name, phone) {
  const objectId = makeObjectId(employeeId);

  if (!objectId) {
    return false;
  }

  const col = db.collection("employees");
  const result = await col.updateOne(
    { _id: objectId },
    { $set: { name: name, phone: phone } }
  );

  return result.matchedCount > 0;
}





/**
 * finds user by username
 * @param {string} username
 * @returns {Promise<Object|null>}
 */
async function findUser(username) {
  if (typeof username !== "string") {
    return null;
  }

  return await db.collection("users").findOne({ username: username });
}

async function findUserByTwoFactorChallenge(challengeKey) {
  if (typeof challengeKey !== "string") {
    return null;
  }

  return await db.collection("users").findOne({ twoFactorChallenge: challengeKey });
}

async function updatePassword(username, oldHash, newHash) {
  if (typeof username !== "string" || typeof oldHash !== "string" ||
      typeof newHash !== "string") {
    return false;
  }

  const result = await db.collection("users").updateOne(
    { username: username, password: oldHash },
    { $set: { password: newHash } }
  );

  return result.matchedCount > 0;
}





/**
 * saves one session
 * @param {string} sessionKey
 * @param {string} username
 * @param {Date} expiry
 * @param {string} csrfToken
 * @returns {Promise<void>}
 */
async function saveSession(sessionKey, username, expiry, csrfToken) {
  if (typeof sessionKey !== "string" || typeof username !== "string" ||
      !isValidDate(expiry) || typeof csrfToken !== "string") {
    throw new TypeError("Invalid session data");
  }

  await db.collection("sessions").insertOne({
    sessionKey: sessionKey,
    username: username,
    expiry: expiry,
    csrfToken: csrfToken
  });
}






/**
 * gets one session by key
 * @param {string} sessionKey
 * @returns {Promise<Object|null>}
 */
async function findSession(sessionKey) {
  if (typeof sessionKey !== "string") {
    return null;
  }

  return await db.collection("sessions").findOne({ sessionKey: sessionKey });
}





/**
 * deletes one session
 * @param {string} sessionKey
 * @returns {Promise<void>}
 */
async function deleteSession(sessionKey) {
  if (typeof sessionKey !== "string") {
    return;
  }

  await db.collection("sessions").deleteOne({ sessionKey: sessionKey });
}

async function deleteUserSessions(username) {
  if (typeof username !== "string") {
    return;
  }

  await db.collection("sessions").deleteMany({ username: username });
}





/**
 * updates session expiry
 * @param {string} sessionKey
 * @param {Date} expiry
 * @returns {Promise<void>}
 */
async function updateSessionExpiry(sessionKey, expiry) {
  if (typeof sessionKey !== "string" || !isValidDate(expiry)) {
    return;
  }

  await db.collection("sessions").updateOne(
    { sessionKey: sessionKey },
    { $set: { expiry: expiry } }
  );
}

async function updateSessionCsrfToken(sessionKey, csrfToken) {
  if (typeof sessionKey !== "string" || typeof csrfToken !== "string") {
    return;
  }

  await db.collection("sessions").updateOne(
    { sessionKey: sessionKey },
    { $set: { csrfToken: csrfToken } }
  );
}






/**
 * adds one access log row
 * @param {string} username
 * @param {string} url
 * @param {string} method
 * @returns {Promise<void>}
 */
async function addAccessLog(username, url, method) {
  await db.collection("security_log").insertOne({
    timestamp: new Date(),
    username: typeof username === "string" ? username : "",
    url: typeof url === "string" ? url : "",
    method: typeof method === "string" ? method : ""
  });
}

async function addAuthorizationLog(event) {
  if (!event || typeof event !== "object") {
    throw new TypeError("Invalid authorization event");
  }

  await db.collection("security_log").insertOne({
    timestamp: new Date(),
    eventId: typeof event.eventId === "string" ? event.eventId : "",
    requestId: typeof event.requestId === "string" ? event.requestId : "",
    eventType: "authorization_decision",
    outcome: event.outcome === "allowed" ? "allowed" : "denied",
    reason: typeof event.reason === "string" ? event.reason : "",
    username: typeof event.username === "string" ? event.username : "",
    role: typeof event.role === "string" ? event.role : "",
    targetType: typeof event.targetType === "string" ? event.targetType : "",
    targetId: typeof event.targetId === "string" ? event.targetId : "",
    targetEmployeeId: typeof event.targetEmployeeId === "string" ? event.targetEmployeeId : "",
    action: typeof event.action === "string" ? event.action : "",
    url: typeof event.url === "string" ? event.url : "",
    method: typeof event.method === "string" ? event.method : ""
  });
}





/**
 * resets failed login count
 * @param {string} username
 * @returns {Promise<void>}
 */
async function resetFailedLogins(username) {
  if (typeof username !== "string") {
    return;
  }

  await db.collection("users").updateOne(
    { username: username },
    { $set: { failedLogins: 0 } }
  );
}

/**
 * adds 1 failed login
 * @param {string} username
 * @returns {Promise<number>}
 */
async function incrementFailedLogins(username) {
  if (typeof username !== "string") {
    return 0;
  }

  const col = db.collection("users");

  const user = await col.findOneAndUpdate(
    { username: username },
    { $inc: { failedLogins: 1 } },
    { returnDocument: "after" }
  );

  if (!user) {
    return 0;
  }

  return user.failedLogins;
}

/**
 * locks one user
 * @param {string} username
 * @returns {Promise<void>}
 */
async function lockUser(username) {
  if (typeof username !== "string") {
    return;
  }

  await db.collection("users").updateOne(
    { username: username },
    { $set: { locked: true } }
  );
}

/**
 * saves 2fa code and expiry
 * @param {string} username
 * @param {string} code
 * @param {Date} expiry
 * @param {string} challengeKey
 * @returns {Promise<void>}
 */
async function saveTwoFactorCode(username, code, expiry, challengeKey) {
  if (typeof username !== "string" || typeof code !== "string" ||
      !isValidDate(expiry) || typeof challengeKey !== "string") {
    throw new TypeError("Invalid two factor data");
  }

  await db.collection("users").updateOne(
    { username: username },
    {
      $set: {
        twoFactorCode: code,
        twoFactorExpiry: expiry,
        twoFactorChallenge: challengeKey,
        twoFactorAttempts: 0
      }
    }
  );
}

/**
 * clears 2fa code and expiry
 * @param {string} username
 * @returns {Promise<void>}
 */
async function clearTwoFactorCode(username) {
  if (typeof username !== "string") {
    return;
  }

  await db.collection("users").updateOne(
    { username: username },
    {
      $set: {
        twoFactorCode: "",
        twoFactorExpiry: null,
        twoFactorChallenge: "",
        twoFactorAttempts: 0
      }
    }
  );
}

async function clearTwoFactorChallenge(challengeKey) {
  if (typeof challengeKey !== "string") {
    return;
  }

  await db.collection("users").updateOne(
    { twoFactorChallenge: challengeKey },
    {
      $set: {
        twoFactorCode: "",
        twoFactorExpiry: null,
        twoFactorChallenge: "",
        twoFactorAttempts: 0
      }
    }
  );
}

async function incrementTwoFactorAttempts(challengeKey) {
  if (typeof challengeKey !== "string") {
    return 0;
  }

  const user = await db.collection("users").findOneAndUpdate(
    { twoFactorChallenge: challengeKey },
    { $inc: { twoFactorAttempts: 1 } },
    { returnDocument: "after" }
  );

  if (!user) {
    return 0;
  }

  return user.twoFactorAttempts;
}

async function consumeTwoFactorCode(challengeKey, code, now) {
  if (typeof challengeKey !== "string" || typeof code !== "string" || !isValidDate(now)) {
    return null;
  }

  return await db.collection("users").findOneAndUpdate(
    {
      twoFactorChallenge: challengeKey,
      twoFactorCode: code,
      twoFactorExpiry: { $gt: now },
      locked: { $ne: true }
    },
    {
      $set: {
        twoFactorCode: "",
        twoFactorExpiry: null,
        twoFactorChallenge: "",
        twoFactorAttempts: 0
      }
    },
    { returnDocument: "before" }
  );
}






/**
 * gets documents for one employee
 * @param {string} employeeId
 * @returns {Promise<Array>}
 */
async function getEmployeeDocuments(employeeId) {
  if (typeof employeeId !== "string") {
    return [];
  }

  return await db.collection("employee_docs").find(makeEmployeeDocumentFilter(employeeId)).toArray();
}

/**
 * counts documents for one employee
 * @param {string} employeeId
 * @returns {Promise<number>}
 */
async function countEmployeeDocuments(employeeId) {
  if (typeof employeeId !== "string") {
    return 0;
  }

  return await db.collection("employee_docs").countDocuments(makeEmployeeDocumentFilter(employeeId));
}

/**
 * to save one document row
 * @param {string} employeeId
 * @param {string} originalName
 * @param {string} storedName
 * @returns {Promise<void>}
 */
async function addEmployeeDocument(employeeId, originalName, storedName) {
  if (typeof employeeId !== "string" || typeof originalName !== "string" || typeof storedName !== "string") {
    throw new TypeError("Invalid document data");
  }

  await db.collection("employee_docs").insertOne({
    employeeId: employeeId,
    originalName: originalName,
    storedName: storedName,
    uploadedAt: new Date()
  });
}

/**
 * finds one document by id
 * @param {string} docId
 * @returns {Promise<Object|null>}
 */
async function findEmployeeDocument(docId) {
  const objectId = makeObjectId(docId);

  if (!objectId) {
    return null;
  }

  return await db.collection("employee_docs").findOne({ _id: objectId });
}






/**
 * creates persistence object
 * @returns {Object}
 */
function createPersistence() {
  return {
    connect: connect,
    close: close,
    getEmployees: getEmployees,
    addEmployee: addEmployee,
    findEmployee: findEmployee,
    getShifts: getShifts,
    findShift: findShift,
    addShift: addShift,
    updateShift: updateShift,
    deleteShift: deleteShift,
    updateEmployee: updateEmployee,
    findUser: findUser,
    findUserByTwoFactorChallenge: findUserByTwoFactorChallenge,
    updatePassword: updatePassword,
    saveSession: saveSession,
    findSession: findSession,
    deleteSession: deleteSession,
    deleteUserSessions: deleteUserSessions,
    updateSessionExpiry: updateSessionExpiry,
    updateSessionCsrfToken: updateSessionCsrfToken,
    addAccessLog: addAccessLog,
    addAuthorizationLog: addAuthorizationLog,
    resetFailedLogins: resetFailedLogins,
    incrementFailedLogins: incrementFailedLogins,
    lockUser: lockUser,
    saveTwoFactorCode: saveTwoFactorCode,
    clearTwoFactorCode: clearTwoFactorCode,
    clearTwoFactorChallenge: clearTwoFactorChallenge,
    incrementTwoFactorAttempts: incrementTwoFactorAttempts,
    consumeTwoFactorCode: consumeTwoFactorCode,
    getEmployeeDocuments: getEmployeeDocuments,
    countEmployeeDocuments: countEmployeeDocuments,
    addEmployeeDocument: addEmployeeDocument,
    findEmployeeDocument: findEmployeeDocument,




  };
}

module.exports = createPersistence;
