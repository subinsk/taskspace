# TaskSpace Free Tier Deployment Guide

Complete guide to deploy TaskSpace using free services: **Vercel** (website), **Render** (backend), and **Neon Postgres** (database).

---

## Prerequisites
- GitHub account
- Vercel account (sign up at [vercel.com](https://vercel.com))
- Render account (sign up at [render.com](https://render.com))
- Neon account (sign up at [neon.tech](https://neon.tech))

---

## 1. Database Setup (Neon Postgres)

### Step 1: Create Database
1. Go to [Neon Console](https://console.neon.tech)
2. Click **New Project**
3. Name: `taskspace-db`
4. Region: Choose closest to your users
5. Click **Create Project**

### Step 2: Get Connection String
1. In your project dashboard, click **Connection Details**
2. Copy the **Connection String** (looks like: `postgresql://user:pass@host/dbname?sslmode=require`)
3. Save this - you'll need it for Render

### Step 3: Create the tables
From your own computer:
```bash
cd taskspace-backend
npm install
DATABASE_URL="your-neon-connection-string" npm run db:create-tables
```
It is safe to run again. Use the direct address, without `-pooler` in it.

With the [Neon CLI](https://neon.com/docs/cli/install.md), `neon link` and then `neon env pull` in `taskspace-backend` save the
addresses in `.env.local`, which git ignores. The app does not read that file by itself, so tests can never reach the live
database by accident.

### Updating an existing installation
Run the same command again **before** you deploy a new version of the backend, and deploy right after it. It adds what is
missing and keeps your data. The new backend does not work without it, and the old one cannot save new tabs after it.

---

## 2. Backend Deployment (Render)

### Step 1: Push Code to GitHub
Ensure your code is pushed to GitHub with all recent changes.

### Step 2: Create Web Service
1. Go to [Render Dashboard](https://dashboard.render.com)
2. Click **New +** → **Web Service**
3. Connect your GitHub repository
4. Select `taskspace` repository

### Step 3: Configure Service
- **Name**: `taskspace-backend`
- **Region**: Same as Neon database
- **Branch**: `main`
- **Root Directory**: `taskspace-backend`
- **Runtime**: `Node`
- **Build Command**: `npm ci --include=dev && npm run build`
- **Start Command**: `npm start`
- **Instance Type**: `Free`

### Step 4: Environment Variables
Click **Advanced** → **Add Environment Variable** and add:

| Key | Value |
|-----|-------|
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `TRUST_PROXY` | `3`, the number of proxies Render has in front of the server. Without it, visitors share one request limit |
| `DATABASE_URL` | Your Neon connection string |
| `JWT_SECRET` | At least 32 random characters (e.g., `openssl rand -base64 32`) |
| `WEBSITE_URL` | Your website's address, without a trailing slash (add after website deployment) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional, for Google sign-in |
| `PASSWORD_SIGN_UP` | `0` to let new people sign up only with Google. Existing passwords keep working. Leave it out until Google sign-in works |
| `SMTP_URL`, `EMAIL_FROM` | Optional, for sending email. See below |

Render sets `PORT` itself. For Google sign-in, add `https://<your backend>/api/v1/auth/google/callback` as a redirect
address in Google Cloud.

On another host, set `TRUST_PROXY` to its number of proxies (default `1`, or `0` for none). To check it, send requests with a
made-up `X-Forwarded-For` header: the right value is the highest one where `RateLimit-Remaining` keeps counting down.

Optional: `RATE_LIMIT_MAX` (default `3000`), `AUTH_RATE_LIMIT_MAX` (default `30` failed attempts) and `EMAIL_RATE_LIMIT_MAX`
(default `20` requests that send an email), all per visitor per 15 minutes.

> [!NOTE]
> Run a single instance. Google sign-in codes, rate limits and what has changed are kept in memory, so they are not shared
> between instances. With two, people would not see each other's changes.
>
> After changing the database by hand, restart the service. Otherwise it can take an hour before people see it.

> [!NOTE]
> Use `/health` as the health check. It asks the database only until it has answered once, so that Neon can go to sleep when
> nobody uses TaskSpace. `/health?db` always asks. The first request after a sleep takes a moment longer.

### Step 5: Email (optional, recommended)
TaskSpace sends email through any provider that offers SMTP. `SMTP_URL` holds the server and login, and `EMAIL_FROM` is the
sender, e.g. `TaskSpace <hello@your-domain.com>`. Use `smtps://` for ports that start encrypted (465, 2465), otherwise
`smtp://`. Write special characters in the password in URL form, e.g. `%40` for `@`.

> [!WARNING]
> Render's free plan blocks the usual email ports 25, 465 and 587. Choose a provider that also offers another port.

For example, with [Resend](https://resend.com), after verifying your domain there:
```ini
SMTP_URL=smtps://resend:YOUR_API_KEY@smtp.resend.com:2465
EMAIL_FROM=TaskSpace <hello@your-domain.com>
```

Without email, everything else works, but:
- A forgotten password cannot be reset.
- Email addresses cannot be confirmed, so Google sign-in is refused for an address that already has a password.
- Invitations are not emailed. The owner copies the link from the **Share** window and sends it themselves.

### Step 6: Deploy
1. Click **Create Web Service**
2. Wait for deployment (5-10 minutes)
3. Copy your backend URL (e.g., `https://taskspace-backend.onrender.com`)

> [!WARNING]
> Render free tier spins down after 15 minutes of inactivity. First request after inactivity may take 30-60 seconds.

---

## 3. Website Deployment (Vercel)

### Step 1: Import Project
1. Go to [Vercel Dashboard](https://vercel.com/dashboard)
2. Click **Add New** → **Project**
3. Import your GitHub repository
4. Select the `taskspace-website` repository

### Step 2: Configure Project
- **Framework Preset**: `Next.js` (set in `vercel.json`)
- **Build Command**: `npm run build` (auto-detected)
- **Output Directory**: `.next` (auto-detected)
- **Install Command**: `npm install` (auto-detected)

### Step 3: Environment Variables
Add these environment variables:

| Key | Value |
|-----|-------|
| `NEXT_PUBLIC_API_URL` | Your Render backend URL followed by `/api/v1` |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Contact address shown on the privacy and terms pages. Without it, they link to the GitHub issues page |
| `NEXT_PUBLIC_GOOGLE_SIGN_IN` | `1` makes Google the way to sign in and sign up. The password form is then only at `/login?password`, which nothing links to. Only after the backend has its Google settings |

### Step 4: Deploy
1. Click **Deploy**
2. Wait for deployment (2-5 minutes)
3. Copy your website URL (e.g., `https://your-site.vercel.app`)

### Step 5: Tell the backend about the website
1. Go back to Render dashboard
2. Navigate to your backend service
3. Set `WEBSITE_URL` to your Vercel URL
4. Render will automatically redeploy

---

## 4. Extension Deployment (Chrome Web Store)

### Step 1: Set the live addresses
```bash
cd taskspace-extension
cp .env.example .env.production
```
Edit `.env.production`: `VITE_WEBSITE_URL` is your website, and `VITE_API_BASE_URL` is your backend followed by `/api/v1`.
The extension only works on the website address it was built for.

### Step 2: Build
```bash
npm install
npm run package
```

### Step 3: Upload to Chrome Web Store
1. Go to [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
2. Click **New Item**
3. Upload `extension.zip`
4. Fill in the listing and privacy answers from [STORE_LISTING.md](STORE_LISTING.md)
5. Submit for review

> [!NOTE]
> Chrome Web Store requires a one-time $5 developer registration fee.

---

## 5. Post-Deployment Configuration

### Link to the extension
Once the extension is published, put the address of its page in `taskspace-website/src/lib/store.ts`. All
**Add to Chrome** buttons use it.

### Test the Deployment
1. Visit your Vercel website
2. Test user registration/login
3. Verify database connections
4. Do the manual checks in [TEST_PLAN.md](TEST_PLAN.md)

### Monitor Services
- **Vercel**: [vercel.com/dashboard](https://vercel.com/dashboard) - Check deployment logs
- **Render**: [dashboard.render.com](https://dashboard.render.com) - Monitor backend health
- **Neon**: [console.neon.tech](https://console.neon.tech) - Check database usage

---

## 6. Custom Domain (Optional)

### For Website (Vercel)
1. Go to your project settings in Vercel
2. Navigate to **Domains**
3. Add your custom domain
4. Update DNS records as instructed

### For Backend (Render)
1. Go to your service settings in Render
2. Navigate to **Custom Domain**
3. Add your custom domain
4. Update DNS records as instructed

---

## Free Tier Limitations

| Service | Limitation |
|---------|-----------|
| **Vercel** | 100 GB bandwidth/month, 100 deployments/day |
| **Render** | 750 hours/month, spins down after 15 min inactivity |
| **Neon** | 3 GB storage, 1 project, shared compute |

---

## Troubleshooting

### Backend Not Responding
- Check Render logs for errors
- Verify environment variables are set correctly
- Ensure database connection string is correct

### Emails Do Not Arrive
- Check the Render logs. A connection timeout usually means the port is blocked, see [Email](#step-5-email-optional-recommended)
- Look in the spam folder, and check that your provider has verified the domain in `EMAIL_FROM`

### CORS Errors
- Verify `WEBSITE_URL` in Render matches your Vercel URL exactly
- Include protocol (`https://`)

### Database Connection Failed
- Check Neon connection string format
- Ensure SSL mode is enabled (`?sslmode=require`)
- Verify database is not suspended (check Neon console)

### Render Cold Starts
- First request after inactivity takes 30-60 seconds
- Consider upgrading to paid tier for always-on instances
- Or implement a keep-alive ping service

---

## Next Steps
- Set up monitoring with Vercel Analytics
- Configure error tracking (e.g., Sentry)
- Set up automated backups for Neon database
- Add custom domains for professional URLs
