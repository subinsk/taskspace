# Flow 4: Tabs (Add / Update / Delete) & Sync

> **Outdated in part.** The extension's tab tracking and sync were rewritten in December 2026. See [TAB_TRACKING.md](../TAB_TRACKING.md) for how they work now.

**Audit scope:** Tab creation in the browser, extension tracking, sync to backend (mutate), and website CRUD for tabs.  
**Principal Engineer / CTO audit checklist.**

---

## 4.1 Flow Overview

```
User opens new tab in browser (or updates tab title/URL)
    → Extension: chrome.tabs.onCreated / onUpdated
    → tabTracker: resolve activeGroupId → ADD_TAB or UPDATE_TAB mutation
    → SyncManager.handleLocalMutation(mutation) → intentQueue.add(mutation) → scheduleBroadcast (debounced)
    → setChromeTabMapping(chromeTabId, entityId) [write-queued]
    → Later: processQueue() → ApiClient.syncMutations(mutations) → POST /api/sync/mutate
    → Backend: handleMutations (idempotency by intentId, version check for UPDATE_TAB)
    → Extension: apply results, update lastSyncTimestamp, broadcast STATE_UPDATED

Website: add tab to group
    → POST /api/workspaces/:wid/groups/:gid/tabs { title, url, favicon }
    → Or extension sync sends ADD_TAB from another device / same device
```

---

## 4.2 Extension: Tab Created (New Tab in Browser)

| Step | File | Detail |
|------|------|--------|
| 1 | tabTracker.handleTabCreated | Requires `activeGroupId` and `tab.id`; skips if `isReopeningInProgress` or tab in `tabsBeingReopened` |
| 2 | Opener check | If opener is TaskSpace tab and URL is already set (link open), skip tracking to avoid duplicate |
| 3 | Validation | validateUrl(tab.url) — reject internal/empty; sanitizeTitle(tab.title) |
| 4 | Mutation | type: ADD_TAB, entityId: uuid, payload: id, chromeTabId, title, url, groupId, createdAt |
| 5 | SyncManager.handleLocalMutation | intentQueue.add(mutation) → scheduleBroadcast (100ms debounce) |
| 6 | Storage | setChromeTabMapping(chromeTabId, entityId) — serialized via mappingWriteQueue (race fix) |

**Note:** activeGroupId is set by website via TASKSPACE_SET_ACTIVE_GROUP (Flow 2/5). If no active group, new tab is not tracked.

---

## 4.3 Extension: Tab Updated (Title / URL / Favicon)

| Step | File | Detail |
|------|------|--------|
| 1 | tabTracker.handleTabUpdated | getChromeTabMap() → entityId for chromeTabId; if no mapping, return |
| 2 | Sanitize | sanitizeTitle(title), validateUrl(url) (or skip invalid) |
| 3 | Mutation | type: UPDATE_TAB, entityId: tabId, version: 1, payload: title, url, favIconUrl |
| 4 | SyncManager.handleLocalMutation | Same: intentQueue.add, scheduleBroadcast |

---

## 4.4 Extension: Tab Removed

| Step | File | Detail |
|------|------|--------|
| 1 | tabTracker.handleTabRemoved | getChromeTabMap() → entityId; if in intentionallyClosedTabs, remove mapping and skip mutation; else REMOVE_TAB mutation |
| 2 | handleLocalMutation | intentQueue.add(REMOVE_TAB), scheduleBroadcast |
| 3 | removeChromeTabMapping(chromeTabId) | Write-queued |

---

## 4.5 Intent Queue (Extension)

| Concern | Location | Detail |
|---------|----------|--------|
| Add | intentQueue.add | cleanup() first (drop old/failed intents); if pendingIntents.length >= MAX_QUEUE_SIZE (1000) throw |
| Cleanup | intentQueue.cleanup | Drop intents older than MAX_INTENT_AGE_MS (24h) or retries >= MAX_RETRIES (3) |
| Process | SyncManager.processQueue | getPending() → ApiClient.syncMutations(mutations) → apply results, mark intents, update lastSyncTimestamp |

