# Best Practices Audit — Website (taskspace-website)

**Date:** 2026-02-02  
**Scope:** Next.js app, auth, components, API usage, middleware

---

## 1. Structure & Layout

| Practice | Status | Notes |
|----------|--------|-------|
| App Router | ✅ | `src/app/` with routes for app, login, signup, auth/callback, privacy, terms |
| Shared components | ✅ | `components/` — Navbar, workspace components, UI (Button), InstallModal |
| Lib layer | ✅ | `lib/api.ts`, `auth.ts`, `extension.ts`, `swr.ts`, `utils.ts` |
| Contexts | ✅ | `ActiveContext`; hooks `useRequireAuth`, `useNotifyExtensionActiveGroup` |

---

## 2. Auth & Middleware

| Practice | Status | Notes |
|----------|--------|-------|
| Route protection | ✅ | Middleware checks auth cookie; redirects to login for `/app/*` if unauthenticated |
| Redirect after login | ✅ | Supports `?redirect=/app/...`; validates path is `/app` prefix |
| Auth cookie name | ✅ | Centralized `AUTH_COOKIE_NAME` from `@/lib/auth` |
| Login/signup redirect when already auth | ✅ | Redirect to app or returnTo when user has cookie |
| Cookie flags | ✅ | `SameSite=Lax`; `Secure` when on HTTPS (lib/auth). Presence-only cookie; HttpOnly would require server-set cookie. |

---

## 3. API & Data Fetching

| Practice | Status | Notes |
|----------|--------|-------|
| Central API client | ✅ | `lib/api.ts` for backend calls |
| SWR usage | ✅ | `lib/swr.ts` for data fetching patterns |
| X-Client header | ✅ | `api` instance sends `X-Client: TaskSpace-Website` on all requests (matches backend ALLOWED_MUTATE_CLIENTS). |

---

## 4. Extension Interaction

| Practice | Status | Notes |
|----------|--------|-------|
| Token handoff | ✅ | Auth callback and extension messaging (postMessage / storage) |
| Active group notify | ✅ | `useNotifyExtensionActiveGroup` for extension ↔ website sync |
| InstallModal | ✅ | Prompts to install extension when needed |

---

## 5. UI & Accessibility

| Practice | Status | Notes |
|----------|--------|-------|
| Design system | ✅ | Refer to root `DESIGN_SYSTEM.md` for colors/tokens |
| Button component | ✅ | `components/ui/Button.tsx` |
| Workspace/group modals | ✅ | CreateWorkspaceModal, CreateGroupModal, NestedGroupSidebar |
| Modals a11y | ✅ | role="dialog", aria-modal="true", aria-labelledby, close button aria-label |
| Form labels | ✅ | htmlFor + id on inputs; autoComplete; Google button aria-label |

---

## 6. Security (Client-Side)

| Practice | Status | Notes |
|----------|--------|-------|
| No secrets in client bundle | ✅ | API base URL and auth via cookie/backend; no hardcoded secrets |
| Safe redirects | ✅ | Middleware only redirects to `/app`-prefixed paths for redirect param |

---

## Summary

- **Strengths:** Clear app structure, middleware auth, redirect handling, lib layer, extension integration.
- **Done:** X-Client, cookie Secure, a11y (modals + form labels), error reporting hook.
