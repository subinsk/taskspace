// Content script to bridge Extension and Page
// NOTE: We cannot inject inline scripts due to CSP.
// We essentially rely on the page sending a "GET_TASKSPACE_EXTENSION_ID" message.

import { MessageType } from '../shared/messages/types';
import { CONFIG } from '../shared/constants';

let EXTENSION_ID: string;
let isContextInvalidated = false;

try {
    EXTENSION_ID = chrome.runtime.id;
    console.log('[TaskSpace Content] Loaded. ID:', EXTENSION_ID);
} catch (error) {
    console.error('[TaskSpace Content] Failed to get extension ID:', error);
    EXTENSION_ID = '';
    isContextInvalidated = true;
}

/**
 * Check if the extension context is still valid.
 * Returns true if valid, false if invalidated (extension was reloaded).
 */
function checkExtensionContext(): boolean {
    if (isContextInvalidated) return false;
    
    try {
        // Try to access chrome.runtime.id to verify context is valid
        void chrome.runtime.id;
        return true;
    } catch (error) {
        isContextInvalidated = true;
        console.warn('[TaskSpace Content] Extension context invalidated. Please reload this page.');
        
        // Notify the page that extension needs reload
        window.postMessage({
            type: 'TASKSPACE_EXTENSION_CONTEXT_INVALIDATED',
            message: 'Extension was reloaded. Please refresh this page.'
        }, '*');
        
        return false;
    }
}

/**
 * Safely send a message to the background script with error handling.
 */
async function safeSendMessage(message: any): Promise<any> {
    if (!checkExtensionContext()) {
        throw new Error('Extension context invalidated');
    }
    
    try {
        return await chrome.runtime.sendMessage(message);
    } catch (error: any) {
        // Check if it's a context invalidation error (suppress logging)
        const errorMsg = error?.message || '';
        if (errorMsg.includes('Extension context invalidated') || 
            errorMsg.includes('Could not establish connection') ||
            errorMsg.includes('The message port closed')) {
            isContextInvalidated = true;
            checkExtensionContext(); // This will notify the page (only once)
            // Don't throw - just return empty result to prevent console spam
            return null;
        }
        throw error;
    }
}

