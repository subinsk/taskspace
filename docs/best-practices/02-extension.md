# Best Practices Audit — Extension (taskspace-extension)

**Date:** 2026-02-02  
**Scope:** Background scripts, storage, sync, API client, state management

---

## 1. Structure & Layout

| Practice | Status | Notes |
|----------|--------|-------|
| Shared code in `shared/` | ✅ | `constants`, `models/types`, `storage`, `utils/sanitize`, `domainIndex`, `errorLogger`, `telemetry` |
| Background entry | ✅ | `background/index.ts` wires migrations, SyncManager, tabTracker, tabControl |
| Separation of concerns | ✅ | tabTracker (track), tabControl (focus/reopen), syncManager (sync), intentQueue (queue) |

---

## 2. State & Storage

| Practice | Status | Notes |
|----------|--------|-------|
| Write queue for mapping | ✅ | Serialized read-modify-write for chromeTabId → tabId (avoids race) |
| Debounced persist | ✅ | Configurable DEBOUNCE_MS; priority write bypasses debounce for intents |
| Schema versioning | ✅ | `CURRENT_SCHEMA_VERSION`, `migrate()` on init |
| Validate on load | ✅ | `validateState()`; reset to INITIAL_STATE if invalid |
| Encapsulated tab state | ✅ | `TabTrackerState` class in `tabTrackerState.ts`; no global singletons for active group/reopening |

---

## 3. Sync & Network

| Practice | Status | Notes |
|----------|--------|-------|
| Timeout & retry | ✅ | `fetchWithRetry` 10s timeout, 3 retries, exponential backoff |
| Intent queue limits | ✅ | MAX_RETRIES, MAX_QUEUE_AGE, MAX_QUEUE_SIZE=1000; cleanup on add |
| Adaptive polling | ✅ | Interval varies (e.g. 30s idle, 2s when backlog) |
| structuredClone for derived state | ✅ | No JSON.parse(JSON.stringify) for serverState copy |
| Broadcast debounce | ✅ | scheduleBroadcast (e.g. 100ms) to avoid storm of messages |

---

## 4. Security & Sanitization

| Practice | Status | Notes |
|----------|--------|-------|
| Token storage | ✅ | Prefer `chrome.storage.session` when available; fallback local |
| Input sanitization | ✅ | `sanitize.ts` (escapeHtml, validateUrl, sanitizeTitle); used before sending and for display |
| X-Client header | ✅ | ApiClient sends allowed client id for mutate (backend enforces) |

---

## 5. Error Handling & Observability

| Practice | Status | Notes |
|----------|--------|-------|
| Central error logger | ✅ | `errorLogger`; `.catch()` replaced with `errorLogger.log()` in critical paths |
| Telemetry | ✅ | In-memory `telemetry.track()`, getRecent(), getCounts() |
| No silent catch | ✅ | Failures logged; no bare `.catch(() => {})` in hot paths |

---

## 6. Tab Control & Reopen

| Practice | Status | Notes |
|----------|--------|-------|
| Reopening phase flag | ✅ | Set before any async work in focusGroup; cleared in finally |
| Tabs-by-group index | ✅ | `buildTabsByGroupIndex` (or equivalent) for O(1) group lookup in focusGroup |

---

## 7. Testing

| Practice | Status | Notes |
|----------|--------|-------|
| Sanitize unit tests | ✅ | `sanitize.test.ts` for escapeHtml, validateUrl, etc. |
| Domain/hierarchy tests | ✅ | `domain/hierarchy.test.ts` |
| Integration tests | ✅ | `integration/` for domain-index, tabTrackerState, intent-queue-flow, telemetry |

---

## Summary

- **Strengths:** Write queue, schema migration, validation, retry/timeout, intent limits, errorLogger, telemetry, session token, sanitization, reopening phase, broadcast debounce.
- **Improve:** Expand integration coverage (multi-device, offline→online, scale); optional Sentry for error reporting.
