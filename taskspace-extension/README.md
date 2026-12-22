# TaskSpace extension

Records the tabs of the open group, and opens and closes them when you switch group. It has no interface of its own:
the icon opens the TaskSpace website.

```bash
npm install
npm run build        # dist/, load it with "Load unpacked"
npm test -- --run
npm run lint
npm run package      # extension.zip, for the Chrome Web Store
```

Builds talk to localhost unless you set the live addresses. Copy `.env.example` to `.env.production` and fill it in
before `npm run package`. The extension only gets access to those two addresses.

How it works: [docs/TAB_TRACKING.md](../docs/TAB_TRACKING.md).
