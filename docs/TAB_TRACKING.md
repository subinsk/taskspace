# How tab tracking works

The website is the only interface. It talks to the extension with `window.postMessage`, through a content script that
only runs on the TaskSpace site. The extension's service worker does the work.

```
website ──postMessage──> content script ──> service worker ──> chrome.tabs
   └──────────── REST ────────────> API <──── /sync ─────┘
```

## Extension files

| File (`taskspace-extension/src/background`) | Job |
|---|---|
| `tabSession.ts` | The one map from Chrome tab id to saved tab id, plus the active group. Kept in `chrome.storage.session`, so it survives the service worker stopping |
| `tabTracker.ts` | Browser → saved: tab opened, navigated, closed |
| `tabControl.ts` | Saved → browser: switch group, open, hide, close |
| `hiddenTabs.ts` | The minimized window where the tabs of the other groups wait |
| `shortcuts.ts` | Keyboard shortcuts that work on every page. Keys are in `manifest.json` |
| `taskspaceTab.ts` | Finds or opens the TaskSpace tab, and takes it to a page |
| `auth.ts` | Sign-in, sign-out, change of account |
| `sync/intentQueue.ts` | Changes waiting to be sent, kept on disk |
| `sync/syncManager.ts` | Sends changes and fetches the server's copy |

## Rules worth knowing before changing this code

- **One thing at a time.** Tab events and group switches run through a single queue, `exclusive()`. Never call it from
  inside itself: it would wait forever.
- **A switch hides tabs, it does not close them.** They wait in one minimized window and stay linked to their saved tab,
  so a page comes back as it was left. If a hidden tab was changed on another computer, it loads the new address when it
  is shown. After a restart, or if someone closes that window, the tabs are opened again from what is saved.
- **Do not ask for the hidden window with `focused: false`.** On a Mac in full screen Chrome then shows it and switches to
  it, instead of minimizing it.
- **The hidden window never stays alone.** When the last window in sight closes, it closes too. Otherwise Chrome would
  seem closed while still running.
- **A group can have its own window** (`ownWindows`). New tabs there are saved to that group, and switching leaves it
  alone, until the window is closed.
- **Bring in first, hide after.** Chrome closes a window when its last tab leaves.
- **Tabs we close are set aside first**, so their closing is not mistaken for the user removing them.
- **A closing window is not a deletion.** Only closing a single tab removes it.
- **A switch takes a moment, and people keep working.** Tabs opened after it was asked for belong to the new group, and
  tabs closed meanwhile still count as removed.
- **Reconnect before saving.** A tab that matches a saved entry which is not open is linked to it, not saved again.
- **Syncing fetches everything** rather than only what changed, because deletions leave no trace to fetch. If nothing
  changed at all, nothing is fetched: see below.
- **Titles can wait.** Some pages change their title or icon all day. Once a page has loaded, such changes are gathered for
  20 seconds, or go along with the next change that matters.

## Asking without the database

The app looks for changes every 10 seconds, and the extension at every switch. Nearly always there are none, so the API
answers that from memory:

- It counts changes in memory ([changes.ts](../taskspace-backend/src/data/changes.ts)) and sends the count along with each
  answer, as its `ETag`. The browser keeps the answer and sends the count back the next time by itself. If it is still the
  same, the API replies "304, nothing new" and the browser uses the answer it kept. The app and the extension notice nothing.
- Every signed-in write counts as a change to the person's spaces. If they share any space, it counts for everyone who
  does. Only routes marked `changesOnly('tabs')` or `changesOnly('context')` never concern others. So a new route is safe
  without doing anything.
- Code that lets someone into a space must call `sharesSpaces()` for both sides.
- A route that answers this way is marked `unlessChanged(...)`. Name `'tabs'` or `'context'` if its answer depends on them.
- Code that writes during a `GET`, or outside a request, must call `changed()` itself, after the change is stored.
- Whether a sign-in is still valid is also remembered ([sessions.ts](../taskspace-backend/src/data/sessions.ts)).
- Changes made directly in the database are noticed after an hour at most, or after a restart of the API.

## Several computers

Both computers record to the same group. A change made on one is shown in the app on the other within about 10 seconds.
Its browser tabs change the next time you switch to that group, so tabs never change while you are working.

## Shared spaces

Groups, saved links and notes are shared. Tabs are not: each saved tab belongs to one person (`tabs.user_id`), and the API
only ever returns a person's own. So the extension needs no special handling. Two people can have the same group open with
different tabs, and closing one affects only the person who closed it.

When someone is removed from a space, their tabs there are deleted. Their browser closes them at the next group switch, as
with any tab that was deleted elsewhere.

## Tab history

Closing a tab removes it from the group, so the API first records what was open
([history.ts](../taskspace-backend/src/data/history.ts)). The first removal records the whole group. For an hour after
that, removed tabs that are not in the record yet are added to it. Every closed tab is therefore in some record, without
storing a full copy each time. The last 30 records per person and group are kept. Switching groups removes nothing, so it
records nothing.

Restoring adds the recorded tabs whose address is not in the group now. The app then asks the extension to show the group
again, which opens them.

## When the server does not accept a change

| Answer | What the extension does |
|---|---|
| Offline, 401, 429, 5xx | Keeps the change and tries again later |
| 409 with a newer version | Applies the change on top of the newer version |
| Any other 4xx | Drops the change, because it can never succeed |

The API must therefore answer 4xx, not 5xx, to a change that can never succeed. Otherwise it blocks everything queued
behind it.