---

## 4.6 Backend: POST /api/sync/mutate

| Step | File | Detail |
|------|------|--------|
| 1 | syncController.handleMutations | req.user.id; for each mutation in body.mutations |
| 2 | Idempotency | If mutation.intentId present, check processedIntents; if already processed, push success and continue |
| 3 | CREATE_WORKSPACE | insert workspaces (sanitizeTitle payload.title) |
| 4 | ADD_TAB | Validate groupId exists and belongs to user workspace; sanitize title/url; insert tabs |
| 5 | UPDATE_TAB | Select current tab; if current.version !== mutation.version → push conflict, continue; else update and increment version |
| 6 | REMOVE_TAB | Delete tab if belongs to user |
| 7 | Transaction | Single db.transaction; partial failure leaves earlier mutations applied (see ARCHITECTURE_REVIEW #9) |

**Input sanitization:** sanitizeTitle (control chars, max length); validateUrl (block javascript:, data:).

---

## 4.7 Sync Client (Extension → Backend)

| Method | File | Detail |
|--------|------|--------|
| getAuthHeaders | ApiClient | Token from chrome.storage.local |
| fetchWithRetry | ApiClient | 10s timeout, 3 retries, exponential backoff on 5xx |
| syncMutations | ApiClient | POST /sync/mutate with mutations; returns { results, timestamp } |
| pullDelta | ApiClient | GET /sync/pull?since=... (Flow 6) |

---

## 4.8 Website: Tab CRUD (REST)

- **Create tab:** POST `/api/workspaces/:workspaceId/groups/:groupId/tabs` (title, url, favicon).
- **Update tab:** PATCH `/api/workspaces/:workspaceId/tabs/:tabId` (group_id, title, url, favicon).
- **Delete tab:** DELETE `/api/workspaces/:workspaceId/tabs/:tabId`.

These are independent of extension sync; extension sync uses /api/sync/mutate. Both paths write to same tables (workspaces, groups, tabs).

---

## 4.9 State Broadcast (Extension → UI)

After handleLocalMutation, SyncManager schedules a broadcast (100ms debounce). When fired: getDerivedState() (structuredClone(serverState) + apply pending intents) → chrome.runtime.sendMessage({ type: STATE_UPDATED, payload: state }). Any tab or popup listening can update UI.

---

## 4.10 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | Race condition on mapping | Write queue for setChromeTabMapping/removeChromeTabMapping (fixed) |
| 2 | Reopen vs new tab | isReopeningInProgress and tabsBeingReopened skip ADD_TAB during reopen (Flow 5) |
| 3 | URL/title sanitization | Extension: validateUrl, sanitizeTitle; backend: sanitizeTitle, validateUrl |
| 4 | Version conflict (UPDATE_TAB) | Backend checks current.version === mutation.version; returns conflict on mismatch |
| 5 | Idempotency | processedIntents by intentId; duplicate intents return success without reapply |
| 6 | Queue limits | MAX_QUEUE_SIZE 1000; cleanup by age and retries |
| 7 | Network retry/timeout | fetchWithRetry 10s timeout, 3 retries, backoff on 5xx |
| 8 | Foreign key (ADD_TAB) | Backend validates group exists and belongs to user workspace |
| 9 | activeGroupId set before tabs | Website sets active group via TASKSPACE_SET_ACTIVE_GROUP; extension does not validate group exists locally (ARCHITECTURE_REVIEW #11 remaining) |

---

## 4.11 File Reference

| Layer | Files |
|-------|--------|
| **Extension** | `background/tabTracker.ts`, `background/sync/syncManager.ts`, `background/sync/intentQueue.ts`, `background/api/client.ts`, `shared/utils/sanitize.ts`, `shared/storage/index.ts` |
| **Backend** | `api/controllers/syncController.ts`, `api/routes/syncRoutes.ts`, `api/controllers/workspaceController.ts` (REST tabs), `shared/sync.ts` (types) |

---

**Document:** Flow 4 — Tabs & Sync  
**Last updated:** 2026-02-01
