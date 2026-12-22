# Flow 1: Auth (Login / Signup / Callback)

**Audit scope:** User authentication from first visit through entry into `/app`.  
**Principal Engineer / CTO audit checklist.**

---

## 1.1 Flow Overview

```
User visits site
    → /login or /signup (or / with ?install=true)
    → Middleware: /app requires cookie taskspace_has_token
    → Login: POST /api/auth/login { email, password } → JWT + user
    → Signup: POST /api/auth/register { name, email, password } → JWT + user
    → Google: GET /api/auth/google → redirect to Google → GET /api/auth/google/callback
        → Backend issues JWT, redirects to WEBSITE_URL/auth/callback?token=...&user=...
    → Website: setAuth(token, user) → localStorage + cookie → redirect to /app or returnTo
```

---

## 1.2 Entry Points

| Entry | Location | Behavior |
|-------|----------|----------|
| **Landing** | `taskspace-website/src/app/page.tsx` | Renders landing; may redirect to `/?install=true` if extension not detected on login path |
| **Login** | `taskspace-website/src/app/login/page.tsx` | Form: email + password; optional Google button → `${API_BASE}/auth/google` |
| **Signup** | `taskspace-website/src/app/signup/page.tsx` | Form: name, email, password (min 6); optional Google |
| **Callback** | `taskspace-website/src/app/auth/callback/page.tsx` | Reads `token` and `user` from query → setAuth → redirect |
| **Middleware** | `taskspace-website/src/middleware.ts` | Protects `/app*` via cookie `taskspace_has_token`; redirects to `/login?redirect=...` if missing |

---

## 1.3 Backend Auth API

| Endpoint | File | Behavior |
|----------|------|----------|
| `POST /api/auth/register` | `taskspace-backend/src/api/controllers/authController.ts` → `register` | Validates email/password; bcrypt hash; **currently mock user** (no DB insert); returns JWT |
| `POST /api/auth/login` | `authController.ts` → `login` | **Demo:** `demo@taskspace.com` / `demo` → fixed user; **else:** generic user from email, no DB lookup; returns JWT |
| `GET /api/auth/google` | `authController.ts` → `googleAuth` | Passport `authenticate('google', { scope: ['profile', 'email'] })` |
| `GET /api/auth/google/callback` | `authController.ts` → `googleCallback` | Passport callback; JWT signed; redirect to `WEBSITE_URL/auth/callback?token=...&user=...` |

**JWT:** Signed with `process.env.JWT_SECRET` (fallback `dev-secret`), expiry 7d. Payload: `{ id }` (user id).

---

## 1.4 Website Auth State

| Concern | Location | Detail |
|---------|----------|--------|
| **Token storage** | `taskspace-website/src/lib/auth.ts` | `localStorage`: `auth_token`, `user` (JSON) |
| **Cookie** | `auth.ts` → `setAuth` / `clearAuth` | Cookie `taskspace_has_token=1` (max-age 7d) for middleware only; no token in cookie |
| **Redirect safety** | `auth.ts` → `getReturnToPath` | Only allows `redirect` that starts with `/app` and not `//` |
| **Expiry check** | `auth.ts` → `isTokenExpired` | Decodes JWT payload; 60s buffer before exp |

---

## 1.5 Backend Auth Middleware (Protected Routes)

| File | Behavior |
|------|----------|
| `taskspace-backend/src/api/middleware/auth.ts` | Reads `Authorization: Bearer <token>`; `jwt.verify(token, JWT_SECRET)`; sets `req.user` (payload); 401 if missing/invalid |
| Used by | `workspaceRoutes`, `syncRoutes`, `userRoutes` (all under `/api` after app mount) |

---

## 1.6 Login Page Details

- **Extension check:** On load, `extensionAPI.isInstalled()`; if not installed → `router.push('/?install=true')` (after 500ms).
- **Error from URL:** `?error=auth_failed` or `?error=missing_data` → show “Authentication failed…”
- **Submit:** `authApi.post('/auth/login', { email, password })` → `setAuth(data.token, data.user)` → `router.push(getReturnToPath(searchParams))`.
- **Google:** `window.location.href = ${API_BASE}/auth/google` (full redirect).

---

## 1.7 Signup Page Details

- **Submit:** `authApi.post('/auth/register', { name, email, password })` → same setAuth + redirect.
- **Password:** `minLength={6}` (client-side only).
- **Google:** Same redirect to `/auth/google` (no distinction signup vs login on backend).

---

## 1.8 Callback Page (Google OAuth)

- **Input:** `token`, `user` (query params; `user` is JSON string).
- **Action:** `setAuth(token, JSON.parse(decodeURIComponent(userStr)))` → `router.replace(returnTo)`.
- **Failure:** Missing token/user → `router.replace('/login?error=missing_data')` or `auth_failed`.

---

## 1.9 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | Login/register use HTTPS in production | Ensure `API_BASE` and site are HTTPS |
| 2 | JWT_SECRET is strong and not default in prod | Currently fallback `dev-secret`; must set env |
| 3 | Password hashing (register) | bcrypt used in register; login path has mock/demo, no real DB yet |
| 4 | Real user persistence | Register/login largely mock; no DB schema for users in auth flow |
| 5 | Google OAuth redirect URI and client secret | Configure in Passport; WEBSITE_URL env for callback |
| 6 | Open redirect prevention | getReturnToPath restricts to `/app` paths |
| 7 | Cookie SameSite | setAuthCookie uses SameSite=Lax |
| 8 | Token not in cookie | Token only in localStorage; cookie is presence flag only |
| 9 | 401 on invalid/missing token | Backend auth middleware returns 401 |
| 10 | Login/signup error handling | Errors from API shown in UI; query param errors on callback |

---

## 1.10 File Reference

| Layer | Files |
|-------|--------|
| **Website** | `app/page.tsx`, `app/login/page.tsx`, `app/signup/page.tsx`, `app/auth/callback/page.tsx`, `lib/auth.ts`, `lib/api.ts`, `middleware.ts` |
| **Backend** | `api/controllers/authController.ts`, `api/routes/authRoutes.ts`, `api/middleware/auth.ts`, `config/passport.ts` |

---

**Document:** Flow 1 — Auth  
**Last updated:** 2026-02-01
