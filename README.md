# Shree Sharada Platform

A student information and academic management app with four roles — student,
guardian, teacher and administrator — built on the existing Shree Sharada
design language. SQLite holds the data, Express serves the API and the portal,
and every rule is enforced on the server.

The original eight prototype screens (splash, onboarding, authentication,
student dashboard, timetable, attendance, homework, AI assistant) are unchanged
and still reachable; the live application lives under `/portal`.

## Run

```bash
cd stitch_school_hub_ai_platform
npm install
npm start
```

Open <http://localhost:3000>. The database is created and seeded automatically
on first start (50 students, 10 teachers, guardians, timetable, attendance,
grades, feedback, announcements and a pending approval queue).

Set a different port with `PORT=4000 npm start`. Point at another database file
with `DB_FILE=data/other.db npm start`.

## Demo accounts

| Role | Sign in with | Password |
|---|---|---|
| Admin | `admin@oakridge.edu` | `Admin@12345` |
| Teacher | `T-1001` | `Teacher@12345` |
| Student | `OAK-2026-0001` | `Student@12345` (pre-activated on this instance) |
| Guardian | student registration number | the student's password |

Any other student (`OAK-2026-0002` onward) starts unregistered: they must pass
registration-number + registered-mobile verification before they can set a
password. Delete `data/` to return every account to that state.

The sign-in screen pre-fills the matching demo account whenever you switch role
tab, so you can press **Sign In** straight away.

Teacher `T-1009`
and `T-1010` are the seeded pending approvals; approving one lets that teacher
verify their email again and create a password.

### Demo data conventions

- Registration numbers: `OAK-2026-0001` … `OAK-2026-0050`
- Admission numbers: `ADM-2026-0001` … `ADM-2026-0050`
- Student mobile: `9800000001` … `9800000050`
- Guardian mobile: `9700000001` … `9700000050`
- Teacher IDs: `T-1001` … `T-1010` (emails are `first.last@oakridge.edu`)

## Delivery credentials (OTP)

Codes are real, single-use and time-limited. Delivery is pluggable:

```bash
# SMS (student password reset)
SMS_PROVIDER=twilio
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=+1...

# Email (staff verification)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM=no-reply@oakridge.edu
```

Without those variables the message is written to the server console and to
`data/dev-otp.log` / `data/dev-mail.log` so the flow can be exercised locally.
The code is never returned in an HTTP response. With `NODE_ENV=production` an
unconfigured gateway fails the request instead of pretending to deliver.

Set `SESSION_SECRET` to a long random string in production (a random secret is
generated and stored in `data/.session-secret` otherwise). Set
`COOKIE_SECURE=1` behind HTTPS.

## Architecture

```
server.js              Express app, page protection, static files
db.js                  SQLite schema + 50-student demo seed (node:sqlite)
lib/security.js        sessions, CSRF, rate limits, signed tickets, OTP, audit
lib/sms.js             Twilio REST adapter + masked numbers
lib/mail.js            SMTP adapter for staff verification codes
lib/data.js            shared queries: attendance, grades, announcement scoping
routes/auth.js         signup, login, OTP recovery, teacher approval workflow
routes/me.js           profile, announcements, notifications, student overview
routes/teacher.js      assigned classes, roster, attendance, marks, feedback
routes/admin.js        students, teachers, approvals, announcements, reports
portal/                login, signup, recovery, dashboards, profile, news
assets/                shared loading animation + 404
tests/                 end-to-end API cases and DOM render smoke checks
```

### Database

`students`, `teachers`, `parents`, `admins`, `attendance`, `grades`,
`student_feedback`, `announcements`, `announcements_read`, `notifications`,
`timetable`, `teacher_assignments`, `teacher_signup_requests`,
`otp_verifications`, `login_sessions`, `audit_logs` — with primary keys,
uniqueness constraints, foreign keys and indexes. Passwords are bcrypt hashes;
OTP codes are stored as SHA-256 hashes and never in plain text.

### Security

- bcrypt password hashing (cost 12); passwords and OTPs are never returned.
- Server-side sessions (hashed random token in an `HttpOnly`, `SameSite=Lax`
  cookie) stored in `login_sessions`; logout revokes the row, so browser Back
  cannot restore a protected page.
- Double-submit CSRF token required on every non-GET API call.
- Rate limits on login, signup, OTP issue, OTP verification and resend.
- OTPs expire in 5 minutes, are single-use, allow 5 attempts and 3 resends.
- Signed, 10-minute, purpose-bound tickets gate password creation and reset.
- Role and ownership checks on every endpoint; guardians get a restricted
  read-only session bound to their linked student.
- Parameterised SQL everywhere; audit log for administrative actions.

## Tests

```bash
npm test                 # boots a throwaway DB, runs API cases + UI render checks
npm run test:api         # against an already-running server (default :3100)
npm run test:ui
npm run test:connectivity  # reachability/role-isolation audit against a running server
```

To capture real-browser screenshots of every dashboard (Chrome started with
`--remote-debugging-port=9222`), run `node tests/screenshots.js`; images are
written to `screenshots/`.

`tests/e2e.js` covers the 17 mandatory scenarios (registration validity,
duplicates, role isolation, password recovery, teacher approval and decline,
guardian scope, teacher class scope, admin management, announcement targeting,
session invalidation, direct API enforcement, rate limiting).
`tests/ui-smoke.js` renders each dashboard in a DOM harness with stubbed API
responses and asserts the shell and content appear without errors.

## Loading animation

`assets/loader.css` and `assets/loader.js` add a branded loading overlay to
every screen. It loads first in `<head>` — before Tailwind and the Google
Fonts — so no blank white screen is shown. It fades out once the page is ready
and fades back in when navigating between screens. Animations are disabled for
visitors who prefer reduced motion.
