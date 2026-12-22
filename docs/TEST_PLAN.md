# TaskSpace test plan

What TaskSpace promises, how each promise is tested, and what still needs a person.

## The behaviour we test for

TaskSpace follows Workona's model:

1. A group **is** its open tabs. Open a tab and it is saved. Close it and it is removed.
2. Switching group swaps the tabs: the old group's tabs close and the new group's tabs open.
3. Closing a window, quitting Chrome or losing the network never loses tabs.
4. No duplicates, ever: not in the browser and not in the saved list.
5. Pinned tabs, TaskSpace itself and Chrome's internal pages are never touched or saved.
6. Tabs opened while no group is selected go to **Unsaved**.

## Test layers

| Layer | What it runs | Command |
|---|---|---|
| Extension | Real extension code against a simulated Chrome and server | `cd taskspace-extension && npm test -- --run` |
| API | Real Express app against a real Postgres | `cd taskspace-backend && npm test` |
| Browser | Real Chromium with the built extension, website, API and Postgres | `cd e2e && npm test` |

The browser tests compare two independent facts: which tabs Chromium says are open (`chrome.tabs.query`), and which
tabs the API says are saved.

### Setup

1. Use a **throwaway** Postgres database. The browser tests leave their test users behind.
2. API tests: set `DATABASE_URL` (or `DB_*`), then run `npm run db:create-tables` once.
3. Browser tests: build the extension (`cd taskspace-extension && npm run build`), then in `e2e/` run
   `npm install && npx playwright install chromium`. The tests start both servers themselves and use the database
   `taskspace_e2e`, which must exist. Set `E2E_REUSE=1` to use servers that are already running.
4. `npm run test:headed` shows the browser while it runs.

## Browser tests

### Accounts
| ID | Check |
|---|---|
| AUTH-1 | Signing up lands in a group that already records tabs |
| AUTH-2 | Login works; a wrong password shows an error |
| AUTH-3 | The app redirects to login when signed out |
| AUTH-4 | After signing out, the extension stops saving tabs |

### Recording tabs
| ID | Check |
|---|---|
| TAB-1 | Tabs opened in a group are saved once, in order |
| TAB-2 | Navigating updates the saved address and title |
| TAB-3 | Closing a tab removes it |
| TAB-4 | TaskSpace itself is never saved |
| TAB-5 | With no group selected, new tabs go to Unsaved |

### Switching
| ID | Check |
|---|---|
| SWITCH-1 | Switching swaps the open tabs and keeps both groups saved |
| SWITCH-2 | Tabs opened just before a switch are not lost |
| SWITCH-3 | Rapid switching ends in the last group without duplicates |
| SWITCH-4 | Reloading the app does not duplicate tabs |
| SWITCH-5 | A group created in the app works immediately |
| SWITCH-6 | Switching between spaces swaps tabs too |
| SWITCH-7 | Pinned tabs stay open |

### Nothing gets lost
| ID | Check |
|---|---|
| PERSIST-1 | Recording survives Chrome stopping the extension's service worker |
| PERSIST-2 | Closing a window keeps its tabs saved |
| PERSIST-3 | Restarting the browser restores the last group (the startup event is simulated, see M-1) |
| PERSIST-4 | With "Continue where you left off", the tabs Chrome reopens itself are not duplicated (startup event simulated) |

### Several computers
| ID | Check |
|---|---|
| DEVICE-1 | A second computer gets the same tabs, and changes travel both ways without duplicates |

### Managing from the app
| ID | Check |
|---|---|
| MANAGE-1 | Opening a saved link opens it once |
| MANAGE-2 | Removing a tab in the app closes it in the browser |
| MANAGE-3 | Alphabetical sorting is saved |
| MANAGE-4 | Close duplicates keeps one of each |
| MANAGE-5 | Close all closes the tabs |
| MANAGE-6 | Suspend all frees the tabs' memory and keeps them recorded |
| MANAGE-7 | Reload all reloads the tabs |
| MANAGE-8 | A tab can move to another group |
| MANAGE-9 | Deleting a group closes its tabs and leaves the page |
| MANAGE-10 | The dashboard lists spaces and can create one |
| MANAGE-11 | New browser tabs appear in the app without a refresh |
| MANAGE-12 | Tabs can move to another space |

### Security
| ID | Check |
|---|---|
| SEC-1 | Other websites cannot read or control tabs through the extension |
| SEC-2 | The extension icon focuses the open app instead of opening a second one |

## Covered below the browser

These are too slow or too hard to trigger in a real browser.

- **Extension** ([tabs.test.ts](../taskspace-extension/tests/integration/tabs.test.ts)): offline, expired login, rate
  limit and server errors; a request whose answer never arrives; edits from two devices; tabs deleted on another
  device; pages that refuse to close; several windows; switching accounts.
- **API** ([workspaces.test.ts](../taskspace-backend/tests/api/workspaces.test.ts),
  [health.test.ts](../taskspace-backend/tests/api/health.test.ts)): resent changes apply once, version conflicts,
  ordering, invalid data, password-guessing limit, and that one user can never read or change another user's data.

## Manual checks before a release

| ID | Steps | Expected |
|---|---|---|
| M-1 | Load the packaged extension in normal Chrome, open 3 tabs in a group, quit Chrome, start it again | The group's 3 tabs are open, once each. Repeat with "Continue where you left off" switched on |
| M-2 | Sign in with Google on the live site | You land in the app and new tabs are saved. An email that already has a password is refused, with a message |
| M-3 | Install a production build (see [DEPLOYMENT.md](DEPLOYMENT.md)), then browse in a group on the live site | Tabs appear in the app |
| M-4 | Type into a form on a page that asks "Leave site?", then switch group and choose to stay | The page stays open, and is still saved in its original group |

## Release checklist

- [ ] All three automated layers pass
- [ ] `npm audit --omit=dev` is clean in all three apps
- [ ] Manual checks M-1 to M-4 are done on the build that will be shipped
