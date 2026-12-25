# TaskSpace: notes for a new Claude session

Read [README.md](README.md) for the folders and local setup, and [docs/README.md](docs/README.md) for the guides. This file
holds what those do not say: what is live, how to release, and what was decided. This repository is public, so never put
passwords, keys or personal details here.

## What is live

| Part | Where | How it is published |
|---|---|---|
| Website | https://taskspace-red.vercel.app (Vercel) | By hand: `npx vercel deploy --prod --yes` in `taskspace-website`, on `main`. Pushing does not publish it |
| Backend | https://taskspace-backend-snj4.onrender.com (Render, free) | By itself, when `main` changes in `taskspace-backend`. Health: `/health` |
| Database | Neon Postgres | `npm run db:create-tables` before deploying a backend that needs new tables |
| Extension | [Chrome Web Store](https://chromewebstore.google.com/detail/taskspace/eonkcjfoigelclckegachhoknpbmoknd), 1.0.0 since 25 December 2026 | Upload `extension.zip`, see [docs/STORE_LISTING.md](docs/STORE_LISTING.md) |

To build the store package, `taskspace-extension/.env.production` (not in git) needs
`VITE_WEBSITE_URL=https://taskspace-red.vercel.app` and
`VITE_API_BASE_URL=https://taskspace-backend-snj4.onrender.com/api/v1`. Raise `version` in `src/manifest.json` each time.

## Releasing

- Work on a branch and merge with a pull request. `taskspace-website` is a separate repository (a submodule): merge there
  first, then commit the new submodule version here.
- Changing the website's address or the backend's breaks the published extension, which is built for exactly these two.

## Decisions

- It should behave like Workona: switching group hides the other tabs in one minimized window and never reloads them.
- No tasks, and no integrations with other apps (Google Docs, Asana and so on).
- New people sign up only with Google (`NEXT_PUBLIC_GOOGLE_SIGN_IN=1` on Vercel, `PASSWORD_SIGN_UP=0` on Render).
  The site shows no password form. It still exists at `/login?password`, linked nowhere, for the Chrome Web Store reviewer.
- The backend remembers in memory what has changed, so that reads which find nothing new do not touch the database
  ([docs/TAB_TRACKING.md](docs/TAB_TRACKING.md#asking-without-the-database)). So it must stay a single instance.
- No email is sent, so there is no password reset. Contact is the GitHub issues page.

## Still open (25 December 2026)

- Google's sign-in page shows the backend's address instead of "TaskSpace" until Google has verified the branding. Both
  addresses were proven in Search Console on 25 December 2026, and Google asks to wait 24 hours after that. Then, in Google
  Cloud: Google Auth Platform > Branding > the (i) button > View issues > "I have fixed the issues" > Proceed, and
  "Publish branding" once it is accepted.
- Keep `googlee23b48f13a026003.html` on the website and the backend: it is the proof, and Google checks it again.

## Testing traps

- The browser tests sign up with a password, so they cannot run against the live site while `PASSWORD_SIGN_UP=0`. Run them
  locally. To run them live, remove that setting for the time of the test. AUTH-1, AUTH-2 and SHARE-1 also need the website
  without `NEXT_PUBLIC_GOOGLE_SIGN_IN`.
- Live tests leave `…@test.local` accounts in the live database. Delete those, and never the reviewer's account.
  Restart the backend after changing the live database by hand: it remembers sign-ins and answers for up to an hour.
- Run the extension's unit tests from a path with a capital drive letter (`D:/…`).
- Use two or three browser test workers at most on this computer: more fill up its memory and disk. The same goes for the
  API tests (`npx jest -w 3`): with more, Postgres can crash halfway and the tests fail for no reason.
- Another session may already use ports 3000, 3001 and 8025. Check first, or the browser tests run against its servers. To
  use other ports, start the servers yourself and set the addresses as for a live site.
