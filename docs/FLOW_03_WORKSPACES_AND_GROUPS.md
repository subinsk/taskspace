# Flow 3: Workspaces & Groups

**Audit scope:** Creating and listing workspaces and groups, workspace tree, active context (last selected group).  
**Principal Engineer / CTO audit checklist.**

---

## 3.1 Flow Overview

```
User in /app (after login)
    → Middleware allows; layout loads
    → useEnsureDefaultWorkspace: if no “real” workspace (only Unsaved) → POST /api/workspaces { title: 'Untitled' }
        → Backend creates workspace + default group “Untitled” → redirect to /app/workspaces/:id/groups/:groupId

Sidebar
    → WorkspaceSelector: GET /api/workspaces → list workspaces
    → NestedGroupSidebar: GET /api/workspaces/:id/tree → workspace + groups + tabs per group
    → User clicks “New Workspace” / “New Group” → POST create → refetch / navigate

Active context (last opened group)
    → PUT /api/users/me/active-context { workspaceId, groupId } when user opens a group page
    → GET /api/users/me/active-context on load → used to redirect to last group (and by extension on startup)
```

---

## 3.2 Backend API (Workspaces & Groups)

All require `Authorization: Bearer <token>` (auth middleware).

| Method | Path | Controller | Behavior |
|--------|------|------------|----------|
| GET | `/api/workspaces` | getWorkspaces | `workspaces` where `user_id = req.user.id`, order by order_index |
| POST | `/api/workspaces` | createWorkspace | Body: `title`, `order_index`; insert workspace then default group “Untitled”; return workspace + defaultGroupId |
| GET | `/api/workspaces/:workspaceId/groups` | getWorkspaceGroups | Check workspace ownership; return groups list (id, title) |
| POST | `/api/workspaces/:workspaceId/groups` | createGroup | Check workspace ownership; body: title, order_index; insert group |
| GET | `/api/workspaces/:workspaceId/tree` | getWorkspaceTree | Check workspace ownership; return { workspace, groups: [{ id, title, tabs: [{ id, title, url, favicon, order_index }] }] } |

**Authorization:** Every handler checks `workspace.user_id === userId` (or workspace exists and belongs to user).

---

## 3.3 Backend API (Tabs — REST for Website)

| Method | Path | Controller | Behavior |
|--------|------|------------|----------|
| POST | `/api/workspaces/:workspaceId/groups/:groupId/tabs` | createTab | Check workspace + group ownership; body: title, url, favicon; insert tab |
| PATCH | `/api/workspaces/:workspaceId/tabs/:tabId` | updateTab | Check workspace; tab must belong to that workspace; body: group_id, title, url, favicon |
| DELETE | `/api/workspaces/:workspaceId/tabs/:tabId` | deleteTab | Check workspace; tab must belong to that workspace; delete tab |

---

## 3.4 Backend API (Active Context)

| Method | Path | Controller | Behavior |
|--------|------|------------|----------|
| GET | `/api/users/me/active-context` | getActiveContext | Return { workspaceId, groupId } for req.user.id from userActiveContext table |
| PUT | `/api/users/me/active-context` | putActiveContext | Body: workspaceId, groupId; upsert by user_id |

**Ungrouped context:** GET `/api/users/me/ungrouped-context` returns or creates “Unsaved” workspace and “Untitled” group; used so new tabs have a default group when none is selected.

---

## 3.5 Website: Default Workspace & Redirect

| Hook | File | Logic |
|------|------|--------|
| useEnsureDefaultWorkspace | `app/app/layout.tsx` | When path is /app or /app/workspaces and not loading: if no real workspaces (excluding “Unsaved”), POST create “Untitled” workspace → redirect to its default group or workspace |

---

## 3.6 Website: Workspace Selector & Group Sidebar

- **WorkspaceSelector:** Fetches workspaces (SWR or similar); “New Workspace” creates one; switching workspace updates URL/tree.
- **NestedGroupSidebar:** For current workspace, fetches tree (workspace + groups + tabs); “New Group” creates group; click group → navigate to `/app/workspaces/:id/groups/:groupId`.
- **Active context:** When user is on a group page, `useNotifyExtensionActiveGroup` calls `saveActiveContext(workspaceId, groupId)` → PUT active-context. So “last opened group” is persisted for restore and for extension (which group to open tabs for on startup).

---

## 3.7 Data Model (Backend)

- **workspaces:** id, user_id, title, order_index, (version, updated_at if sync used).
- **groups:** id, workspace_id, title, order_index.
- **tabs:** id, group_id, title, url, favicon, order_index, version, updated_at.
- **userActiveContext:** user_id, workspace_id, group_id, updated_at (upsert by user_id).

---

## 3.8 Audit Checklist (Principal Engineer / CTO)

| # | Item | Status / Notes |
|---|------|----------------|
| 1 | All workspace/group/tab APIs scoped by user | Yes: workspace ownership checked; group/tab under workspace |
| 2 | Input validation (title, order_index) | Basic; title optional/defaulted; order_index number |
| 3 | Default workspace creation | One “Untitled” workspace + one “Untitled” group; redirect to default group |
| 4 | Active context used for restore | Yes: redirect on /app to last group; extension can use for startup tabs |
| 5 | Unsaved vs “real” workspace | Unsaved is special title for ungrouped; filtered out when ensuring default workspace |

---

## 3.9 File Reference

| Layer | Files |
|-------|--------|
| **Backend** | `api/controllers/workspaceController.ts`, `api/routes/workspaceRoutes.ts`, `api/controllers/userController.ts`, `api/routes/userRoutes.ts`, `data/schema.ts` |
| **Website** | `app/app/layout.tsx`, `components/workspace/WorkspaceSelector.tsx`, `components/workspace/NestedGroupSidebar.tsx`, `contexts/ActiveContext.tsx`, `lib/swr.ts` (or data hooks) |

---

**Document:** Flow 3 — Workspaces & Groups  
**Last updated:** 2026-02-01
