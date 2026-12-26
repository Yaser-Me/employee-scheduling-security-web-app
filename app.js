"use strict";
const path = require("path");
const express = require("express");
const exphbs = require("express-handlebars");
const cookieParser = require("cookie-parser");
const multer = require("multer");
const crypto = require("crypto");

const fs = require("fs");

const { createEmailSystem } = require("./emailSystem");
const { createRequestLimit } = require("./requestLimit");


const app = express();
app.disable("x-powered-by");
app.use(function (req, res, next) {
  res.set({
    "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin"
  });
  next();
});
app.use(express.urlencoded({ extended: false, limit: "10kb" }));
app.use(cookieParser());
app.use(function (req, res, next) {
  req.requestId = crypto.randomUUID();
  res.set("X-Request-ID", req.requestId);
  next();
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const employeeDocsDirectory = path.join(__dirname, "employee_docs");
const photosDirectory = path.join(__dirname, "photos");
const secureCookies = process.env.NODE_ENV === "production";
const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: secureCookies,
  path: "/"
};
const twoFactorCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: secureCookies,
  path: "/twofactor",
  maxAge: 180000
};
const twoFactorClearOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: secureCookies,
  path: "/twofactor"
};

fs.mkdirSync(employeeDocsDirectory, { recursive: true });

function getFormValue(req, name) {
  if (!req.body || typeof req.body[name] !== "string") {
    return "";
  }

  return req.body[name];
}

function getUuidCookie(req, name) {
  const value = req.cookies[name];

  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    return "";
  }

  return value;
}

function getSafeFilePath(directory, fileName) {
  if (typeof fileName !== "string" || fileName.length === 0) {
    return null;
  }

  const rootPath = path.resolve(directory);
  const filePath = path.resolve(rootPath, fileName);

  if (path.dirname(filePath) !== rootPath) {
    return null;
  }

  return filePath;
}

async function removeUploadedFile(filePath) {
  if (!filePath) {
    return;
  }

  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.log(err);
    }
  }
}

function isPdfFile(file) {
  return file && Buffer.isBuffer(file.buffer) && file.buffer.length >= 5 &&
    file.buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

function formatScheduleDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().substring(0, 10);
  }

  return String(value || "");
}

function getNoticeMessage(value) {
  const messages = {
    "details-updated": "Employee details updated.",
    "document-uploaded": "Document uploaded.",
    "shift-added": "Shift added.",
    "shift-updated": "Shift updated.",
    "shift-deleted": "Shift deleted."
  };

  return messages[value] || "";
}

function renderErrorPage(req, res, status, message, backUrl) {
  const titles = {
    400: "Check the information",
    403: "Access denied",
    404: "Not found",
    409: "Shift cannot be changed",
    413: "File too large",
    429: "Too many attempts",
    500: "Something went wrong"
  };

  res.status(status).render("error", {
    statusCode: status,
    title: titles[status] || "Request could not be completed",
    message: message,
    backUrl: backUrl || (req.identity ? "/" : "/login"),
    backLabel: req.identity ? "Return to the portal" : "Return to login",
    isAuthenticated: Boolean(req.identity),
    csrfToken: req.identity ? req.identity.csrfToken : ""
  });
}

function isValidScheduleDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function isValidScheduleTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function getScheduleForm(req) {
  const date = getFormValue(req, "date").trim();
  const startTime = getFormValue(req, "startTime").trim();
  const endTime = getFormValue(req, "endTime").trim();

  if (!isValidScheduleDate(date)) {
    return { ok: false, message: "Enter a valid schedule date." };
  }

  if (!isValidScheduleTime(startTime) || !isValidScheduleTime(endTime)) {
    return { ok: false, message: "Enter valid start and end times." };
  }

  if (endTime <= startTime) {
    return { ok: false, message: "End time must be after start time." };
  }

  return {
    ok: true,
    date: date,
    startTime: startTime,
    endTime: endTime
  };
}



const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 3 },
  fileFilter: function (req, file, cb) {
    if (file.mimetype !== "application/pdf" || path.extname(file.originalname).toLowerCase() !== ".pdf") {
      cb(new Error("Only PDF files are allowed"));
      return;
    }

    cb(null, true);
  }
});





