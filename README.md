# Employee Portal Access Control

A Node.js, Express and MongoDB app where employees see their own profile,
schedule and documents, and administrators manage them.

**In an earlier version, any signed-in employee could open, edit and download a
colleague's records.** This weakness is called broken access control (IDOR). The
server now checks the role and the owner of the record on every protected
request.

**About the work:** This started as a Web Technologies II course project, first
published in May 2026. It was rebuilt in August 2026 with access control and
tests, and the login protection was improved in December 2026. AI tools were
used for parts of the code, tests and documentation.

![Alice gets a 403 page when she opens Bob's record](docs/images/access-denied.png)

*Alice is signed in and tries to open Bob's record.*

## Before and after

| Attempt | Earlier version | This version |
|---|---|---|
| Alice opens Bob's profile | Opened | Denied (403) |
| Alice edits Bob's details | Changed | Denied (403), nothing changed |
| Alice downloads Bob's PDF | Downloaded | Denied (403) |
| Login with a username that does not exist | Answered faster than a real one (August 2026 version) | Same time for both |
| Many login tries from one address | No limit | Stopped after 8 tries in 15 minutes |

**[See each problem, fix and proof](docs/security-fixes.md)**

## Administrator view

![An administrator manages Bob's profile and shifts](docs/images/administrator-view.png)

The people in the screenshots are fictional.

## How access is decided

1. The app checks the session and reads the user's role from the database.
2. It loads the employee, shift or document from the request.
3. [`authorization.js`](authorization.js) checks the role and the owner. If no rule
   allows the action, it is denied.
4. The decision is saved in the security log, without passwords or codes.

The full list of rules is in [AUTHORIZATION.md](AUTHORIZATION.md).

## Skills and evidence

| Skill | What was done | Evidence |
|---|---|---|
| Access control (RBAC) | Role and owner checks on every protected request | [authorization.js](authorization.js), [rules](AUTHORIZATION.md) |
| Fixing vulnerabilities | Problem, fix and proof for two weaknesses | [Security fixes](docs/security-fixes.md) |
| Web security | CSRF tokens, security headers, login limit, checked PDF uploads | [app.js](app.js), [requestLimit.js](requestLimit.js) |
| Authentication | Salted scrypt passwords, simulated second factor, sessions that end on logout or lock | [passwords.js](passwords.js), [business.js](business.js) |
| Log analysis | Three denied requests, from event to decision | [Denied access example](docs/denied-access-example.md) |
| Security testing | 76 tests, including attempts to use another employee's records | [Tests](test/), [CI](.github/workflows/ci.yml) |

## Run it

You need Node.js 22.23.5 or newer and MongoDB on your computer. The seed command
**deletes the data in the demo database** and the uploaded files in this folder,
so the database name must end in `_demo`.

```powershell
npm ci
$env:MONGO_URI="mongodb://127.0.0.1:27017"
$env:MONGO_DB_NAME="employee_scheduling_demo"
npm run seed:demo
npm start
```

In Bash, use `export MONGO_URI="..."` and `export MONGO_DB_NAME="..."`.

Open [http://localhost:8000](http://localhost:8000). The second factor is
simulated, so the code is printed in the terminal.

| Role | Username | Password |
|---|---|---|
| Employee | `alice` | `AliceDemo!2026` |
| Employee | `bob` | `BobDemo!2026` |
| Administrator | `admin` | `AdminDemo!2026` |

Run the tests with `npm test`. They do not need MongoDB.

## Limits

- This is a local learning project. It was not deployed or tested by an outside
  security team.
- 10 wrong passwords lock an account, and there is no unlock page. The login
  limit slows this down, but someone could still lock another user on purpose.
- The login limit counts correct logins too, and people who share one address
  share the 8 tries. It is kept in memory, so it resets when the app restarts.
- The automated tests use a fake database. The main steps were also tried once in
  a browser with MongoDB 8.0.40, in December 2026.
- PDF uploads are checked by size, type and first bytes. They are not scanned for
  malware.
- There is no page to add employees.

No open-source license is included.
