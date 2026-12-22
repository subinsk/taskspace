# Flow 6: Multi-Device Sync (Pull Delta & Push Mutations)

> **Outdated in part.** The extension's tab tracking and sync were rewritten in December 2026. See [TAB_TRACKING.md](../TAB_TRACKING.md) for how they work now.

**Audit scope:** Extension pulls server changes (pullDelta) and pushes local mutations (sync/mutate); adaptive polling and intent queue.  
**Principal Engineer / CTO audit checklist.**

---

## 6.1 Flow Overview

```
Extension init (onInstalled / onStartup)
    → SyncManager.init()
        → storageService.init()
        → pullChangesFromServer()  // GET /api/sync/pull?since=lastSyncTimestamp
        → processQueue()           // POST /api/sync/mutate with pending intents
        → startPeriodicSync()      // Adaptive: 30s idle, 5s normal, 2s backlog

Periodically (adaptive)
    → getPending() → if length > 0: processQueue()
    → processQueue: syncMutations(mutations) → backend handleMutations
    → On success: update serverState from results, remove processed intents, update lastSyncTimestamp
    → scheduleBroadcast (debounced)
```

---

## 6.2 Pull Delta (Extension → Backend)

| Step | Where | Detail |
|------|--------|--------|
| 1 | SyncManager.pullChangesFromServer | get local state; since = lastSyncTimestamp \|\| 0 |
| 2 | ApiClient.pullDelta(since) | GET `${API_BASE_URL}/sync/pull?since=${since}` with Bearer token (path aligned with backend). |
| 3 | Backend pullDelta | userId from token; query workspaces, groups, tabs (optionally filtered by updated_at > since); return { changes: { workspaces, groups, tabs }, timestamp } |
| 4 | Extension | Merge response.changes into local serverState; set lastSyncTimestamp = response.timestamp; saveLocalState |

**Note:** Backend may return full tree or delta by updated_at depending on implementation. Extension merges by id into serverState.

---

## 6.3 Backend: GET /api/sync/pull

| File | Behavior |
|------|----------|
| syncController.pullDelta | req.user.id; since = req.query.since (number); fetch user’s workspaces, groups, tabs (filter by updated_at if schema supports); respond { changes: { workspaces, groups, tabs }, timestamp: Date.now() } |

**Authorization:** Same authenticate middleware; user sees only own data.

---

## 6.4 Push Mutations (Extension → Backend)

| Step | Where | Detail |
|------|--------|--------|
| 1 | processQueue | intentQueue.getPending() → list of intents with mutations |
| 2 | ApiClient.syncMutations(mutations) | POST /api/sync/mutate { mutations } with fetchWithRetry (timeout, retries) |
| 3 | Backend handleMutations | Idempotency by intentId; version check for UPDATE_TAB; apply CREATE_WORKSPACE, ADD_TAB, UPDATE_TAB, REMOVE_TAB; return results + timestamp |
| 4 | Extension | For each result: update serverState (e.g. new version, new id); record processedIntent; remove from pending; set lastSyncTimestamp |
| 5 | Persist | saveLocalState; scheduleBroadcast |

---

## 6.5 Adaptive Periodic Sync

| Queue state | Interval | Location |
|-------------|----------|----------|
| 0 pending | 30s | startPeriodicSync → adaptiveSync |
| 1–10 pending | 5s | |
| >10 pending | 2s | |

Timer: setTimeout(adaptiveSync, interval). If processQueue throws, next run after 10s.

---

## 6.6 Local State (Extension)

| Field | Purpose |
|-------|---------|
| serverState | workspaces, groups, tabs from server (last known) |
| pendingIntents | intents not yet confirmed by server |
| lastSyncTimestamp | Used as `since` for next pullDelta |

getDerivedState() = structuredClone(serverState) + apply pendingIntents (optimistic UI).

---

## 6.7 Storage Init & Validation

storageService.init(): load from chrome.storage.local; validateState (shape: serverState, pendingIntents, lastSyncTimestamp). If invalid, reset to INITIAL_STATE and persist. Prevents crash on corrupted storage (ARCHITECTURE_REVIEW #18 fixed).

---

## 6.8 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | Pull before push on init | pullChangesFromServer() before processQueue() in init |
| 2 | Pull delta implementation | Backend returns changes (and optionally filtered by since); extension merges into serverState |
| 3 | updated_at on entities | Backend schema should have updated_at for delta semantics (sync controller uses it if present) |
| 4 | Idempotency on mutate | processedIntents by intentId; duplicate requests do not double-apply |
| 5 | Version conflicts | UPDATE_TAB checks version; returns conflict to client; client can retry or merge (ARCHITECTURE_REVIEW #4 fixed) |
| 6 | Adaptive polling | Reduces calls when idle; increases when backlog (ARCHITECTURE_REVIEW #16 fixed) |
| 7 | Network resilience | fetchWithRetry: timeout 10s, 3 retries, backoff on 5xx (ARCHITECTURE_REVIEW #10 fixed) |
| 8 | Queue limits & cleanup | MAX_QUEUE_SIZE 1000; cleanup by age and retries (ARCHITECTURE_REVIEW #3, #19 fixed) |

---

## 6.9 File Reference

| Layer | Files |
|-------|--------|
| **Extension** | `background/sync/syncManager.ts` (init, pullChangesFromServer, processQueue, startPeriodicSync), `background/sync/intentQueue.ts`, `background/api/client.ts` (pullDelta, syncMutations), `shared/storage/index.ts` |
| **Backend** | `api/controllers/syncController.ts` (handleMutations, pullDelta), `api/routes/syncRoutes.ts` |

---

**Document:** Flow 6 — Multi-Device Sync  
**Last updated:** 2026-02-01
