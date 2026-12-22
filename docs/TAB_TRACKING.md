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
| `tabControl.ts` | Saved → browser: switch group, open, close |
| `auth.ts` | Sign-in, sign-out, change of account |
| `sync/intentQueue.ts` | Changes waiting to be sent, kept on disk |
| `sync/syncManager.ts` | Sends changes and fetches the server's copy |

## Rules worth knowing before changing this code

- **One thing at a time.** Tab events and group switches run through a single queue, `exclusive()`. Never call it from
  inside itself: it would wait forever.
- **Tabs we close are set aside first**, so their closing is not mistaken for the user removing them.
- **A closing window is not a deletion.** Only closing a single tab removes it.
- **Reconnect before saving.** A tab that matches a saved entry which is not open is linked to it, not saved again.
- **Syncing fetches everything** rather than only what changed, because deletions leave no trace to fetch.

## Several computers

Both computers record to the same group. A change made on one is shown in the app on the other within about 10 seconds.
Its browser tabs change the next time you switch to that group, so tabs never open or close while you are working.

## When the server does not accept a change

| Answer | What the extension does |
|---|---|
| Offline, 401, 429, 5xx | Keeps the change and tries again later |
| 409 with a newer version | Applies the change on top of the newer version |
| Any other 4xx | Drops the change, because it can never succeed |

The API must therefore answer 4xx, not 5xx, to a change that can never succeed. Otherwise it blocks everything queued
behind it.