// I need these to talk to the logic layers
const createPersistence = require("./persistence");
const { createBusiness } = require("./business");

// setup handlebars for the views
app.engine("hbs", exphbs.engine({ extname: ".hbs", defaultLayout: false }));
app.set("view engine", "hbs");

// just point directly to the folders
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));



let persistence = createPersistence();
let emailSystem = createEmailSystem();
let business = createBusiness(persistence, emailSystem);

function setDependencies(nextPersistence, nextEmailSystem) {
  persistence = nextPersistence;
  emailSystem = nextEmailSystem;
  business = createBusiness(persistence, emailSystem);
}

async function logAuthorization(req, decision) {
  await business.logAuthorizationDecision(
    req.identity,
    decision,
    req.path,
    req.method,
    req.requestId
  );
}

function requireEmployeeAccess(action) {
  return async function (req, res, next) {
    const employeeId = String(req.params.id || "").trim();
    const decision = await business.authorizeEmployee(req.identity, employeeId, action);

    await logAuthorization(req, decision);

    if (!decision.ok) {
      renderErrorPage(
        req,
        res,
        decision.status,
        decision.status === 404 ? "We could not find that employee." :
          "You do not have permission to open that employee workspace."
      );
      return;
    }

    req.employee = decision.employee;
    next();
  };
}

function requireDocumentAccess(action) {
  return async function (req, res, next) {
    const documentId = String(req.params.id || "").trim();
    const decision = await business.authorizeDocument(req.identity, documentId, action);

    await logAuthorization(req, decision);

    if (!decision.ok) {
      renderErrorPage(
        req,
        res,
        decision.status,
        decision.status === 404 ? "We could not find that document." :
          "You do not have permission to open that document."
      );
      return;
    }

    req.document = decision.document;
    next();
  };
}

function requireScheduleAccess(action) {
  return async function (req, res, next) {
    const employeeId = String(req.params.id || "").trim();
    const shiftId = String(req.params.shiftId || "").trim();
    const decision = await business.authorizeSchedule(req.identity, employeeId, shiftId, action);

    await logAuthorization(req, decision);

    if (!decision.ok) {
      renderErrorPage(
        req,
        res,
        decision.status,
        decision.status === 404 ? "We could not find that employee or shift." :
          decision.status === 409 ?
            "This shift is assigned to more than one employee. It cannot be changed from an individual employee workspace." :
          "Only an Administrator can change employee schedules."
      );
      return;
    }

    req.employee = decision.employee;
    req.shift = decision.shift;
    next();
  };
}

async function requireCsrf(req, res, next) {
  const csrfToken = getFormValue(req, "csrfToken");

  if (business.isValidCsrfToken(req.identity, csrfToken)) {
    next();
    return;
  }

  const decision = {
    outcome: "denied",
    reason: "invalid_csrf_token",
    targetType: "request",
    targetId: req.path,
    action: req.method.toLowerCase()
  };

  await logAuthorization(req, decision);
  renderErrorPage(req, res, 403, "That request could not be completed. Return to the portal and try again.");
}



// slows down password guessing, but 10 wrong passwords over time still lock an account
function limitTries() {
  const isAllowed = createRequestLimit(8, 15 * 60 * 1000);

  return function (req, res, next) {
    if (isAllowed(req.ip)) {
      next();
      return;
    }

    renderErrorPage(req, res, 429, "Wait 15 minutes, then try again.");
  };
}

app.get("/login", function (req, res) {
  let message = "";

  if (req.query.message) {
    message = String(req.query.message);
  }

  res.render("login", { message: message });
});




app.post("/login", limitTries(), async function (req, res) {
  const username = getFormValue(req, "username").trim();
  const password = getFormValue(req, "password");

  const result = await business.startLogin(username, password);

  if (!result.ok) {
    res.clearCookie("twoFactorChallenge", twoFactorClearOptions);
    res.redirect("/login?message=" + encodeURIComponent(result.message));
    return;
  }

  res.cookie("twoFactorChallenge", result.challengeKey, twoFactorCookieOptions);
  res.redirect("/twofactor");
});




