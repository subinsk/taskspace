# TaskSpace Flow-Wise Audit — Principal Engineer / CTO

**Purpose:** End-to-end audit of user and system flows from first touch (login/signup) through tab management and multi-device sync. Use this index to navigate flow-by-flow for security, correctness, and operational review.

**Audience:** Principal Engineer, CTO, Security / QA leads  
**Date:** 2026-02-01  
**Scope:** Website, Extension, Backend — all entry points and data paths

---

## Flow Map (User Journey)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. LANDING & AUTH                                                             │
│    Visit site → Login/Signup (email or Google) → Callback → /app               │
├─────────────────────────────────────────────────────────────────────────────┤
│ 2. EXTENSION & TOKEN                                                          │
│    Install extension → Open /app → Token handoff (website → extension)        │
├─────────────────────────────────────────────────────────────────────────────┤
│ 3. WORKSPACES & GROUPS                                                        │
│    Create workspace → Create group → Select group (active context)            │
├─────────────────────────────────────────────────────────────────────────────┤
│ 4. TABS (ADD / UPDATE / DELETE)                                               │
│    New tab in browser → Extension tracks → Sync to backend                    │
│    Website: add tab to group, update title/url, delete tab                   │
├─────────────────────────────────────────────────────────────────────────────┤
│ 5. GROUP FOCUS & TAB REOPEN                                                  │
│    User clicks group in sidebar → Extension closes non-group tabs →           │
│    Reopens group’s tabs → Active group = where new tabs go                     │
├─────────────────────────────────────────────────────────────────────────────┤
│ 6. MULTI-DEVICE SYNC                                                          │
│    Extension init: pull delta → Push pending mutations → Periodic sync       │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Flow Documents (Detail)

| # | Flow | Document | Summary |
|---|------|----------|---------|
| 1 | **Auth (Login / Signup / Callback)** | [FLOW_01_AUTH.md](./FLOW_01_AUTH.md) | Website login/signup, Google OAuth, callback, middleware protection, token storage |
| 2 | **Extension Bootstrap & Token Handoff** | [FLOW_02_EXTENSION_AND_TOKEN.md](./FLOW_02_EXTENSION_AND_TOKEN.md) | Extension install/startup, website↔extension messaging, auth token handoff |
| 3 | **Workspaces & Groups** | [FLOW_03_WORKSPACES_AND_GROUPS.md](./FLOW_03_WORKSPACES_AND_GROUPS.md) | Create workspace/group, workspace tree, active context (last selected group) |
| 4 | **Tabs (Add / Update / Delete)** | [FLOW_04_TABS_AND_SYNC.md](./FLOW_04_TABS_AND_SYNC.md) | Tab creation in browser, extension tracking, sync mutate, website CRUD |
| 5 | **Group Focus & Tab Reopen** | [FLOW_05_GROUP_FOCUS_AND_REOPEN.md](./FLOW_05_GROUP_FOCUS_AND_REOPEN.md) | Focus group, close/reopen tabs, active group for new tabs |
| 6 | **Multi-Device Sync** | [FLOW_06_MULTI_DEVICE_AND_PULL.md](./FLOW_06_MULTI_DEVICE_AND_PULL.md) | Pull delta, push mutations, intent queue, adaptive polling |

---

## Cross-Cutting Concerns (Audit Checklist)

| Concern | Where to check |
|---------|-----------------|
| **Authentication** | Flow 1 (auth), Flow 2 (token handoff), Backend `authenticate` middleware |
| **Authorization** | Flow 3 (workspace/group ownership), Flow 4 (sync by user), Backend `req.user.id` |
| **Input validation / XSS** | Flow 1 (form inputs), Flow 4 (tab title/URL sanitization — extension + backend) |
| **Secrets / tokens** | Flow 1 (JWT, cookie), Flow 2 (token in `chrome.storage.local`, postMessage) |
| **Idempotency** | Flow 4, Flow 6 (intentId, processedIntents, version conflicts) |
| **Race conditions** | Flow 4 (storage write queue), Flow 5 (reopening phase flag) |
| **Error handling** | All flows — extension errorLogger, backend 4xx/5xx, website error states |
| **Observability** | Backend logs, extension errorLogger, no APM/telemetry yet |

---

## Quick Reference: Entry Points

| System | Entry point | First meaningful action |
|--------|-------------|--------------------------|
| **Website** | `/`, `/login`, `/signup` | Login/Signup → setAuth → redirect to `/app` |
| **Backend** | `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/google` | Issue JWT; all `/api/*` (except auth) require `Authorization: Bearer <token>` |
| **Extension** | `chrome.runtime.onInstalled`, `chrome.runtime.onStartup` | Migrations → SyncManager.init → tabTracker.init; icon click opens website |

---

## Related Docs

- [ARCHITECTURE_REVIEW.md](../ARCHITECTURE_REVIEW.md) — Issue-by-issue technical review
- [TESTING_GUIDE.md](../TESTING_GUIDE.md) — Validation tests
- [BEST_PRACTICES_AUDIT_INDEX.md](./BEST_PRACTICES_AUDIT_INDEX.md) — Best-practices audit

---

**Reviewed by:** Principal Engineer / CTO  
**Last updated:** 2026-02-01
