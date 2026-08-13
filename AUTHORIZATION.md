# Authorization Policy

The application uses the authenticated database user as the actor. An employee user must have an `employeeId` that matches an employee document `_id`. Roles and employee mappings are read from the database on every request, so a role change, removed mapping, or locked account affects the current session immediately.

| Actor | Action | Target | Condition | Decision |
|---|---|---|---|---|
| Unauthenticated | Any protected action | Requested resource | No valid session | Deny |
| Employee | List employees | Employee list | User has a valid employee mapping | Allow only the mapped employee |
| Employee | View profile, photo, or schedule | Employee | Target `_id` matches the user's `employeeId` | Allow |
| Employee | Edit name or phone | Employee | Target `_id` matches the user's `employeeId` and CSRF token is valid | Allow |
| Employee | Upload or download a document | Document's employee | Target employee matches the user's `employeeId`; uploads also require a valid CSRF token | Allow |
| Employee | Add, edit, or delete a shift | Any employee schedule | Schedule changes require the Administrator role | Deny |
| Employee | Any listed action | Another employee | Target does not match the user's `employeeId` | Deny |
| Administrator | List employees | Employee list | Role is exactly `admin` | Allow all employees |
| Administrator | View, edit, upload, or download | Employee or document | Action is explicitly listed in the policy; edit and upload also require a valid CSRF token | Allow |
| Administrator | Add a shift | Existing employee schedule | Action is explicitly allowed and CSRF token is valid | Allow |
| Administrator | Edit or delete a shift | Existing employee shift | Shift belongs only to the employee in the route and CSRF token is valid | Allow |
| Administrator | Edit or delete a shared shift | Shift assigned to multiple employees | An individual employee workspace must not change another employee's schedule | Deny |
| Any user | Undefined action | Any target | Action is not in the policy | Deny |
| Missing or unknown role | Any protected resource | Any target | Role is not `employee` or `admin` | Deny |
| Employee without a valid mapping | Any employee resource | Any target | Mapping is missing or does not resolve | Deny |

The policy decision is centralized in `authorization.js`. Express route middleware rejects missing sessions with `authentication_required`, loads the target object, asks the policy for a decision, stops denied requests before the route action, and writes the allowed or denied decision to `security_log` without passwords, session keys, CSRF tokens, or document contents. Schedule middleware also verifies that a requested shift belongs to the employee workspace in the route before it can be changed. A shift assigned to more than one employee remains visible but read-only in an individual employee workspace; the persistence filter repeats this rule atomically when an edit or deletion is attempted.

The current data model does not contain manager assignments, so a manager role is intentionally not invented. Adding one requires an explicit, testable employee-to-manager relationship.