// Listen for requests from the page (bi-directional messaging)
// Content Scripts share the DOM and window messaging bus with the page
window.addEventListener('message', (event) => {
    // We strictly check the source to be the window itself
    if (event.source !== window) return;

    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'GET_TASKSPACE_EXTENSION_ID') {
        console.log('[TaskSpace Content] Received GET_TASKSPACE_EXTENSION_ID');
        window.postMessage({
            type: 'TASKSPACE_EXTENSION_READY',
            extensionId: EXTENSION_ID
        }, '*');
        console.log('[TaskSpace Content] Sent TASKSPACE_EXTENSION_READY');
    } else if (data.type === 'TASKSPACE_SET_AUTH_TOKEN') {
        // Website (logged-in user) sends token so the extension can call the API (e.g. sync new tabs)
        if (!checkExtensionContext()) return;
        
        const token = data.token as string | undefined;
        const user = data.user;
        try {
            if (token) {
                // FIX #21: Store token in session storage (cleared on browser close); fallback sync to local for older clients
                const payload = { [CONFIG.STORAGE_KEYS.AUTH_TOKEN]: token, ...(user != null && { user }) };
                if (chrome.storage?.session) {
                    chrome.storage.session.set(payload, () => {
                        console.log('[TaskSpace Content] Auth token stored in session');
                    });
                }
                chrome.storage.local.set(payload, () => {});
            } else {
                chrome.storage.session?.remove?.([CONFIG.STORAGE_KEYS.AUTH_TOKEN, 'user'], () => {});
                chrome.storage.local.remove([CONFIG.STORAGE_KEYS.AUTH_TOKEN, 'user'], () => {});
            }
        } catch (error) {
            console.error('[TaskSpace Content] Failed to set auth token:', error);
        }
    } else if (data.type === 'TASKSPACE_OPEN_OR_FOCUS_TAB' && typeof data.url === 'string') {
        safeSendMessage({
            type: MessageType.OPEN_OR_FOCUS_TAB,
            payload: { url: data.url }
        }).then((response) => {
            window.postMessage({ type: 'TASKSPACE_OPEN_OR_FOCUS_TAB_RESULT', success: response?.success ?? true }, '*');
        }).catch(() => {
            window.postMessage({ type: 'TASKSPACE_OPEN_OR_FOCUS_TAB_RESULT', success: false }, '*');
        });
    } else if (data.type === 'TASKSPACE_SET_ACTIVE_GROUP') {
        // Page tells us which group is "active" — new tabs will be added here.
        // Uses SET_ACTIVE_GROUP (not FOCUS_GROUP) so only activeGroupId is updated;
        // no tab close/reopen is triggered on every navigation.
        const groupId = data.groupId as string | undefined;
        safeSendMessage({
            type: MessageType.SET_ACTIVE_GROUP,
            payload: { groupId: groupId ?? null }
        }).then(() => {
            console.log('[TaskSpace Content] Sent SET_ACTIVE_GROUP:', groupId ?? null);
        }).catch((err) => {
            if (!isContextInvalidated) {
                console.warn('[TaskSpace Content] Failed to send SET_ACTIVE_GROUP:', err);
            }
        });
    } else if (data.type === 'TASKSPACE_GET_OPEN_TABS') {
        // chrome.tabs is only available in background; delegate via messaging
        safeSendMessage({ type: MessageType.GET_OPEN_TABS }).then((res) => {
            window.postMessage({ type: 'TASKSPACE_OPEN_TABS_RESULT', tabs: res?.tabs ?? [] }, '*');
        }).catch((err) => {
            // Don't spam console if extension was reloaded
            if (!isContextInvalidated) {
                console.warn('[TaskSpace Content] Failed to get tabs:', err);
            }
            window.postMessage({ type: 'TASKSPACE_OPEN_TABS_RESULT', tabs: [] }, '*');
        });
    } else if (data.type === 'TASKSPACE_GET_OPEN_TABS_BY_WINDOW') {
        safeSendMessage({ type: MessageType.GET_OPEN_TABS_BY_WINDOW }).then((res) => {
            window.postMessage({ type: 'TASKSPACE_OPEN_TABS_BY_WINDOW_RESULT', windows: res?.windows ?? [] }, '*');
        }).catch((err) => {
            // Don't spam console if extension was reloaded
            if (!isContextInvalidated) {
                console.warn('[TaskSpace Content] Failed to get tabs by window:', err);
            }
            window.postMessage({ type: 'TASKSPACE_OPEN_TABS_BY_WINDOW_RESULT', windows: [] }, '*');
        });
    } else if (data.type === 'TASKSPACE_FOCUS_TAB_BY_ID' && typeof data.tabId === 'number') {
        safeSendMessage({ type: MessageType.FOCUS_TAB_BY_ID, payload: { tabId: data.tabId } }).then((res) => {
            window.postMessage({ type: 'TASKSPACE_FOCUS_TAB_RESULT', success: res?.success ?? false }, '*');
        }).catch((err) => {
            console.warn('[TaskSpace Content] Failed to focus tab:', err);
            window.postMessage({ type: 'TASKSPACE_FOCUS_TAB_RESULT', success: false }, '*');
        });
    } else if (data.type === 'TASKSPACE_RELOAD_TABS' && Array.isArray(data.tabIds)) {
        const tabIds = data.tabIds as number[];
        safeSendMessage({ type: MessageType.RELOAD_TABS, payload: { tabIds } }).then(() => {
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: true }, '*');
        }).catch((err) => {
            console.warn('[TaskSpace Content] Reload tabs failed:', err);
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: false }, '*');
        });
    } else if (data.type === 'TASKSPACE_CLOSE_TABS' && Array.isArray(data.tabIds)) {
        const tabIds = data.tabIds as number[];
        safeSendMessage({ type: MessageType.CLOSE_TABS, payload: { tabIds } }).then(() => {
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: true }, '*');
        }).catch((err) => {
            console.warn('[TaskSpace Content] Close tabs failed:', err);
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: false }, '*');
        });
    } else if (data.type === 'TASKSPACE_CLOSE_TABS_BY_ENTITY' && Array.isArray(data.entityIds)) {
        const entityIds = data.entityIds as string[];
        safeSendMessage({ type: MessageType.CLOSE_TABS_BY_ENTITY, payload: { entityIds } }).then((res) => {
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: res?.success ?? true }, '*');
        }).catch((err) => {
            console.warn('[TaskSpace Content] Close tabs by entity failed:', err);
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: false }, '*');
        });
    } else if (data.type === 'TASKSPACE_SUSPEND_TABS' && Array.isArray(data.tabIds)) {
        const tabIds = data.tabIds as number[];
        safeSendMessage({ type: MessageType.SUSPEND_TABS, payload: { tabIds } }).then(() => {
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: true }, '*');
        }).catch(() => window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: false }, '*'));
    } else if (data.type === 'TASKSPACE_CLOSE_DUPLICATE_TABS' && Array.isArray(data.urls)) {
        const urls = data.urls as string[];
        safeSendMessage({ type: MessageType.CLOSE_DUPLICATE_TABS, payload: { urls } }).then(() => {
            window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: true }, '*');
        }).catch(() => window.postMessage({ type: 'TASKSPACE_BULK_TABS_RESULT', success: false }, '*'));
    } else if (data.type === 'TASKSPACE_FOCUS_GROUP' && typeof data.groupId === 'string') {
        safeSendMessage({
            type: MessageType.FOCUS_GROUP,
            payload: { groupId: data.groupId }
        }).then((res) => {
            window.postMessage({ type: 'TASKSPACE_FOCUS_GROUP_RESULT', success: res?.success ?? false }, '*');
        }).catch((err) => {
            if (!isContextInvalidated) console.warn('[TaskSpace Content] Failed to send FOCUS_GROUP:', err);
            window.postMessage({ type: 'TASKSPACE_FOCUS_GROUP_RESULT', success: false }, '*');
        });
    }
});

// Broadcast immediately once on load, just in case
// (The page might be listening already if it loaded first)
if (checkExtensionContext()) {
    window.postMessage({
        type: 'TASKSPACE_EXTENSION_READY',
        extensionId: EXTENSION_ID
    }, '*');
    console.log('[TaskSpace Content] Broadcasted initial READY');
}
