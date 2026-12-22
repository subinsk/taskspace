# Testing Guide - Architecture Fixes Validation

> **Replaced by [docs/TEST_PLAN.md](docs/TEST_PLAN.md).** This guide describes the extension as it was in February 2026.

**Date:** 2026-02-01  
**Version:** Post-Architecture-Fix

---

## 🎯 Test Objectives

Validate that all 20 fixes resolve the identified issues without introducing regressions.

---

## 🔧 Setup

### Prerequisites:
1. Build backend: `cd taskspace-backend && npm run build`
2. Start backend: `npm run dev` (or `npm start`)
3. Build extension: `cd taskspace-extension && npm run build`
4. Load unpacked extension in Chrome: `chrome://extensions/` → Load unpacked → Select `dist/` folder

### Tools Needed:
- Chrome DevTools Console (for logs)
- Two Chrome profiles (for multi-device testing)
- Network throttling (DevTools Network tab)

### Local extension build & load (detailed)
1. `cd taskspace-extension && npm install && npm run build` — produces `dist/`.
2. Chrome: `chrome://extensions/` → enable **Developer mode** → **Load unpacked** → select the `dist` folder (not the extension root).
3. Pin the extension from the puzzle icon if needed. Reload after code changes: extensions page → refresh on the TaskSpace card.

---

## ✅ Critical Fix Tests

### Test 1: Storage Race Condition (Fix #1)
**Issue:** Concurrent tab creation lost mappings  
**Test:**
```
1. Open 20 new tabs rapidly (Ctrl+T spam)
2. Check DevTools console for logs
3. Verify all tabs appear in UI
4. Check chrome.storage.local: taskspace_chromeTabId_to_tabId
5. Verify all 20 tabs have mappings
```

**Expected:**
- ✅ All 20 tabs tracked correctly
- ✅ No "Tab mapping - chromeTabId: XXX -> entityId: NOT_FOUND" errors
- ✅ No duplicate tabs in UI

**Logs to watch:**
```
[TAB_TRACKER] ✅ Tab mapping stored: 1687250XXX -> uuid
(20 times, all unique)
```

---

### Test 2: Version Conflict Detection (Fix #2)
**Issue:** Backend didn't validate versions, causing data overwrites  
**Test:**
```
1. Open same workspace in TWO Chrome profiles (Device A & B)
2. Device A: Edit tab title "Tab 1"
3. Device B: Edit SAME tab title "Tab 2" (before A syncs)
4. Wait for both to sync
5. Check backend response in DevTools Network tab
```

**Expected:**
- ✅ One edit succeeds (200 OK)
- ✅ One edit fails with conflict error:
  ```json
  {
    "success": false,
    "error": "Version conflict - data was modified by another client",
    "conflict": { "id": "...", "version": 2 }
  }
  ```

**Backend logs:**
```
Version conflict for tab XXX: expected 1, got 2
```

---

### Test 3: Network Retry & Timeout (Fix #3)
**Issue:** No timeout, no retry on network failures  
**Test:**
```
1. Open DevTools → Network tab
2. Set throttling to "Slow 3G"
3. Create 5 new tabs
4. Watch console logs
5. Disable network completely
6. Create 5 more tabs (should queue)
7. Re-enable network
8. Verify queued tabs sync
```

**Expected:**
- ✅ With slow 3G: Retries visible in logs
  ```
  [API] Server error 500, retrying in 1000ms (attempt 1/3)
  [API] Server error 500, retrying in 2000ms (attempt 2/3)
  ```
- ✅ Offline: Mutations queued locally
- ✅ Online: Queue drains automatically

**Timeout test:**
```
1. Block backend port (firewall or stop server)
2. Create tab
3. Verify timeout after 10s:
   [API] Request timeout (attempt 1/3)
```

---

### Test 4: Storage Corruption Recovery (Fix #4)
**Issue:** Corrupted storage crashes extension  
**Test:**
```
1. Open DevTools → Application → Storage → Local Storage
2. Find "taskspace_local_state"
3. Edit value to: `{"invalid": "data"}`
4. Reload extension
5. Check console logs
```

