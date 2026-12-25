import { errorLogger } from '../shared/errorLogger';
import { tabSession } from './tabSession';

/**
 * The open tabs of groups that are not shown wait in one minimized window. They keep running there, so a page comes
 * back exactly as it was left: same scroll position, same half-written text.
 */

/** Move tabs to the end of a window, in this order. */
export async function moveTabs(chromeTabIds: number[], windowId: number | undefined): Promise<void> {
    if (chromeTabIds.length === 0) return;
    try {
        await chrome.tabs.move(chromeTabIds, { windowId, index: -1 });
    } catch {
        // One tab that is gone fails the whole move
        for (const id of chromeTabIds) {
            await chrome.tabs.move(id, { windowId, index: -1 }).catch((err) => errorLogger.log(err as Error, { context: 'move_tab' }));
        }
    }
}

/** Put these tabs out of sight. They stay open and keep belonging to their saved tab. */
export async function hideTabs(chromeTabIds: number[]): Promise<void> {
    let rest = [...chromeTabIds];
    if (rest.length === 0) return;
    const tabs = (await chrome.tabs.query({})).filter((t) => t.id != null && rest.includes(t.id));
    await tabSession.noteLastUsed(Object.fromEntries(tabs.map((t) => [t.id!, t.lastAccessed ?? 0])));
    let { hiddenWindowId } = await tabSession.read();
    if (hiddenWindowId != null) {
        // Minimize it again if someone opened it to look inside
        const usable = await chrome.windows.update(hiddenWindowId, { state: 'minimized' }).catch(() => null);
        if (!usable) hiddenWindowId = null;
    }

    while (hiddenWindowId == null && rest.length > 0) {
        const [first, ...others] = rest;
        rest = others;
        // Never add focused: false. On a Mac in full screen, Chrome (seen in 159) then shows the window and switches to it.
        const created = await chrome.windows.create({ tabId: first, state: 'minimized' })
            .catch((err) => void errorLogger.log(err as Error, { context: 'hide_tab' }));
        if (created?.id == null) continue;
        hiddenWindowId = created.id;
        await tabSession.setHiddenWindow(created.id);
        // Chrome ignores the wish above when it was started with a fixed window size, and a Mac takes a moment
        if (created.state !== 'minimized') await chrome.windows.update(created.id, { state: 'minimized' });
    }
    if (hiddenWindowId != null) await moveTabs(rest, hiddenWindowId);
}

/** Close the hidden window with everything in it. The tabs stay saved. */
export async function closeHiddenWindow(): Promise<void> {
    const { hiddenWindowId } = await tabSession.read();
    if (hiddenWindowId == null) return;
    await tabSession.setHiddenWindow(null);
    await chrome.windows.remove(hiddenWindowId).catch(() => {});
}
