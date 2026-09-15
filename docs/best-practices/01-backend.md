# Best Practices Audit — Backend (taskspace-backend)

**Date:** 2026-02-02  
**Scope:** Express app, API routes, auth, sync, DB, middleware

---

## 1. Structure & Layout

| Practice | Status | Notes |
|----------|--------|-------|
| Layered routing (routes → controllers → DB) | ✅ | `api/routes/*`, `api/controllers/*`, `data/` |
| Shared types for sync | ✅ | `shared/sync.ts` used by sync controller |
| Central app entry | ✅ | `app.ts` mounts routes, health, auth callback |
| Environment-based config | ✅ | `config/index.ts` validates required env on startup; exports typed `config` (port, jwtSecret, websiteUrl, google OAuth). Server and auth load config first. |

---

## 2. Security

| Practice | Status | Notes |
|----------|--------|-------|
| Helmet | ✅ | `app.use(helmet())` |
| CORS | ✅ | `cors({ origin: config.corsOrigin })` — production uses FRONTEND_ORIGIN or WEBSITE_URL; dev allows all |
| Rate limiting | ✅ | 500 req/15 min per IP on `/api` |
| JWT auth | ✅ | `authenticate` middleware; `Authorization: Bearer` |
| Input sanitization | ✅ | `sanitizeTitle`, `validateUrl` in syncController; blocks `javascript:`, `data:` |
| Mutate client check (CSRF-style) | ✅ | `requireMutateClient` requires `X-Client: TaskSpace-Extension` or `TaskSpace-Website` |
| No raw payload insertion | ✅ | All mutation payloads sanitized/validated |
| JWT_SECRET strong in prod | ✅ | Config throws on startup in production if JWT_SECRET is missing, `dev-secret`, or &lt; 32 chars. |

---

## 3. Sync & Data Integrity

| Practice | Status | Notes |
|----------|--------|-------|
| Idempotency | ✅ | `processedIntents` check by `intentId` |
| Optimistic lock | ✅ | Version check on UPDATE_TAB; 409 + conflict payload on mismatch |
| Transaction rollback | ✅ | `failMutation()` throws inside transaction → all-or-nothing |
| Foreign key validation | ✅ | Group/workspace existence and `user_id` checked before ADD_TAB |
| pullDelta | ✅ | Implemented; timestamp-based changes for multi-device |

---

## 4. Health & Observability

| Practice | Status | Notes |
|----------|--------|-------|
| Health endpoint | ✅ | `GET /health` runs `SELECT 1`, returns 200 + db status or 503 |
| Logging | ✅ | `morgan('dev')` for HTTP |
| Structured error responses | ✅ | 401/403/409 with JSON body |
| Request ID | ✅ | `requestId` middleware sets/generates `X-Request-Id`; morgan format includes `[:request-id]` for tracing |

---

## 5. Auth Callback Page

| Practice | Status | Notes |
|----------|--------|-------|
| Token not in URL | ✅ | One-time code flow: backend redirects with `?code=XXX`; website exchanges code via GET /api/v1/auth/exchange; token never in URL. Legacy `?token=&user=` still supported. |
| XSS in callback HTML | ✅ | Code exchange returns JSON; no token/user in URL. Backend never echoes unsanitized user input. |

---

## 6. Testing

| Practice | Status | Notes |
|----------|--------|-------|
| Health test | ✅ | `tests/api/health.test.ts` |
| Unit tests for sync logic | ✅ | `tests/sanitize.test.ts` — 14 tests for sanitizeTitle and validateUrl (shared/sanitize.ts); mutation branches still untested |

---

## Summary

- **Strengths:** Clear layering, auth, rate limit, sanitization, version conflicts, idempotency, health check, config module, CORS origin in prod, request ID, sanitizeTitle/validateUrl unit tests.
- **Optional / operational:** JWT_SECRET strong in production (env); auth callback token via cookie/one-time code (larger refactor); mutation-branch unit tests; a11y on website.