**Expected:**
- ✅ Warning: `[STORAGE] Invalid state detected, initializing fresh state`
- ✅ Extension continues working
- ✅ UI loads empty state (no crash)

---

### Test 5: Intent Queue Limits (Fix #5)
**Issue:** Unbounded queue causes memory leak  
**Test:**
```
1. Go offline (DevTools → Network → Offline)
2. Create 50 tabs
3. Edit titles 20 times each (1000+ mutations)
4. Check console
```

**Expected:**
- ✅ After 1000 mutations, new mutations fail:
  ```
  Error: Intent queue full (1000 items). Sync required before adding more changes.
  ```
- ✅ Cleanup runs: `[INTENT_QUEUE] Cleaned N intents from queue`

**Stale intent test:**
```
1. Manually edit chrome.storage.local
2. Add old intent (createdAt: Date.now() - 25 * 60 * 60 * 1000)
3. Trigger sync
4. Verify: [INTENT_QUEUE] Removing stale intent XXX (age: 25h)
```

---

### Test 6: Multi-Device Sync (Fix #6-7)
**Issue:** pullDelta not implemented, changes don't sync between devices  
**Test:**
```
1. Login on Device A (Chrome Profile 1)
2. Login on Device B (Chrome Profile 2) with SAME account
3. Device A: Create group "Test", add 3 tabs
4. Device B: Wait 5s, check UI
5. Verify tabs appear on Device B
```

**Expected:**
- ✅ Device A logs:
  ```
  [SYNC] 📦 Batch syncing 3 pending changes to DB...
  Syncing intent to backend: ADD_TAB (3 times)
  ```
- ✅ Device B logs:
  ```
  [SYNC] Pulling server changes since ...
  [SYNC] ✅ Pulled 3 tabs, 1 groups, 0 workspaces
  ```
- ✅ Device B UI shows all 3 tabs

---

### Test 7: Input Sanitization (Fix #20)
**Issue:** XSS risk from unsanitized inputs  
**Test:**
```
1. Create tab with malicious title in console:
   chrome.tabs.create({ url: 'https://google.com', active: false })
   // Then update title
2. Or manually inject XSS via DB
3. Check if title is sanitized in UI
```

**Expected:**
- ✅ Control characters removed
- ✅ Title truncated to 500 chars if longer
- ✅ No XSS execution in UI

**URL validation test:**
```
1. Try creating tab with javascript: URL
2. Try creating tab with chrome:// URL
3. Verify rejected
```

**Expected:**
```
[TAB_TRACKER] SKIP - Invalid URL: javascript:alert('xss')
```

---

### Test 8: Error Logging (Fix #8)
**Issue:** Errors lost on extension reload  
**Test:**
```
1. Trigger various errors (close non-existent tab, invalid mutation, etc.)
2. In console, run:
   chrome.runtime.sendMessage({ type: 'GET_ERROR_LOG' })
3. Check errorLogger.getRecentErrors() has entries
```

**Expected:**
- ✅ Errors logged with timestamp, stack, context
- ✅ Max 100 errors stored (older ones dropped)
- ✅ Each error has context field

---

### Test 9: Adaptive Polling (Fix #9)
**Issue:** Fixed 5s polling wastes resources  
**Test:**
```
1. Monitor console for sync intervals
2. When idle (no tabs created): Should see 30s interval
3. Create 15 tabs (build queue)
4. Should see 2s interval
5. After queue drains: Back to 30s
```

**Expected:**
```
// Idle
[SYNC] 📦 Batch syncing 0 pending changes... (30s later)

// Backlog
[SYNC] 📦 Batch syncing 15 pending changes... (2s later)
[SYNC] 📦 Batch syncing 3 pending changes... (2s later)

// Idle again
[SYNC] 📦 Batch syncing 0 pending changes... (30s later)
```

