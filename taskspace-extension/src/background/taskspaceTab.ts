import { CONFIG } from '../shared/constants';
import { MessageType } from '../shared/messages/types';
import { isTaskSpaceUrl } from '../shared/utils/taskspaceUrl';

/** The app if it is open, otherwise any page of the website. */
async function findTaskSpace(): Promise<chrome.tabs.Tab | undefined> {
    const pages = (await chrome.tabs.query({})).filter((tab) => isTaskSpaceUrl(tab.url || tab.pendingUrl));
    return pages.find((tab) => tab.url && new URL(tab.url).pathname.startsWith('/app')) ?? pages[0];
}

/** Bring the pinned TaskSpace tab to the front, opening it if needed. Returns its window. */
export async function showTaskSpace(): Promise<number | undefined> {
    const existing = await findTaskSpace();
    if (existing?.id != null) {
        await chrome.tabs.update(existing.id, { active: true, pinned: true });
        await chrome.windows.update(existing.windowId, { focused: true });
        return existing.windowId;
    }
    const created = await chrome.tabs.create({ url: CONFIG.WEBSITE_LOGIN_URL, pinned: true, index: 0, active: true });
    return created.windowId;
}

/** Take the app to one of its pages, or to a dialog such as `#search`. It stays in the background unless asked. */
export async function goTo(path: string, inFront: boolean): Promise<void> {
    const url = CONFIG.WEBSITE_URL + (path.startsWith('#') ? `/app${path}` : path);
    const tab = await findTaskSpace();
    if (tab?.id == null) {
        await chrome.tabs.create({ url, pinned: true, index: 0, active: inFront });
        return;
    }
    if (inFront) await showTaskSpace();
    const heard = await chrome.tabs.sendMessage(tab.id, { type: MessageType.GO_TO, payload: { path } }).catch(() => false);
    if (!heard) await chrome.tabs.update(tab.id, { url });
}
