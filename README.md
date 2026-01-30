# Taskspace

A context-first tab manager for Chrome that organizes your browser based on your mental model.

## Prerequisites

Before running the project, ensure you have the following installed/configured:

1.  **Node.js**: v18+ (LTS recommended).
2.  **PostgreSQL**: A running PostgreSQL instance (Local or Cloud like Neon/Railway).
    - Connection string format: `postgres://user:pass@host:5432/dbname`
3.  **Google Cloud Project** (Optional for Google Sign-In):
    - Create a project at [console.cloud.google.com](https://console.cloud.google.com).
    - Create OAuth 2.0 Credentials (Web Application).
    - Add Redirect URI: `http://localhost:3000/api/auth/google/callback`.

## Setup Instructions

### 1. Backend Setup (`taskspace-backend`)

The backend manages authentication, sync state, and persistence.

```bash
cd taskspace-backend
npm install

# Configure Environment Variables
# Create a .env file:
# PORT=3000
# DATABASE_URL=postgres://...
# JWT_SECRET=your-secret-key
# GOOGLE_CLIENT_ID=your-client-id
# GOOGLE_CLIENT_SECRET=your-client-secret
# EXTENSION_ID=your-chrome-extension-id (See Step 2)

# Run Migrations (if using database)
# npm run db:push

# Start Server
npm run dev
```

### 2. Extension Setup (`taskspace-extension`)

The Chrome Extension provides the UI and Tab Intelligence.

```bash
cd taskspace-extension
npm install

# Build for Production
npm run build
```

**Load into Chrome:**
1.  Open Chrome and navigate to `chrome://extensions`.
2.  Enable **Developer Mode** (top right).
3.  Click **Load unpacked**.
4.  Select the `taskspace-extension/dist` folder.
5.  **Copy the ID** of the installed extension (e.g., `abcdefghijklmnop...`).
6.  Paste this ID into your Backend `.env` as `EXTENSION_ID` and also update `authController.ts` if currently hardcoded.

### 3. Usage

1.  Ensure Backend is running on `http://localhost:3000`.
2.  Click the Taskspace extension icon in Chrome.
3.  **Login**: Use `demo@taskspace.com` / `demo` for instant access if DB is mock, or register a new account.
4.  **Create Context**: Create a Workspace ("Work"), a Group ("Project Alpha").
5.  **Focus**: Click the "Play" button on a Group.
    - All *other* tabs will collapse (if using Tab Groups) or hide.
    - New tabs opened will be tracked under "Project Alpha".

## Troubleshooting

-   **"Network Request Failed"**: Ensure backend is running and `API_BASE_URL` in `extension/src/shared/constants.ts` matches (default `http://localhost:3000/api/v1`).
-   **Google Login fails**: Check `Authorized Redirect URIs` in Google Console match your backend URL.