---

### Test 10: Broadcast Debouncing (Fix #10)
**Issue:** Every mutation broadcasts state  
**Test:**
```
1. Watch console
2. Rapidly create 10 tabs in <1 second
3. Count STATE_UPDATED broadcasts
```

**Expected:**
- ✅ Only 1-2 broadcasts (debounced within 100ms)
- ✅ NOT 10 broadcasts

**Without fix:** Would see:
```
[SYNC] Handling local mutation: ADD_TAB
[STATE_UPDATED broadcast]
[SYNC] Handling local mutation: ADD_TAB
[STATE_UPDATED broadcast]
(10 times)
```

**With fix:**
```
[SYNC] Handling local mutation: ADD_TAB (10 times)
[STATE_UPDATED broadcast] (once)
```

---

## 🐛 Regression Tests

### Regression Test 1: Group Switching Still Works
**Test:**
```
1. Create Group A with 5 tabs
2. Create Group B with 5 tabs
3. Switch between groups 10 times rapidly
4. Verify no duplicates, no data loss
```

**Expected:**
- ✅ Each group shows correct tabs
- ✅ No duplicate tabs
- ✅ No missing tabs
- ✅ Focus stays on TaskSpace UI

---

### Regression Test 2: Tab Adoption Works
**Test:**
```
1. Open tab BEFORE selecting group
2. Select group
3. Verify tab adopted into group
```

**Expected:**
```
Adopting current tab into group: 1687250XXX, uuid
Successfully adopted tab: 1687250XXX into group: uuid
```

---

### Regression Test 3: Reconciliation Doesn't Delete Tabs
**Test:**
```
1. Create group with 10 tabs
2. Switch to different group (tabs close)
3. Wait 30 seconds (reconciliation runs)
4. Switch back to original group
5. Verify all 10 tabs reappear
```

**Expected:**
- ✅ All tabs reopen correctly
- ✅ No "Reconciliation: Removing X orphaned tab(s)" logs
- ✅ Only: `[RECONCILIATION] Cleaned orphaned mapping: XXX`

---

## 📊 Performance Tests

### Perf Test 1: Large Group Switch Time
**Test:**
```
1. Create group with 100 tabs
2. Switch to it
3. Measure time from click to completion
```

**Target:** <3 seconds for 100 tabs

---

### Perf Test 2: Memory Usage
**Test:**
```
1. Open Task Manager
2. Create 500 tabs across 10 groups
3. Switch groups 50 times
4. Check extension memory usage
```

**Target:** <200MB memory

---

### Perf Test 3: Battery Impact
**Test:**
```
1. Install on laptop
2. Monitor battery drain over 1 hour of use
3. Compare with/without extension
```

**Target:** <5% additional battery drain

---

## 🚨 Failure Scenarios

### Failure Test 1: Backend Down
**Test:**
```
1. Stop backend server
2. Create 10 tabs
3. Switch groups
4. Check behavior
```

**Expected:**
- ✅ Mutations queue locally
- ✅ UI still responsive
- ✅ Logs show: `[SYNC] Offline. Skipping batch sync.`
- ✅ When backend up: Queue drains automatically

---

### Failure Test 2: Database Constraint Violation
**Test:**
```
1. Manually delete group from DB
2. Extension tries to add tab to deleted group
3. Check backend response
```

**Expected:**
- ✅ Backend returns: `{ success: false, error: 'Group not found' }`
- ✅ Extension doesn't crash
- ✅ Error logged in errorLogger

---

### Failure Test 3: Extension Context Invalidated
**Test:**
```
1. Have TaskSpace website open
2. Reload extension
3. Try to switch groups from website
```

**Expected:**
- ✅ UI shows notification: "Extension was reloaded. Please refresh this page."
- ✅ No console spam
- ✅ No errors thrown

---

## 📈 Success Criteria

### All tests must pass:
- [ ] All Critical Fix Tests (1-10)
- [ ] All Regression Tests (1-3)
- [ ] All Performance Tests (1-3)
- [ ] All Failure Scenarios (1-3)