app.get("/twofactor", function (req, res) {
  const challengeKey = getUuidCookie(req, "twoFactorChallenge");
  let message = "";

  if (!challengeKey) {
    res.clearCookie("twoFactorChallenge", twoFactorClearOptions);
    res.redirect("/login?message=please login");
    return;
  }

  if (req.query.message) {
    message = String(req.query.message);
  }

  res.render("twofactor", {
    message: message
  });
});

app.post("/twofactor", limitTries(), async function (req, res) {
  const challengeKey = getUuidCookie(req, "twoFactorChallenge");
  const code = getFormValue(req, "code").trim();

  const result = await business.verifyTwoFactor(challengeKey, code);

  if (!result.ok) {
    if (result.message === "invalid code") {
      res.redirect("/twofactor?message=" + encodeURIComponent(result.message));
      return;
    }

    res.clearCookie("twoFactorChallenge", twoFactorClearOptions);
    res.redirect("/login?message=" + encodeURIComponent(result.message));
    return;
  }

  res.clearCookie("twoFactorChallenge", twoFactorClearOptions);
  res.cookie("sessionKey", result.sessionKey, sessionCookieOptions);
  res.redirect("/");
});


app.use(async function (req, res, next) {
  const sessionKey = getUuidCookie(req, "sessionKey");
  const identity = await business.getSessionIdentity(sessionKey);

  if (!identity) {
    await logAuthorization(req, {
      outcome: "denied",
      reason: "authentication_required",
      targetType: "request",
      targetId: req.path,
      action: req.method.toLowerCase()
    });
    await business.logAccess(sessionKey, req.path, req.method);
    res.clearCookie("sessionKey", sessionCookieOptions);
    res.redirect("/login?message=please login");
    return;
  }

  req.identity = identity;
  res.set("Cache-Control", "no-store");
  await business.refreshSession(sessionKey);
  await business.logAccess(sessionKey, req.path, req.method);
  next();
});

app.post("/logout", requireCsrf, async function (req, res) {
  const sessionKey = getUuidCookie(req, "sessionKey");

  await business.logout(sessionKey);

  res.clearCookie("sessionKey", sessionCookieOptions);
  res.clearCookie("twoFactorChallenge", twoFactorClearOptions);
  res.redirect("/login");
});




// landing page: show all the names from the database
app.get("/", async function (req, res) {
  const result = await business.getAuthorizedEmployees(req.identity);

  await logAuthorization(req, result);

  if (!result.ok) {
    renderErrorPage(req, res, result.status, "You do not have access to an employee workspace.");
    return;
  }

  res.render("home", {
    employees: result.employees,
    hasEmployees: result.employees.length > 0,
    isAdmin: req.identity.role === "admin",
    isEmployee: req.identity.role === "employee",
    csrfToken: req.identity.csrfToken
  });
});




app.get("/employee/:id/photo", requireEmployeeAccess("view"), async function (req, res) {
  const emp = req.employee;

  let fileName = "employee.png";

  if (emp.photo && String(emp.photo).trim().length > 0) {
    fileName = String(emp.photo).trim();
  }

  let filePath = getSafeFilePath(photosDirectory, fileName);
  const allowedExtensions = [".gif", ".jpeg", ".jpg", ".png", ".webp"];

  if (!filePath || !allowedExtensions.includes(path.extname(filePath).toLowerCase()) || !fs.existsSync(filePath)) {
    filePath = path.join(photosDirectory, "employee.png");
  }

  res.sendFile(filePath);
});



// employee details page
app.get("/employee/:id", requireEmployeeAccess("view"), async function (req, res) {
  const emp = req.employee;
  const employeeId = String(emp._id);

  const result = await business.getEmployeeSchedule(employeeId);
  const documents = await business.getEmployeeDocuments(employeeId);

  let rows = [];
  if (result.ok) {
    rows = result.rows;
  }

  const shifts = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];

    let startClass = "";
    const startTime = String(row.startTime || "");
    const hourText = startTime.split(":")[0];
    const hour = parseInt(hourText, 10);

    if (hour < 12) {
      startClass = "morning";
    }

    shifts.push({
      shiftId: row.shiftId,
      employeeId: employeeId,
      date: formatScheduleDate(row.date),
      startTime: startTime,

      endTime: String(row.endTime || ""),
      startClass: startClass,
      canManage: req.identity.role === "admin" && Boolean(row.shiftId) && !row.isShared,
      isShared: Boolean(row.isShared),
      csrfToken: req.identity.csrfToken
    });

    i++;
  }

  res.render("employee", {
    employee: emp,
    shifts: shifts,
    documents: documents,
    hasShifts: shifts.length > 0,
    hasDocuments: documents.length > 0,
    isAdmin: req.identity.role === "admin",
    isEmployee: req.identity.role === "employee",
    notice: getNoticeMessage(String(req.query.notice || "")),
    csrfToken: req.identity.csrfToken
  });
});




