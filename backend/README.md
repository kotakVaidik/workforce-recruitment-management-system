# Recruitment and Workforce Management System - Backend

## Setup

```bash
cd backend
npm install
cp .env.example .env
npm start
```

Set `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CLIENT_URL`, and `NODE_ENV` in `backend/.env`.
Demo seeding is disabled. Use the targeted cleanup command only when demo records need to be removed:

```bash
npm run cleanup:demo -- --confirm
```

The cleanup preserves the super-admin account and removes demo users, jobs, departments, candidates, employees, applications, interviews, meetings, tasks, attendance, leave records, notifications, and OTP challenges.

To update the existing super-admin login, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately in the backend environment, then run `npm run setup:admin`. The command requires a password with at least 8 characters, exactly one existing super-admin, and an unused email; it stores the password as a bcrypt hash. Never put credentials in source code or share them in chat.

To configure an HR login with the same password as the super admin, set `HR_EMAIL` privately in the backend environment and run `npm run setup:hr`. The command updates the existing HR-manager account or creates one if none exists. The HR email must be unique and different from the admin email. Never put credentials in source code or share them in chat.

## Authentication

Protected requests use:

```http
Authorization: Bearer <JWT_TOKEN>
```

Successful login and OTP verification return a JWT token and set an HTTP-only cookie.

Login uses email and password directly and issues a JWT after credential validation.
Candidate registration and invitation acceptance/password recovery continue to use two-step email OTP verification.

Role-specific sign-in pages submit a portal identifier to `/api/auth/login`; the API checks the user's current database role before returning a session. Public `/api/auth/register` always creates candidate accounts. Employee and department-manager accounts require one-time invitations created by an authorized super admin or HR manager via `POST /api/auth/invitations`. Super-admin and HR invitations can only be created by a super admin. Invitation acceptance still requires email OTP verification.

Employee invitations require an employee ID, department, designation, and employment type; verifying the OTP creates both the employee login and its linked employee record.

### Email OTP configuration

Set the following variables in `backend/.env`:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
EMAIL_FROM=Northstar <no-reply@example.com>
```

OTP codes expire after 5 minutes, resend is limited to once per 60 seconds, and verification allows 5 incorrect attempts. If SMTP is not configured, email delivery fails clearly and no JWT or account activation is created.

Verify SMTP and send a test message with:

```bash
npm run test:email
```

The test uses `SMTP_USER` as the recipient and does not print credentials or verification codes.

## API endpoints

| Module | Methods | Base URL |
|---|---|---|
| Authentication | POST register, register-invited, login, verify-otp, forgot-password, reset-password, invitations, logout; GET me/module-access; PATCH change-password/status | `/api/auth` |
| Jobs | POST, GET, PATCH, DELETE | `/api/jobs` |
| Candidates | PUT/GET own profile; GET/DELETE profiles | `/api/candidates` |
| Applications | POST apply; GET; PATCH status/withdraw | `/api/applications` |
| Interviews | POST; GET; PATCH; PATCH cancel | `/api/interviews` |
| Meetings | GET; POST; PATCH; PATCH cancel/complete | `/api/meetings` |
| Departments | POST, GET (including manager options), PATCH, DELETE | `/api/departments` |
| Employees | POST, GET, PATCH, deactivate | `/api/employees` |
| Attendance | POST check-in/check-out/mark; GET records/summary | `/api/attendance` |
| Leaves | POST; GET; PATCH review/cancel | `/api/leaves` |
| Dashboard | GET role-scoped dashboard data | `/api/dashboard` |
| Notifications | POST; GET; PATCH read/read-all; DELETE | `/api/notifications` |
| Tasks | GET; POST; PATCH progress/review | `/api/tasks` |
| Chat | GET users, managers, conversations/messages; POST direct/group/messages; PATCH/DELETE messages | `/api/chat` |

## Postman testing

1. Start the server with `npm start`.
2. Test `GET http://localhost:5000/api/health`.
3. Register or log in.
4. Copy the returned token.
5. Set the protected request Authorization type to Bearer Token.
6. Add JSON request bodies for `POST`, `PUT`, and `PATCH` requests.
7. Verify the matching MongoDB collection in MongoDB Atlas.

## Role restrictions

- `super_admin`: full administrative access.
- `hr_manager`: HR, employee, department, application, and interview management.
- `recruiter`: job, candidate, application, and interview management.
- `department_manager`: department operations and leave/employee review.
- `employee`: personal attendance and leave operations.
- `candidate`: candidate profile and personal applications.

Tasks are visible to the assigned employee, authorized HR/Super Admin users, and the assigned employee's department manager. Employees can update progress and submit work for review; only authorized managers can approve or return submitted tasks.

Department managers are assigned through `Department.manager`; employee membership is determined through `Employee.department`. Super Admin and HR Manager can assign or change a department manager from the Departments page. Only active accounts with the `department_manager` role can be selected, and a manager can belong to only one department. Existing department records default to Active; no employee or manager is automatically reassigned. No document migration is needed to establish the relationship; the status default and partial unique manager index are schema additions.

Run the read-only relationship audit before reviewing or repairing existing assignments:

```bash
npm run audit:department-managers
```

The report lists unassigned departments/managers, invalid or duplicate manager links, and missing or inconsistent employee references. It never writes to the database; HR or Super Admin must make any needed assignments explicitly. `GET /api/departments/managers` returns active manager options to Super Admin and HR Manager only.

The Department Manager dashboard derives its department from the authenticated user and only returns that department's active employee directory, task progress, attendance summary, and pending leave requests. It ignores any department ID supplied by the client. An unassigned manager receives a clear assignment notice instead of company-wide dashboard data.

Active Department Managers can use `GET /api/chat/managers` to browse the Manager Directory and start direct chats across departments. Manager-only groups are marked in the existing Conversation model and accept only active Department Managers; REST and Socket.IO actions validate membership. The regular employee contact list and same-department chat rules are unchanged. HR Manager and Super Admin retain their existing cross-department chat permissions.

Meetings are visible to HR/Super Admin users and to the organizer and invitees. Department managers can schedule meetings with active employees in their managed departments; only the organizer, HR, or Super Admin can edit, cancel, or complete a meeting. Invitees receive in-app notifications when meetings are scheduled, updated, or cancelled.

The employee response from `GET /api/dashboard` contains only the authenticated employee's profile, attendance and leave summaries, department teammates, task summaries, the next five meetings they are invited to, and recent notifications. Full meeting records are available through the role-scoped `/api/meetings` endpoints.
