# Security fixes

Two weaknesses in this app, how they were fixed, and the tests that check them.

## 1. Employees could access each other's records

**Type:** Broken access control, also called IDOR ([CWE-639](https://cwe.mitre.org/data/definitions/639.html)).

**Problem.** An earlier version only checked that someone was signed in. It did
not check whose record they asked for. By changing the ID in the address, any
signed-in user could open and edit a colleague's profile, and download their
documents.

**Fix.** Every protected request now loads the record first, then
[`authorization.js`](../authorization.js) checks the role and the owner. If no rule allows
the action, the answer is no. An employee gets a 403 page for another
employee's record.

**Proof.** [`test/app.test.js`](../test/app.test.js) signs in as Alice and tries to
use Bob's records:

| Attempt | Earlier version | Now |
|---|---|---|
| Open Bob's profile | Opened | 403 |
| Edit Bob's name and phone | Changed | 403, nothing changed |
| Download Bob's PDF | Downloaded | 403 |

The earlier version was tested again in December 2026 with a small fake
database and three requests from Alice's session.

## 2. Login time showed which usernames exist

**Type:** Observable timing difference ([CWE-208](https://cwe.mitre.org/data/definitions/208.html)).

**Problem.** The August 2026 rebuild replaced a fast password hash with scrypt,
which is slow on purpose. That fix created a new problem: the app skipped the
hash when the username did not exist or the account was locked, so those answers
came back much faster. A locked account also had its own message.

**Fix.** The app now does the same hash work in every failed login and always
answers "invalid login".

**Proof.** Middle value of 60 local logins for each case, without a real database:

| Login with a wrong password | August 2026 version | Now |
|---|---:|---:|
| Username does not exist | 0 ms | 124 ms |
| Account is locked | 0 ms | 124 ms |
| Username exists | 124 ms | 124 ms |

[`test/login-protection.test.js`](../test/login-protection.test.js) checks that each
case runs the hash once and gives the same answer.

**What is left.** A wrong password for a real user also saves the failed try in
the database. That adds a small difference that was not measured.