app.post("/employee/:id/upload", requireEmployeeAccess("upload"), function (req, res, next) {
  upload.single("document")(req, res, function (err) {
    if (err) {
      const backUrl = "/employee/" + encodeURIComponent(String(req.employee._id));

      if (err instanceof multer.MulterError) {
        const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        renderErrorPage(
          req,
          res,
          status,
          status === 413 ? "Choose a PDF smaller than 2 MB." : "The document upload was not valid.",
          backUrl
        );
        return;
      }

      if (err.message === "Only PDF files are allowed") {
        renderErrorPage(req, res, 400, "Choose a valid PDF document.", backUrl);
        return;
      }

      renderErrorPage(req, res, 400, "The document upload was not valid.", backUrl);
      return;
    }

    next();
  });
}, requireCsrf, async function (req, res, next) {
  const employeeId = String(req.employee._id);

  if (!req.file) {
    renderErrorPage(req, res, 400, "Choose a PDF document to upload.", "/employee/" + employeeId);
    return;
  }

  let filePath = "";

  try {
    if (!isPdfFile(req.file)) {
      renderErrorPage(req, res, 400, "Choose a valid PDF document.", "/employee/" + employeeId);
      return;
    }

    const storedName = crypto.randomUUID() + ".pdf";
    filePath = path.join(employeeDocsDirectory, storedName);

    await fs.promises.writeFile(filePath, req.file.buffer, { flag: "wx" });

    const result = await business.uploadEmployeeDocument(
      employeeId,
      req.file.originalname,
      storedName
    );

    if (!result.ok) {
      await removeUploadedFile(filePath);
      const status = result.message === "Employee not found" ? 404 : 400;
      const message = status === 404 ? "We could not find that employee." :
        "This employee already has the maximum of five documents.";
      renderErrorPage(req, res, status, message, "/employee/" + employeeId);
      return;
    }

    res.redirect("/employee/" + encodeURIComponent(employeeId) + "?notice=document-uploaded");
  } catch (err) {
    if (filePath) {
      await removeUploadedFile(filePath);
    }
    next(err);
  }
});





app.get("/document/:id", requireDocumentAccess("download"), async function (req, res) {
  const doc = req.document;

  const filePath = getSafeFilePath(employeeDocsDirectory, doc.storedName);

  if (!filePath || !fs.existsSync(filePath)) {
    renderErrorPage(req, res, 404, "The document is listed, but its file is not available.");
    return;
  }

  let downloadName = path.basename(String(doc.originalName || "document.pdf").replace(/\\/g, "/"));

  if (path.extname(downloadName).toLowerCase() !== ".pdf") {
    downloadName += ".pdf";
  }

  res.download(filePath, downloadName);
});



// connect to the database, then start the server if it works
function startServer() {
  return persistence.connect().then(function () {
    console.log("Connected to MongoDB successfully");

    return app.listen(8000, "127.0.0.1", function () {
      console.log("the server is running at http://localhost:8000");
    });
  }).catch(function (err) {
    console.log("Could not connect to MongoDB");
    console.log(err);
    process.exitCode = 1;
  });
}

app.get("/employee/:id/edit", requireEmployeeAccess("edit"), async function (req, res) {
  res.render("edit-employee", {
    employee: req.employee,
    isAdmin: req.identity.role === "admin",
    csrfToken: req.identity.csrfToken
  });
});

function isValidPhone(phone) {
  if (!phone || phone.length !== 9) {
    return false;
  }

  let i = 0;
  while (i < phone.length) {
    const c = phone[i];

    if (i === 4) {
      if (c !== "-") {
        return false;
      }
    } else {
      if (c < "0" || c > "9") {
        return false;
      }
    }

    i++;
  }

  return true;
}

