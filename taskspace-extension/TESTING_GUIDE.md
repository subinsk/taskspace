# Taskspace Extension - Testing Guide

## Quick Start

### 1. Build the Extension
```bash
cd d:/projects/taskspace/taskspace-extension
npm run build
```

### 2. Load in Chrome
1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top-right)
3. Click **Load unpacked**
4. Select the `dist` folder: `d:/projects/taskspace/taskspace-extension/dist`

---

## Testing Workona-Style Behavior

### ✅ Test 1: New Window Auto-Open
**Steps:**
1. Close all Chrome windows
2. Open Chrome (new window)

**Expected:**
- Taskspace tab opens automatically
- Tab is pinned (shows only icon)
- Tab is at position 0 (leftmost)

---

### ✅ Test 2: No Duplicate Tabs
**Steps:**
1. With Taskspace tab open
2. Press `Ctrl+T` (new tab)

**Expected:**
- Regular new tab page appears
- Taskspace does NOT duplicate

---

### ✅ Test 3: Stays Closed When User Closes
**Steps:**
1. Close the Taskspace tab manually
2. Open new tabs (`Ctrl+T`)

**Expected:**
- Taskspace stays closed
- Regular new tabs appear

---

### ✅ Test 4: Reopens on New Window
**Steps:**
1. With Taskspace closed
2. Press `Ctrl+N` (new window)

**Expected:**
- Taskspace tab opens in the new window
- Tab is pinned at position 0

---

### ✅ Test 5: Extension Icon Click (No Tab)
**Steps:**
1. Close Taskspace tab if open
2. Click Taskspace extension icon in toolbar

**Expected:**
- New Taskspace tab opens
- Tab is pinned at position 0

---

### ✅ Test 6: Extension Icon Click (Tab Exists)
**Steps:**
1. With Taskspace tab open
2. Switch to a different tab
3. Click Taskspace extension icon

**Expected:**
- Existing Taskspace tab is focused
- No duplicate tab created

---

## Troubleshooting

### Tab doesn't open on new window
- Check browser console for errors
- Verify extension is loaded in `chrome://extensions/`
- Check background service worker logs

### Tab opens but shows blank page
- Verify build completed successfully
- Check for JavaScript errors in tab console
- Rebuild: `npm run build`

### Extension icon does nothing
- Check if `action.onClicked` listener is registered
- Verify no popup is configured in manifest
- Check background service worker is running

---

## Development Workflow

### Making Changes
```bash
# Make your code changes
npm run build

# Reload extension in Chrome
# Go to chrome://extensions/ and click the reload icon
```

### Hot Reload (Development)
```bash
npm run dev

# Load the extension from the dist folder
# Changes will auto-reload in most cases
```

---

## Expected Behavior Summary

| Scenario | Taskspace Behavior |
|----------|-------------------|
| First Chrome window | Opens automatically, pinned |
| New tab (Taskspace open) | Does NOT open |
| User closes Taskspace | Stays closed |
| New tab (Taskspace closed) | Does NOT open |
| New Chrome window | Opens automatically, pinned |
| Click extension icon (closed) | Opens new pinned tab |
| Click extension icon (open) | Focuses existing tab |
