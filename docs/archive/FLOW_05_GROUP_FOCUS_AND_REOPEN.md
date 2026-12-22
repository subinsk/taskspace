# Flow 5: Group Focus & Tab Reopen

> **Outdated in part.** The extension's tab tracking and sync were rewritten in December 2026. See [TAB_TRACKING.md](../TAB_TRACKING.md) for how they work now.

**Audit scope:** User selects a group in the UI → extension closes tabs not in that group and reopens the group’s tabs; active group is where new browser tabs are assigned.  
**Principal Engineer / CTO audit checklist.**

---

## 5.1 Flow Overview

```
User on group page: /app/workspaces/:wid/groups/:gid
    → useNotifyExtensionActiveGroup(workspaceId, groupId) → saveActiveContext(workspaceId, groupId)
    → window.postMessage({ type: 'TASKSPACE_SET_ACTIVE_GROUP', groupId })
    → Content script → chrome.runtime.sendMessage({ type: FOCUS_GROUP, payload: { groupId } })
    → Background: tabControl.focusGroup(groupId)

focusGroup(groupId)
    → Get derived state (workspace tree from SyncManager)
    → Find group and its tabs; get current chrome tab map
    → Close chrome tabs that are not in this group’s tabs (and not TaskSpace tab)
    → startReopeningPhase() — BEFORE creating any tab
    → For each tab in group (sorted by createdAt/order): chrome.tabs.create({ url })
    → Update chromeTabId mapping and local state for each new tab
    → endReopeningPhase() in finally
    → Set activeGroupId = groupId (for new tabs)
    → focusGroup also tells tabTracker the new activeGroupId via message
```

---

## 5.2 Setting Active Group (Website → Extension)

| Step | Where | What |
|------|--------|------|
| 1 | useNotifyExtensionActiveGroup | When workspaceId + groupId are set (group page), targetGroupId = groupId; when on dashboard/neutral, targetGroupId = ungroupedGroupId |
| 2 | postMessage | type: TASKSPACE_SET_ACTIVE_GROUP, groupId |
| 3 | Content script | Forwards to background: MessageType.FOCUS_GROUP, payload: { groupId } |
| 4 | Background | tabControl.focusGroup(message.payload.groupId) |
| 5 | tabTracker | Listens for SET_ACTIVE_GROUP message; sets activeGroupId; optionally startReopeningPhase/endReopeningPhase are used inside tabControl |

---

## 5.3 focusGroup (tabControl) — Detail

| Phase | Action |
|-------|--------|
| 1. Resolve state | SyncManager.getDerivedState(); get current chrome tab map |
| 2. Find group & tabs | state.groups[groupId], tabs for this group; filter tabs with valid url (url && url !== '#') |
| 3. Tabs to close | Current window tabs that are in chrome tab map but whose entityId is not in this group’s tab list; exclude TaskSpace tab (origin check) |
| 4. Close tabs | For each tab to close: add to intentionallyClosedTabs; chrome.tabs.remove(id) |
| 5. Reopen | startReopeningPhase() **before** loop; for each tab in sorted list: chrome.tabs.create({ url, windowId, active: false }); update mapping + SyncManager.updateLocalTabField(tab.id, 'chromeTabId', newTab.id); endReopeningPhase() in **finally** |
| 6. Active group | tabTracker receives SET_ACTIVE_GROUP and sets activeGroupId so new tabs go to this group |

**Critical:** startReopeningPhase() is called before any chrome.tabs.create so that handleTabCreated does not treat reopened tabs as new user tabs (no duplicate ADD_TAB).

---

## 5.4 Tab Tracker: activeGroupId and Reopening Flags

| Variable | Purpose |
|----------|---------|
| activeGroupId | Where to assign new tabs (ADD_TAB payload.groupId) |
| isReopeningInProgress | When true, handleTabCreated skips all new tabs (reopened tabs not tracked as new) |
| tabsBeingReopened | Set of chrome tab IDs being reopened; handleTabCreated can skip if in set |
| intentionallyClosedTabs | Chrome tab IDs we closed for group switch; handleTabRemoved does not emit REMOVE_TAB for these |

---

## 5.5 Message Flow: SET_ACTIVE_GROUP (Extension Internal)

tabTracker.init() registers chrome.runtime.onMessage. When type is SET_ACTIVE_GROUP and payload.groupId is set, tabTracker sets activeGroupId = payload.groupId. When groupId is null/undefined, activeGroupId is cleared (or set to ungrouped). focusGroup in tabControl triggers this after it has closed/reopened tabs (and tabControl gets groupId from the message that invoked focusGroup).

---

## 5.6 Browser Startup (Extension)

On chrome.runtime.onStartup: after SyncManager.init and tabTracker.init, extension fetches getActiveContext() and getWorkspaceTree(activeContext.workspaceId), then opens group tabs for the last active group. This uses the **backend** active context (PUT by website when user opens a group), not the in-memory activeGroupId (which is set only when the user has the website open and content script sends SET_ACTIVE_GROUP).

---

## 5.7 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | Reopening phase before create | startReopeningPhase() before loop; endReopeningPhase() in finally (fixed) |
| 2 | No duplicate ADD_TAB for reopened tabs | handleTabCreated skips when isReopeningInProgress or tabsBeingReopened |
| 3 | Intentionally closed tabs | handleTabRemoved skips REMOVE_TAB for intentionallyClosedTabs |
| 4 | TaskSpace tab not closed | Excluded when computing tabs to close (origin check) |
| 5 | Mapping and local state on reopen | setChromeTabMapping + updateLocalTabField so UI and sync state have chromeTabId |
| 6 | Active group consistency | Website saves active context to backend; extension sets in-memory activeGroupId from message |

---

## 5.8 File Reference

| Layer | Files |
|-------|--------|
| **Extension** | `background/tabControl.ts`, `background/tabTracker.ts` (activeGroupId, startReopeningPhase, endReopeningPhase, message listener), `background/index.ts` (FOCUS_GROUP handler) |
| **Website** | `hooks/useNotifyExtensionActiveGroup.ts`, `contexts/ActiveContext.tsx` (saveActiveContext), `components/workspace/NestedGroupSidebar.tsx` (group navigation) |

---

**Document:** Flow 5 — Group Focus & Tab Reopen  
**Last updated:** 2026-02-01
