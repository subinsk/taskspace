# Flow 2: Extension Bootstrap & Token Handoff

> **Outdated in part.** The extension's tab tracking and sync were rewritten in December 2026. See [TAB_TRACKING.md](../TAB_TRACKING.md) for how they work now.

**Audit scope:** Extension lifecycle, website↔extension communication, auth token handoff so the extension can call the API.  
**Principal Engineer / CTO audit checklist.**

---

## 2.1 Flow Overview

```
Extension installed / updated
    → chrome.runtime.onInstalled → MigrationManager.run → SyncManager.init → tabTracker.init

User opens website /app
    → ActiveContext: postMessage({ type: 'TASKSPACE_SET_AUTH_TOKEN', token, user })
    → Content script (on TaskSpace origin) receives → chrome.storage.local.set(AUTH_TOKEN, token)

Extension icon click
    → chrome.action.onClicked → focus or create pinned tab → url = website (e.g. localhost:3000/login)

Browser startup
    → chrome.runtime.onStartup → SyncManager.init, tabTracker.init → focus/create TaskSpace tab
    → Optional: getActiveContext → getWorkspaceTree → open group tabs
```

---

## 2.2 Extension Bootstrap (Service Worker)

| Event | File | Actions |
|-------|------|--------|
| **First run / wake** | `taskspace-extension/src/background/index.ts` | `tabTracker.init()` (listeners for tabs) |
| **onInstalled** | `background/index.ts` | `MigrationManager.run(reason, previousVersion)` → `SyncManager.getInstance().init()` → `tabTracker.init()` |
| **onStartup** | `background/index.ts` | `SyncManager.init()`, `tabTracker.init()`, then focus or create pinned TaskSpace tab; optionally fetch active context and open group tabs |

**SyncManager.init():** `storageService.init()` → `pullChangesFromServer()` → `processQueue()` → `startPeriodicSync()` (adaptive).

---

## 2.3 Token Handoff (Website → Extension)

| Step | Where | What |
|------|--------|------|
| 1 | Website: user on `/app` | `ActiveContext.tsx` useEffect: `getToken()`, `getUser()` → `window.postMessage({ type: 'TASKSPACE_SET_AUTH_TOKEN', token, user }, '*')` |
| 2 | Extension: content script on same origin | `content/index.ts` listens for `TASKSPACE_SET_AUTH_TOKEN` → `chrome.storage.local.set({ [AUTH_TOKEN]: token, user })` |
| 3 | Extension: API calls | `ApiClient.getToken()` reads from `chrome.storage.local.get(CONFIG.STORAGE_KEYS.AUTH_TOKEN)` |

**Constraint:** Content script runs only on origins allowed in manifest (e.g. website origin). Token is sent over postMessage (same window); storage is extension local.

---

## 2.4 Website ↔ Extension Messaging (Content Script Bridge)

Content script runs in the **web page** context (TaskSpace website). It forwards messages to the **background** via `chrome.runtime.sendMessage`.

| Message from page | Content script → Background | Purpose |
|--------------------|----------------------------|---------|
| `GET_TASKSPACE_EXTENSION_ID` | — | Reply `TASKSPACE_EXTENSION_READY` with `extensionId` |
| `TASKSPACE_SET_AUTH_TOKEN` | — | Store token (and user) in chrome.storage.local |
| `TASKSPACE_SET_ACTIVE_GROUP` | MessageType.FOCUS_GROUP | Set active group for new tabs |
| `TASKSPACE_OPEN_OR_FOCUS_TAB` | MessageType.OPEN_OR_FOCUS_TAB | Open URL or focus existing tab |
| `TASKSPACE_GET_OPEN_TABS` | MessageType.GET_OPEN_TABS | List open tabs |
| `TASKSPACE_CLOSE_TAB`, etc. | Same-named message types | Tab operations |

**Extension ID:** Page uses `getExtensionId()` (lib/extension.ts): wait for `TASKSPACE_EXTENSION_READY` or global `__TASKSPACE_EXTENSION_ID__` (set by content script); timeout 2s.

---

## 2.5 Extension Detection (Website)

| Where | How |
|-------|-----|
| **Login page** | `extensionAPI.isInstalled()`; if false after 500ms → redirect to `/?install=true` |
| **App dashboard** | Same check every 5s; shows “Extension is installed and active” or “Not Detected” |
| **isInstalled** | Get extension ID → `chrome.runtime.sendMessage(extensionId, { type: 'PING' })` → success if response.ok |

---

## 2.6 Auth Token Storage (Extension)

| Location | Key | Risk |
|----------|-----|------|
| `chrome.storage.local` | CONFIG.STORAGE_KEYS.AUTH_TOKEN (e.g. `auth_token`) | Token in plain text; any extension with storage permission could read (see ARCHITECTURE_REVIEW #21) |

No encryption; no `chrome.storage.session` usage yet.

---

## 2.7 Context Invalidation (Extension Reload)

When the extension is reloaded, the content script’s connection to the background can break. Content script:

- Uses `checkExtensionContext()` (try `chrome.runtime.id`).
- On failure: sets `isContextInvalidated`, posts `TASKSPACE_EXTENSION_CONTEXT_INVALIDATED` to the page.
- Website (ActiveContext) shows “Extension Reloaded — Please refresh this page” and a Refresh button.

---

## 2.8 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | Token only sent to same-origin page | postMessage is same window; content script only on allowed origins (manifest) |
| 2 | postMessage target origin | Currently `'*'`; consider specific origin in production |
| 3 | Token at rest in extension | Plain in chrome.storage.local; see ARCHITECTURE_REVIEW #21 (encryption/session) |
| 4 | Migrations before sync | MigrationManager.run before SyncManager.init |
| 5 | Sync init: pull before push | pullChangesFromServer() before processQueue() |
| 6 | Extension ID exposure | Only to same page via postMessage; not sent to backend |
| 7 | Reload handling | Context invalidation + user notification |

---

## 2.9 File Reference

| Layer | Files |
|-------|--------|
| **Extension** | `background/index.ts`, `content/index.ts`, `shared/constants.ts` (AUTH_TOKEN key), `background/api/client.ts` (getToken) |
| **Website** | `contexts/ActiveContext.tsx`, `lib/extension.ts`, `app/login/page.tsx`, `app/app/page.tsx` |

---

**Document:** Flow 2 — Extension Bootstrap & Token Handoff  
**Last updated:** 2026-02-01
