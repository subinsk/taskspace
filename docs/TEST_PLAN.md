# TaskSpace test plan

What TaskSpace promises, how each promise is tested, and what still needs a person.

## The behaviour we test for

TaskSpace follows Workona's model:

1. A group **is** its open tabs. Open a tab and it is saved. Close it and it is removed.
2. Switching group swaps the tabs: the old group's tabs are hidden and the new group's tabs come back as they were left.
3. Closing a window, quitting Chrome or losing the network never loses tabs.
4. No duplicates, ever: not in the browser and not in the saved list.
5. Pinned tabs, TaskSpace itself and Chrome's internal pages are never touched or saved.
6. Tabs opened while no group is selected go to **Unsaved**.
7. In a shared space, links and notes belong to everyone, but **tabs are private**. Nobody sees another person's tabs, and
   closing yours never affects theirs.
8. A closed tab can be brought back from the group's history.
9. Only the owner can rename, delete or share a space, or delete its groups.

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
   `taskspace_e2e`, which must exist.
4. Emails sent during the browser tests go to a stand-in mail server that the tests start (`e2e/mail-catcher.mjs`), so
   nothing is delivered. To read them yourself, open `http://localhost:8025`.
5. Set `E2E_REUSE=1` to use servers that are already running. The API must then have been started with
   `SMTP_URL=smtp://localhost:2525`, `EMAIL_RATE_LIMIT_MAX=1000` and `RATE_LIMIT_MAX=100000`.
6. `npm run test:headed` shows the browser while it runs.
7. To test a live site, build the extension for it, then set `E2E_WEBSITE_URL` and `E2E_API_URL` (including `/api/v1`).
   Tests that read emails are left out. The normal request limits apply, so run a few files at a time, e.g.
   `npx playwright test tabs switching`. Each test signs up as `e2e-…@test.local`; delete those users afterwards.

## Browser tests

### Accounts
| ID | Check |
|---|---|
| AUTH-1 | Signing up lands in a group that already records tabs |
| AUTH-2 | Login works; a wrong password shows an error |
| AUTH-3 | The app redirects to login when signed out |
| AUTH-4 | After signing out, the extension stops saving tabs |
| AUTH-5 | A forgotten password can be reset by email. The link works once, and the old password and old sign-ins stop working |
| AUTH-6 | The app asks to confirm the email address, can send the email again, and stops asking once confirmed |
| AUTH-7 | Returning from Google signs in only the tab that asked for it; a link made by someone else is refused |

### First install
| ID | Check |
|---|---|
| INSTALL-1 | Installing the extension takes a waiting TaskSpace page to sign-in, and then to the invitation the person came for (install event simulated) |
| INSTALL-2 | Without the extension, the login page asks for it and remembers the invitation |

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
| PERSIST-5 | Hidden tabs that Chrome reopens after a restart are hidden again, not duplicated (startup event simulated) |

### Hidden tabs, windows and shortcuts
| ID | Check |
|---|---|
| HIDE-1 | A page comes back exactly as it was left: not loaded again, same text and scroll position |
| HIDE-2 | Closing the last window in sight closes the hidden one too, and nothing is lost |
| HIDE-3 | A group can have its own window, and each window saves to its own group |
| KEYS-1 | The shortcut for the previous group works from any page, and shows the tab used last |
| KEYS-2 | The search shortcut offers the groups used last; Enter opens the first |
| KEYS-3 | A group can be put away, and new tabs then go to Unsaved |
| KEYS-4 | Shortcuts open TaskSpace when it is not open |
| KEYS-5 | Chrome accepts the suggested keys |

### Several computers
| ID | Check |
|---|---|
| DEVICE-1 | A second computer gets the same tabs, and changes travel both ways without duplicates |

### Asking without the database
| ID | Check |
|---|---|
| IDLE-1 | An open page finds out that nothing changed without the database |
| IDLE-2 | An open page still shows what another computer and another person change |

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
| MANAGE-13 | Closing selected tabs leaves the others alone, and can be cancelled |

### Spaces and groups
| ID | Check |
|---|---|
| SPACE-1 | Renaming a space shows everywhere at once and keeps its tabs |
| SPACE-2 | A group can be renamed from the page and the sidebar, and keeps recording |
| SPACE-3 | Deleting a space closes its tabs, and the app does not try to go back to it |
| SPACE-4 | A space deleted on another computer does not leave the app jumping between pages |
| SPACE-5 | A group can be deleted from the sidebar |
| SPACE-6 | Each space has its own colour, and the page takes it |
| SPACE-7 | The sidebar shows one space, and the switcher goes to another, also with the keyboard |

### Theme
| ID | Check |
|---|---|
| THEME-1 | The dark theme can be chosen, and a reload starts dark at once |
| THEME-2 | Without a choice the theme is the one of the computer, also when that changes |

### Search
| ID | Check |
|---|---|
| SEARCH-1 | A found tab opens in its own group, without a duplicate |
| SEARCH-2 | Search works from the keyboard alone (Ctrl+K, arrows, Enter, Esc) |
| SEARCH-3 | Spaces, groups and saved links are found too, and a found link opens once |

### Saved links and notes
| ID | Check |
|---|---|
| LINK-1 | A saved link opens as a tab, and stays after the tab is closed |
| LINK-2 | Selected tabs can be kept as links, each only once, and stay open |
| LINK-3 | A link can be removed |
| NOTE-1 | Notes save themselves and are there after a reload |
| NOTE-2 | Leaving right after typing does not lose the text |
| NOTE-3 | When two people write at once, the app asks which text to keep |

### Tab history
| ID | Check |
|---|---|
| HISTORY-1 | A group that was closed completely comes back, open and in order |
| HISTORY-2 | One closed tab comes back without duplicating those still open |
| HISTORY-3 | Switching groups is not recorded as closing tabs |

### Sharing
| ID | Check |
|---|---|
| SHARE-1 | Someone new can sign up through an invitation and join. The link works once |
| SHARE-2 | Invitations are emailed once the inviter has confirmed their own address |
| SHARE-3 | Links and notes are shared; tabs stay private, and closing or switching affects only yourself |
| SHARE-4 | Only the owner can rename, delete or share the space, or delete its groups |
| SHARE-5 | Removing someone takes away the space and closes its tabs, for them only |
| SHARE-6 | Someone can leave a space, and the owner keeps it |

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
| M-2 | Sign in with Google on the live site | You land in the app and new tabs are saved. An email that already has a password is refused with a message, unless that address was confirmed |
| M-3 | Install a production build (see [DEPLOYMENT.md](DEPLOYMENT.md)), then browse in a group on the live site | Tabs appear in the app |
| M-4 | On a normal page press Alt+S, Alt+A, Alt+N and Alt+W | Search opens, the previous group comes back, the space name is asked, the tabs are put away |
| M-5 | On the live site, use **Forgot password?** with your own address | The email arrives, not in spam, and its link opens the live site |

## Release checklist

- [ ] All three automated layers pass
- [ ] `npm audit --omit=dev` is clean in all three apps
- [ ] Manual checks M-1 to M-5 are done on the build that will be shipped
