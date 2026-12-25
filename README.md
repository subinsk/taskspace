# TaskSpace

A tab manager for Chrome that works like Workona: every group remembers its own tabs, and switching group swaps the
tabs in your browser.

Spaces hold groups, saved links and notes. A space can be shared: links and notes are then for everyone, while tabs stay
private to each person. Closed tabs can be brought back, and Alt+S searches everything from any page.

| Folder | What it is |
|---|---|
| `taskspace-website` | The app you see (Next.js). A git submodule |
| `taskspace-extension` | Chrome extension that records tabs, and shows and hides them |
| `taskspace-backend` | API (Express + Postgres) |
| `e2e` | Tests in a real browser |
| `docs` | Guides, see [docs/README.md](docs/README.md) |
| `assets` | Logo and brand colours |

## Run it locally

You need Node.js 20+ and PostgreSQL.

```bash
git clone --recurse-submodules https://github.com/subinsk/taskspace.git
# already cloned? run: git submodule update --init
```

**1. API, on port 3001.** With PostgreSQL running:

```bash
cd taskspace-backend
npm install
# create .env, see below
npm run db:create          # the database; skip if yours exists already
npm run db:create-tables
npm run dev
```

`.env`:

```ini
DATABASE_URL=postgres://postgres:postgres@localhost:5432/taskspace
JWT_SECRET=any-long-random-text
# Only for "Sign in with Google":
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=
# Only to really send emails. Without it, they are printed in this terminal:
# SMTP_URL=smtps://user:password@smtp.example.com:465
# EMAIL_FROM=TaskSpace <hello@example.com>
```

After pulling a new version, run `npm run db:create-tables` again. It adds what is missing and keeps your data.

**2. Website, on port 3000:**

```bash
cd taskspace-website
npm install
npm run dev
```

**3. Extension:**

```bash
cd taskspace-extension
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `taskspace-extension/dist`.

**4. Use it.** Click the TaskSpace icon, sign up, and open a group. Tabs you open now belong to that group. Click
another group to swap them.

## Tests

See [docs/TEST_PLAN.md](docs/TEST_PLAN.md).

## Going live

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). For how recording and syncing work, see
[docs/TAB_TRACKING.md](docs/TAB_TRACKING.md).

## Troubleshooting

- **Tabs are not saved.** Check that the dashboard says the extension is active and that a group is open. After
  rebuilding the extension, reload it in `chrome://extensions` and refresh the TaskSpace page.
- **The app cannot reach the API.** It expects `http://localhost:3001/api/v1`. Open `http://localhost:3001/health?db` to
  see whether the API and its database are up.
- **Google sign-in fails.** The redirect address in Google Cloud must be
  `http://localhost:3001/api/v1/auth/google/callback`.
