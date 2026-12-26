# Denied access example

A short investigation of the two events in
[`sample-authorization-events.json`](sample-authorization-events.json). The events are
sample data with fictional users.

**Question:** Did Alice see Bob's record?

**Answer:** No. The server denied the request. Nothing in these two events shows
that she got in another way.

## Timeline (UTC, 22 July 2026)

| Time | User | Role | Request | Decision | Reason |
|---|---|---|---|---|---|
| 00:00:00 | alice | employee | `GET /employee/bbbbbbbbbbbbbbbbbbbbbbbb` | Denied | `outside_employee_scope` |
| 00:01:00 | admin | admin | `POST /employee/bbbbbbbbbbbbbbbbbbbbbbbb/edit` | Allowed | `admin_permission` |

In the demo data, the ID `bbbb...` belongs to Bob.

## What the events show

- Alice was signed in and asked for a record that is not hers. The role check
  passed, but the owner check did not.
- One minute later an administrator was allowed to edit the same record. That
  is part of the administrator role. The events do not show a link between the two.

## Decision

**Low priority, no sign of data access.** One denied request can be an old link or
a wrong ID.

## Next steps

1. Look for more denied requests from Alice. Many different IDs in a short time
   would look like someone trying IDs one by one.
2. If there are more, ask Alice about it and check if someone else used her account.
3. Confirm with the administrator that the edit was planned.

## What the events do not show

- Why Alice opened that address, or if it was really her.
- The IP address or device. The app does not save them.
- What the administrator changed.