### Metrics Targets:
- [ ] Duplicate tab rate: <0.01% (0 in 10,000 operations)
- [ ] Sync failure rate: <0.1% (1 in 1,000 syncs)
- [ ] Error visibility: 100% (all errors logged)
- [ ] Version conflicts detected: 100%
- [ ] Storage corruptions recovered: 100%

---

## 🐞 Bug Report Template

If any test fails, report using this format:

```markdown
**Test Failed:** [Test Name]
**Expected:** [Expected behavior]
**Actual:** [What happened]
**Logs:** 
[Paste relevant console logs]

**Steps to Reproduce:**
1. Step 1
2. Step 2
3. ...

**Environment:**
- Chrome Version: X.X.X
- Extension Version: X.X.X
- Backend Version: X.X.X
- OS: Windows/Mac/Linux
```

---

## 📝 Test Results Log

Record results here as you test:

### Critical Fix Tests:
- [ ] Test 1: Storage Race Condition - PASS/FAIL
- [ ] Test 2: Version Conflict Detection - PASS/FAIL
- [ ] Test 3: Network Retry & Timeout - PASS/FAIL
- [ ] Test 4: Storage Corruption Recovery - PASS/FAIL
- [ ] Test 5: Intent Queue Limits - PASS/FAIL
- [ ] Test 6: Multi-Device Sync - PASS/FAIL
- [ ] Test 7: Input Sanitization - PASS/FAIL
- [ ] Test 8: Error Logging - PASS/FAIL
- [ ] Test 9: Adaptive Polling - PASS/FAIL
- [ ] Test 10: Broadcast Debouncing - PASS/FAIL

### Regression Tests:
- [ ] Regression 1: Group Switching - PASS/FAIL
- [ ] Regression 2: Tab Adoption - PASS/FAIL
- [ ] Regression 3: Reconciliation - PASS/FAIL

### Performance Tests:
- [ ] Perf 1: Large Group Switch (<3s) - PASS/FAIL
- [ ] Perf 2: Memory Usage (<200MB) - PASS/FAIL
- [ ] Perf 3: Battery Impact (<5%) - PASS/FAIL

### Failure Scenarios:
- [ ] Failure 1: Backend Down - PASS/FAIL
- [ ] Failure 2: DB Constraint Violation - PASS/FAIL
- [ ] Failure 3: Extension Context Invalidated - PASS/FAIL

---

## 🚀 Production Readiness Checklist

Before deploying to production:

### Code Quality:
- [x] All critical fixes implemented
- [x] Extension builds without errors
- [x] Backend builds without errors
- [ ] All tests pass
- [ ] No console errors in normal operation
- [ ] No memory leaks detected

### Documentation:
- [x] Architecture review completed
- [x] Fixes documented
- [x] Testing guide created
- [ ] API docs updated
- [ ] User-facing changelog written

### Monitoring:
- [ ] Error logging functional
- [ ] Metrics collection planned
- [ ] Alerting configured
- [ ] Rollback plan documented

### Security:
- [x] Input sanitization added
- [x] URL validation implemented
- [x] Version conflict detection added
- [ ] Security audit completed
- [ ] CSRF protection verified

---

## 🎓 Known Limitations

These issues remain and are tracked for future sprints:

1. **No unit tests yet** - Manual testing only
2. **No telemetry** - Can't measure real-world performance
3. **Auth token not encrypted** - Security concern for future
4. **Global state not refactored** - Hard to test individual components
5. **No schema migration** - Breaking changes require reset
6. **No CSRF protection** - Low risk but should add

---

## 📞 Support

If tests reveal issues:
1. Check errorLogger: `chrome.runtime.sendMessage({ type: 'GET_ERROR_LOG' })`
2. Export state: Open DevTools → Application → Storage → Export
3. File bug report with logs and reproduction steps

---

**Happy Testing!** 🧪
