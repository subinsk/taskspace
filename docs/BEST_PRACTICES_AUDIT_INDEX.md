# TaskSpace Best Practices Audit — Index

**Purpose:** Audit the codebase for best practices by package and cross-cutting concerns. Use this index to navigate and track recommendations.

**Audience:** Developers, Tech Lead  
**Date:** 2026-02-02  
**Scope:** Backend, Extension, Website — structure, security, performance, errors, testing

---

## Document Map

| # | Document | Scope | Summary |
|---|----------|--------|---------|
| 1 | [01-backend.md](./best-practices/01-backend.md) | taskspace-backend | API design, auth, sync, health, DB, middleware |
| 2 | [02-extension.md](./best-practices/02-extension.md) | taskspace-extension | Background scripts, storage, sync, API client, state |
| 3 | [03-website.md](./best-practices/03-website.md) | taskspace-website | Next.js app, auth, components, API usage |
| 4 | [04-cross-cutting.md](./best-practices/04-cross-cutting.md) | All | Security, error handling, testing, observability |

---

## Quick Status (Post-Architecture Fix)

- **Backend:** Helmet, CORS (config.corsOrigin), rate limit, JWT auth, health check, sanitization, version conflicts, X-Client for mutate, **config module**, **request ID**, **sanitize unit tests**.
- **Extension:** Write queue, structuredClone, intent queue limits, errorLogger, telemetry, session token, fetchWithRetry.
- **Website:** Middleware auth, cookie-based, redirects, **X-Client header**, **Secure cookie when HTTPS**.
- **Cross-cutting:** See [ARCHITECTURE_REVIEW.md](../ARCHITECTURE_REVIEW.md) for 27 issues and resolution status.

---

## Implemented in This Pass (Best Practices)

| # | Item | Where |
|---|------|--------|
| 1 | Backend config module (validated env, typed config) | `taskspace-backend/src/config/index.ts` |
| 2 | Request ID middleware + morgan | `taskspace-backend/src/api/middleware/requestId.ts`, `app.ts` |
| 3 | CORS origin in production (FRONTEND_ORIGIN / WEBSITE_URL) | `config/index.ts`, `app.ts` |
| 4 | Website X-Client: TaskSpace-Website | `taskspace-website/src/lib/api.ts` |
| 5 | Backend sanitizeTitle/validateUrl unit tests + shared module | `taskspace-backend/src/shared/sanitize.ts`, `tests/sanitize.test.ts` |
| 6 | Auth cookie Secure when HTTPS | `taskspace-website/src/lib/auth.ts` |

**Doc cleanup:** Removed `FIXES_APPLIED.md` and `taskspace-extension/LOCAL_TESTING.md` (content merged into TESTING_GUIDE); updated ARCHITECTURE_REVIEW and FLOW_AUDIT_INDEX references.

**Completed in "complete all" pass:** JWT_SECRET strong check (config); auth callback one-time code flow (no token in URL); sync/mutate route guard tests + auth exchange test; website a11y (modals + form labels + aria); error reporting hook (lib/reportError.ts, Sentry-ready).

---

## Related Docs

- [ARCHITECTURE_REVIEW.md](../ARCHITECTURE_REVIEW.md) — Issue-by-issue technical review (all items addressed)
- [TESTING_GUIDE.md](../TESTING_GUIDE.md) — Validation and regression tests
- [docs/FLOW_AUDIT_INDEX.md](./FLOW_AUDIT_INDEX.md) — Flow-wise audit (auth → sync)

---

**Last updated:** 2026-02-02
