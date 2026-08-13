# Secure Workforce Portal

Secure Workforce Portal is a small local application for employee profiles, schedules, photos, and PDF documents. Employees enter their own workspace; Administrators open existing employee workspaces to update details, manage individual shifts, and upload documents.

The portal enforces those boundaries on the server. Authentication establishes who is signed in, role authorization limits which actions that user may take, and employee ownership checks which record or document the action may target. Hiding a link is never treated as an access-control decision.

## Supported workflow

An Administrator signs in with password and simulated two-factor authentication, opens an employee from the administrative directory, updates permitted details, manages that employee's individual schedule, uploads a PDF, and logs out. An Employee then signs in, lands in their own workspace, views their profile and schedule, uploads or downloads their permitted documents, and logs out. Neither role needs to construct database identifiers or hidden routes.

The product intentionally manages existing employees only. It is not an employee-onboarding or general HR system.

## Run locally

You need Node.js 22.22.2 or newer and a reachable MongoDB server. Use a disposable database for the included demo: the database name must end in `_demo`, and the seed command replaces the portal collections in that database and clears files previously uploaded by this checkout.

Install the locked dependencies:

```bash
npm ci
```

Set the two required environment variables. `MONGO_URI` is the MongoDB connection URI; `MONGO_DB_NAME` is the disposable demo database name. Do not commit either value.

PowerShell with a local MongoDB server:

```powershell
$env:MONGO_URI="mongodb://127.0.0.1:27017"
$env:MONGO_DB_NAME="employee_scheduling_demo"
npm run seed:demo
npm start
```

Bash with a local MongoDB server:

```bash
export MONGO_URI="mongodb://127.0.0.1:27017"
export MONGO_DB_NAME="employee_scheduling_demo"
npm run seed:demo
npm start
```

Open [http://localhost:8000](http://localhost:8000). After a correct password, the simulated two-factor code is printed in the server terminal.

The seed contains public, fictional accounts:

| Role | Username | Password |
|---|---|---|
| Employee | `alice` | `AliceDemo!2026` |
| Employee | `bob` | `BobDemo!2026` |
| Administrator | `admin` | `AdminDemo!2026` |

## How access is enforced

`authorization.js` holds the deny-by-default role and object policy. Each protected route resolves its employee, shift, photo, or document on the server before the route action proceeds. Employee users are limited to the employee `_id` mapped from their current database account; Administrator permissions are explicit rather than implied by a broad bypass.

Schedule mutations are Administrator-only, require CSRF validation, and must remain within the selected employee workspace. A shift assigned to multiple employees is visible but read-only there so an employee-scoped edit cannot silently change someone else's schedule. The database mutation repeats that scope condition atomically.

Passwords use salted scrypt hashes, with successful legacy-password checks migrated to scrypt. Two-factor challenges are short-lived and single-use. Sessions are stored in MongoDB, expire with rolling activity, and are revoked on logout or account lock. State-changing forms use session-bound CSRF tokens.

Uploaded PDFs are size-, quota-, extension-, MIME-, and signature-checked, stored outside the public directory, and retrieved only through an authorized download route. Allowed and denied security decisions are recorded without passwords, two-factor codes, session keys, CSRF tokens, or document contents. See [AUTHORIZATION.md](AUTHORIZATION.md) for the complete access matrix.

## Validation

The automated tests use isolated in-memory fakes and do not require or modify MongoDB data.

```bash
npm test
npm audit
npm audit --omit=dev
git diff --check
```

## Limits

This is a local learning project, not a production identity platform or HR system. Two-factor messages are printed to the console. Employee onboarding and account administration are not provided. Scheduling is limited to individual one-time shifts; shared legacy shifts are read-only in employee workspaces. PDF inspection is deliberately lightweight, and the document quota coordinates only within one application process. There is no production deployment or production identity-provider claim.
