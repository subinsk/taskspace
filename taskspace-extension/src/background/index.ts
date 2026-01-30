import { type ExtensionMessage, MessageType } from '../shared/messages/types';
import { tabControl } from './tabControl';
import { SyncManager } from './sync/syncManager';
import { MigrationManager } from './migrations';
import { tabTracker } from './tabTracker';


chrome.runtime.onInstalled.addListener(async (details: chrome.runtime.InstalledDetails) => {
    console.log('Taskspace installed/updated.');

    // Run Migrations
    await MigrationManager.run(details.reason as string, details.previousVersion);

    await SyncManager.getInstance().init();
    tabTracker.init();
});

chrome.runtime.onStartup.addListener(async () => {
    await SyncManager.getInstance().init();
    tabTracker.init();
});

// Handle new window creation - disabled for web-based architecture
// Users will manually open the website when needed
/*
chrome.windows.onCreated.addListener(async (window) => {
    // Only handle normal browser windows
    if (window.type !== 'normal') return;

    // Check if Taskspace tab already exists in any window
    const existingTab = await findTaskspaceTab();

    if (!existingTab && window.id) {
        // Create new pinned Taskspace tab
        await createTaskspaceTab(window.id);
        console.log('Taskspace tab created for new window');
    }
});
*/

// Handle extension icon click - open website
chrome.action.onClicked.addListener(async () => {
    const websiteUrl = 'http://localhost:3000/login';

    // Check if TaskSpace website is already open
    const tabs = await chrome.tabs.query({});
    const existingTab = tabs.find(tab => tab.url?.startsWith(websiteUrl));

    if (existingTab && existingTab.id && existingTab.windowId) {
        // Focus existing website tab
        await chrome.tabs.update(existingTab.id, { active: true });
        await chrome.windows.update(existingTab.windowId, { focused: true });
        console.log('Focused existing TaskSpace website tab');
    } else {
        // Open website in new tab
        await chrome.tabs.create({ url: websiteUrl });
        console.log('Opened TaskSpace website');
    }
});

// Message Listener
chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
    (async () => {
        try {
            switch (message.type) {
                case MessageType.GET_INITIAL_STATE:
                    // Return derived state (Optimistic)
                    const state = await SyncManager.getInstance().getDerivedState();
                    sendResponse(state);
                    break;
                case MessageType.FOCUS_GROUP:
                    if (message.payload && message.payload.groupId) {
                        await tabControl.focusGroup(message.payload.groupId);
                        sendResponse({ success: true });
                    }
                    break;
                case MessageType.FOCUS_SUBGROUP:
                    if (message.payload && (message as any).payload.subGroupId) {
                        await tabControl.focusSubGroup((message as any).payload.subGroupId);
                        sendResponse({ success: true });
                    }
                    break;
                case MessageType.UI_INTENT:
                    if (message.payload) {
                        // We need to queue this intent via SyncManager -> IntentQueue
                        // Assuming SyncManager has a method for this.
                        // For now, let's look at SyncManager.
                        await SyncManager.getInstance().handleLocalMutation(message.payload);
                        sendResponse({ success: true });
                    }
                    break;
                default:
                    console.warn('Unknown message:', message);
                    sendResponse({ error: 'Unknown message type' });
            }
        } catch (err) {
            console.error('Error handling message:', err);
            sendResponse({ error: (err as any).message });
        }
    })();
    return true; // Keep listener alive for async response
});

// External Message Listener - for website communication
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    console.log('External message received from:', sender.url, message);

    (async () => {
        try {
            // Handle messages from the website
            switch (message.type) {
                case 'PING':
                    sendResponse({ success: true, message: 'Extension is installed' });
                    break;
                case 'GET_TABS':
                    const tabs = await chrome.tabs.query({ currentWindow: true });
                    sendResponse({ success: true, tabs });
                    break;
                case 'CLOSE_TAB':
                    if (message.tabId) {
                        await chrome.tabs.remove(message.tabId);
                        sendResponse({ success: true });
                    } else {
                        sendResponse({ success: false, error: 'No tabId provided' });
                    }
                    break;
                case 'GET_INITIAL_STATE':
                    const state = await SyncManager.getInstance().getDerivedState();
                    sendResponse({ success: true, state });
                    break;
                default:
                    sendResponse({ success: false, error: 'Unknown message type' });
            }
        } catch (error) {
            console.error('Error handling external message:', error);
            sendResponse({ success: false, error: (error as Error).message });
        }
    })();

    return true; // Keep listener alive for async response
});
