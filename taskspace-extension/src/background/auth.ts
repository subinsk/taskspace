import { CONFIG } from '../shared/constants';
import { storageService } from '../shared/storage';
import { SyncManager } from './sync/syncManager';
import { tabControl } from './tabControl';
import { closeHiddenWindow } from './hiddenTabs';
import { exclusive, tabSession } from './tabSession';

const { AUTH_TOKEN, LAST_USER_ID } = CONFIG.STORAGE_KEYS;

/** Follow the website's sign-in state. A missing token means signed out: stop saving tabs. */
export async function setAuth(token: string | undefined, user?: { id?: string }): Promise<void> {
    const changed = await exclusive(async () => {
        if (!token) {
            await chrome.storage.session.remove([AUTH_TOKEN, 'user']);
            await chrome.storage.local.remove([AUTH_TOKEN, 'user']);
            await tabSession.setActiveGroup(null);
            await tabSession.setFocusedGroup(null);
            await tabSession.setPendingFocus(null);
            await tabSession.clearOwnWindows();
            return false;
        }

        const stored = await chrome.storage.local.get([AUTH_TOKEN, LAST_USER_ID]);
        if (user?.id && stored[LAST_USER_ID] && stored[LAST_USER_ID] !== user.id) {
            // A different account: its data must not mix with the previous one's
            await storageService.clearState();
            await tabSession.setAside(Object.keys((await tabSession.read()).tabs).map(Number), true);
            await closeHiddenWindow();
            await tabSession.setFocusedGroup(null);
        }

        const values = { [AUTH_TOKEN]: token, ...(user && { user }) };
        await chrome.storage.session.set(values);
        await chrome.storage.local.set({ ...values, ...(user?.id && { [LAST_USER_ID]: user.id }) });
        return stored[AUTH_TOKEN] !== token;
    });

    const { pendingFocus } = await tabSession.read();
    if (token && pendingFocus) await tabControl.focusGroup(pendingFocus);
    else if (changed) await SyncManager.getInstance().init();
}
