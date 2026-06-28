# JDB Brothers — website + enquiry backend

The marketing site plus a small Node/Express backend that powers the
"Book a free chat" form: it validates submissions, blocks obvious spam,
saves every lead, emails the JDB Brothers inbox, and sends the enquirer a
confirmation.

## Requirements
- Node.js 18 or newer

## Quick start
```bash
npm install
npm start
```
Then open http://localhost:3000

That's it — the site works straight away. **With no email configured, every
enquiry is still saved** to `data/leads.ndjson` and printed to the console, so
you can test the form end to end before adding credentials.

## Turning on email
1. Copy `.env.example` to `.env`.
2. Fill in the SMTP settings. For Gmail:
   - Turn on 2-Step Verification on the Google account.
   - Create an **App Password** (Google Account → Security → App passwords).
   - Use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`,
     `SMTP_USER=jdbbrothers7@gmail.com`, and paste the App Password as `SMTP_PASS`.
   - With Gmail, `MAIL_FROM` must be that same Gmail address.
3. Restart with `npm start`. On boot you'll see `[mail] SMTP transport ready`.

When a valid enquiry comes in:
- **jdbbrothers7@gmail.com** gets a notification (reply goes straight to the enquirer).
- The enquirer gets a friendly confirmation email.

## Where leads go
Every genuine submission is appended to `data/leads.ndjson`, one JSON object
per line, e.g.:
```json
{"id":"…","receivedAt":"2026-…","name":"…","business":"…","email":"…","goal":"…","ip":"…","userAgent":"…"}
```
This file is the source of truth even if email delivery fails, so it's worth
keeping an eye on it. (It's git-ignored by default.)

## Spam protection
- **Honeypot** — a hidden `company` field. Humans never fill it; bots that do
  are silently dropped.
- **Rate limiting** — max 5 submissions per IP every 10 minutes.

## Endpoints
| Method | Path           | Purpose                                  |
|--------|----------------|------------------------------------------|
| GET    | `/`            | The website (static)                     |
| GET    | `/api/health`  | Health check → `{ "ok": true }`          |
| POST   | `/api/enquiry` | Form submissions (JSON)                  |

`POST /api/enquiry` body:
```json
{ "name": "Sam", "business": "Sam's Cafe", "email": "sam@example.com", "goal": "..." }
```
Returns `{ "ok": true }` on success, or `400` with a `fields` object describing
any validation problems.

## Deploying
- Set the env vars from `.env.example` in your host's dashboard.
- If you run behind a proxy/load balancer (Render, Heroku, Nginx, …), set
  `TRUST_PROXY=1` so rate limiting sees the real client IP.
- Start command: `npm start` (honours the `PORT` env var).
