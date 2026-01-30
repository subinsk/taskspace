# Local Extension Testing Guide

Complete guide to build and load the TaskSpace Chrome extension locally for testing and development.

---

## Prerequisites
- Google Chrome browser
- Node.js installed (v20 or higher)
- TaskSpace extension source code

---

## Step 1: Build the Extension

### Navigate to Extension Directory
```bash
cd taskspace-extension
```

### Install Dependencies (if not already done)
```bash
npm install
```

### Build the Extension
```bash
npm run build
```

This will:
- Compile TypeScript to JavaScript
- Bundle all assets using Vite
- Generate the `dist` folder with the extension files

> [!NOTE]
> The build process typically takes 2-5 seconds. You should see output confirming successful compilation.

---

## Step 2: Load Extension in Chrome

### Open Chrome Extensions Page
1. Open Google Chrome
2. Navigate to `chrome://extensions/`
3. Or click the three-dot menu → **Extensions** → **Manage Extensions**

### Enable Developer Mode
1. Toggle **Developer mode** switch in the top-right corner
2. This reveals additional options for loading unpacked extensions

### Load Unpacked Extension
1. Click **Load unpacked** button (top-left)
2. Navigate to your extension directory
3. Select the `dist` folder inside `taskspace-extension`
4. Click **Select Folder**

> [!IMPORTANT]
> You must select the `dist` folder, NOT the root `taskspace-extension` folder. The `dist` folder contains the built extension files.

---

## Step 3: Verify Installation

### Check Extension Card
You should see a card for **Taskspace** with:
- Extension icon
- Name: "Taskspace"
- Version: "1.0.0"
- Description: "Context-first tab manager"
- Status: **Enabled** (blue toggle)

### Pin Extension (Optional)
1. Click the puzzle piece icon in Chrome toolbar
2. Find **Taskspace** in the list
3. Click the pin icon to keep it visible in the toolbar

---

## Step 4: Test Extension Features

### Test Popup
1. Click the Taskspace icon in the Chrome toolbar
2. The popup should open with your extension UI

### Test Side Panel
1. Right-click the Taskspace icon
2. Select **Open side panel** (if available)
3. Or use the keyboard shortcut if configured

### Test Background Service Worker
1. Go to `chrome://extensions/`
2. Find Taskspace extension card
3. Click **service worker** link under "Inspect views"
4. This opens DevTools for the background script
5. Check console for any errors

### Test Permissions
The extension has the following permissions:
- **tabs**: Access to tab information
- **storage**: Local data storage
- **activeTab**: Access to currently active tab
- **sidePanel**: Side panel functionality

---

## Step 5: Development Workflow

### Making Changes
After modifying the source code:

1. **Rebuild the extension**:
   ```bash
   npm run build
   ```

2. **Reload the extension in Chrome**:
   - Go to `chrome://extensions/`
   - Find Taskspace card
   - Click the **reload icon** (circular arrow)
   - Or press `Ctrl+R` (Windows/Linux) / `Cmd+R` (Mac) while on the extensions page

> [!TIP]
> You don't need to remove and re-add the extension. Just rebuild and reload.

### Development Mode (Watch Mode)
For faster development, you can use a file watcher (if configured):
```bash
npm run dev
```

This will automatically rebuild when you save changes, but you'll still need to manually reload the extension in Chrome.

---

## Debugging Tips

### View Console Logs

**For Popup/Side Panel:**
1. Right-click on the popup or side panel
2. Select **Inspect**
3. Check the Console tab

**For Background Service Worker:**
1. Go to `chrome://extensions/`
2. Click **service worker** link
3. Check the Console tab

### Common Issues

#### Extension Not Loading
- ✅ Verify you selected the `dist` folder, not the root folder
- ✅ Check that `npm run build` completed successfully
- ✅ Look for errors in the Chrome extensions page

#### Changes Not Appearing
- ✅ Rebuild the extension: `npm run build`
- ✅ Reload the extension in Chrome
- ✅ Hard refresh the page if testing content scripts: `Ctrl+Shift+R`

#### Service Worker Errors
- ✅ Check the service worker console for errors
- ✅ Verify manifest.json permissions are correct
- ✅ Ensure background script path is correct in manifest

#### Icons Not Showing
- ✅ Verify icon files exist in `dist/icons/` folder
- ✅ Check manifest.json icon paths
- ✅ Rebuild the extension

---

## Testing Checklist

- [ ] Extension loads without errors
- [ ] Extension icon appears in toolbar
- [ ] Popup opens when clicking icon
- [ ] Side panel opens (if applicable)
- [ ] Background service worker runs without errors
- [ ] Tab management features work
- [ ] Storage/sync features work
- [ ] No console errors in any context

---

## Packaging for Distribution

Once testing is complete, create a production build:

```bash
npm run package
```

This creates `extension.zip` ready for:
- Chrome Web Store submission
- Manual distribution
- Backup/archival

---

## Uninstalling

To remove the extension:
1. Go to `chrome://extensions/`
2. Find Taskspace card
3. Click **Remove**
4. Confirm removal

---

## Additional Resources

- [Chrome Extension Documentation](https://developer.chrome.com/docs/extensions/)
- [Manifest V3 Migration Guide](https://developer.chrome.com/docs/extensions/mv3/intro/)
- [Debugging Extensions](https://developer.chrome.com/docs/extensions/mv3/tut_debugging/)
