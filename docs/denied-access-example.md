# Denied access example

A short investigation of the three events in
[`sample-authorization-events.json`](sample-authorization-events.json). They come from a
real run of the app on 26 December 2026. The users are fictional, and a test
script sent the requests.

**Question:** Did Alice or Bob get into each other's records?

**Answer:** No. The server denied all three requests.

## Timeline (UTC, 26 December 2026)

| Time | User | What they tried | Decision | Reason |
|---|---|---|---|---|
| 07:29:36.696 | alice | Open Bob's profile | Denied | `outside_employee_scope` |
| 07:29:36.807 | alice | Edit Bob's profile | Denied | `outside_employee_scope` |
| 07:29:37.281 | bob | Download Alice's PDF | Denied | `outside_employee_scope` |

In the demo data, the ID `bbbb...` belongs to Bob and `aaaa...` belongs to Alice.

## What the events show

- Both users were signed in as employees, so the role was correct. The owner
  check stopped them.
- Alice tried to open the profile and then to edit it. One denied page can be an
  old link. A direct edit request after it is harder to explain as a mistake,
  because the app never showed her that edit form.
- The two requests came 0.1 seconds apart. That is too fast for a person, and
  here it was the test script.

## Decision

**Suspicious, but no data was opened or changed.** In a real company this would need
a follow-up with Alice. Bob's single request is lower priority.

## Next steps

1. Look for more denied requests from Alice, mainly many different IDs.
2. Ask Alice about the requests, and check if someone else used her account.
3. If her account looks stolen, end her sessions and change her password.

## What the events do not show

- Who was really using the accounts.
- The IP address or device. The app does not save them.