app.post("/employee/:id/edit", requireEmployeeAccess("edit"), requireCsrf, async function (req, res) {
  const employeeId = String(req.employee._id);

  const name = getFormValue(req, "name").trim();
  const phone = getFormValue(req, "phone").trim();

  // check if name is empty
  if (name.length === 0) {
    renderErrorPage(req, res, 400, "Employee name must not be empty.", "/employee/" + employeeId + "/edit");
    return;
  }

  // check phone format dddd-dddd
  if (!isValidPhone(phone)) {
    renderErrorPage(req, res, 400, "Enter the phone number in the format 5555-0101.", "/employee/" + employeeId + "/edit");
    return;
  }

  const ok = await business.updateEmployeeDetails(employeeId, name, phone);
  if (!ok) {
    renderErrorPage(req, res, 404, "We could not find that employee.");
    return;
  }

  res.redirect("/employee/" + encodeURIComponent(employeeId) + "?notice=details-updated");
});

app.post("/employee/:id/shifts", requireScheduleAccess("add"), requireCsrf, async function (req, res) {
  const employeeId = String(req.employee._id);
  const values = getScheduleForm(req);

  if (!values.ok) {
    renderErrorPage(req, res, 400, values.message, "/employee/" + employeeId + "#schedule");
    return;
  }

  const shiftId = await business.addEmployeeShift(
    employeeId,
    values.date,
    values.startTime,
    values.endTime
  );

  if (!shiftId) {
    renderErrorPage(req, res, 404, "We could not add a shift for that employee.");
    return;
  }

  res.redirect("/employee/" + encodeURIComponent(employeeId) + "?notice=shift-added#schedule");
});

app.get("/employee/:id/shift/:shiftId/edit", requireScheduleAccess("edit"), async function (req, res) {
  res.render("edit-shift", {
    employee: req.employee,
    shift: {
      _id: req.shift._id,
      date: formatScheduleDate(req.shift.date),
      startTime: String(req.shift.startTime || ""),
      endTime: String(req.shift.endTime || "")
    },
    csrfToken: req.identity.csrfToken
  });
});

app.post("/employee/:id/shift/:shiftId/edit", requireScheduleAccess("edit"), requireCsrf, async function (req, res) {
  const employeeId = String(req.employee._id);
  const shiftId = String(req.shift._id);
  const values = getScheduleForm(req);

  if (!values.ok) {
    renderErrorPage(
      req,
      res,
      400,
      values.message,
      "/employee/" + employeeId + "/shift/" + shiftId + "/edit"
    );
    return;
  }

  const ok = await business.updateEmployeeShift(
    shiftId,
    employeeId,
    values.date,
    values.startTime,
    values.endTime
  );

  if (!ok) {
    renderErrorPage(req, res, 404, "We could not find that shift.");
    return;
  }

  res.redirect("/employee/" + encodeURIComponent(employeeId) + "?notice=shift-updated#schedule");
});

app.post("/employee/:id/shift/:shiftId/delete", requireScheduleAccess("delete"), requireCsrf, async function (req, res) {
  const employeeId = String(req.employee._id);
  const shiftId = String(req.shift._id);
  const ok = await business.deleteEmployeeShift(shiftId, employeeId);

  if (!ok) {
    renderErrorPage(req, res, 404, "We could not find that shift.");
    return;
  }

  res.redirect("/employee/" + encodeURIComponent(employeeId) + "?notice=shift-deleted#schedule");
});

app.use(function (req, res) {
  renderErrorPage(req, res, 404, "We could not find that page or item.");
});

app.use(function (err, req, res, next) {
  console.log(err);

  if (res.headersSent) {
    next(err);
    return;
  }

  const status = Number(err.status || err.statusCode);

  if (status >= 400 && status < 500) {
    renderErrorPage(
      req,
      res,
      status,
      status === 404 ? "We could not find that page or item." : "The request could not be completed."
    );
    return;
  }

  renderErrorPage(req, res, 500, "Please return to the portal and try again.");
});

if (require.main === module) {
  startServer();
}

module.exports = {
  app: app,
  setDependencies: setDependencies,
  startServer: startServer
};
