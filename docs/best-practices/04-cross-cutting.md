# Best Practices Audit — Cross-Cutting Concerns

**Date:** 2026-02-02  
**Scope:** Security, error handling, testing, observability across Backend, Extension, Website

---

## 1. Security

| Concern | Backend | Extension | Website |
|---------|---------|-----------|---------|
| Auth | JWT via Bearer; authenticate middleware | Token in session/local storage; ApiClient getToken | Cookie-based; middleware |
| Input sanitization | sanitizeTitle, validateUrl; no raw insert | sanitize.ts (escapeHtml, validateUrl, sanitizeTitle) | Rely on backend + extension; avoid dangerouslySetInnerHTML with user content |
| CSRF-style | requireMutateClient (X-Client) | Sends X-Client | Should send X-Client on mutate |
| Secrets | Env vars (JWT_SECRET, DB); not in repo | No API keys in code; token from auth flow | No secrets in client |
| XSS | Sanitize before store; validateUrl blocks javascript:/data: | Sanitize before send and before render | Sanitize/escape if rendering user data in HTML |

**Done:** Auth callback uses one-time code (no token in URL); website sends X-Client; cookie Secure when HTTPS.

---

## 2. Error Handling

| Concern | Practice |
|---------|----------|
| Backend | 4xx/5xx JSON; transaction rollback on sync failure; morgan for requests |
| Extension | errorLogger; no silent `.catch()` in critical paths; log and optionally report |
| Website | Handle API errors in UI; redirect on 401; **reportError** (lib/reportError.ts) for 5xx/network; Sentry-ready. |
| Consistency | Same error shape (e.g. `{ error: string }`) for API responses |

**Done:** Backend request ID; website reportError hook (can swap to Sentry).

---

## 3. Testing

| Layer | Current | Recommendation |
|-------|---------|----------------|
| Backend | Health test; some sync logic untested | Unit tests for sanitizeTitle/validateUrl and mutation branches; integration test for sync flow |
| Extension | Sanitize tests; domain/hierarchy; integration (domain-index, tabTrackerState, intent-queue, telemetry) | Expand integration: offline→online, multi-tab, large queue |
| Website | — | E2E or component tests for critical flows (login, workspace create, tab list) |
| Shared | — | Contract tests for API (sync payload shape, error codes) |

---

## 4. Observability

| Concern | Current | Recommendation |
|---------|---------|----------------|
| Backend | morgan, /health with DB | Request ID; optional APM or structured logs (JSON) |
| Extension | errorLogger (in-memory), telemetry (in-memory) | Optional: send anonymized telemetry; Sentry for errors |
| Website | — | Optional: client-side error boundary and reporting |
| Alerts | — | Monitor /health (e.g. 503); queue depth and sync failure rate if exposed |

---

## 5. Performance

| Concern | Practice |
|---------|----------|
| Backend | Rate limit; indexed DB lookups; transaction batching for sync |
| Extension | Debounced persist and broadcast; adaptive sync interval; tabs-by-group index |
| Website | SWR for caching; avoid unnecessary re-renders (e.g. context scope) |

---

## 6. Documentation

| Doc | Purpose |
|-----|---------|
| ARCHITECTURE_REVIEW.md | Issues and resolution status |
| TESTING_GUIDE.md | Manual and regression test steps |
| docs/FLOW_AUDIT_INDEX.md | Flow-wise audit (auth → sync) |
| docs/BEST_PRACTICES_AUDIT_INDEX.md | This audit index |
| docs/best-practices/*.md | Per-package and cross-cutting best practices |

---

## Summary

- **Security:** Auth and sanitization are in place; harden cookie and token handling; verify X-Client from website.
- **Errors:** Centralized in extension; consistent API errors; add request ID and optional Sentry.
- **Testing:** Backend and extension have baseline tests; add sync unit tests and optional E2E for website.
- **Observability:** Health + logs + in-memory telemetry/errorLogger; optional APM and error reporting.
