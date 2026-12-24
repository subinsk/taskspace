import { SyncManager } from './sync/syncManager';
import { tabControl } from './tabControl';
import { tabSession } from './tabSession';
import { goTo } from './taskspaceTab';

/** Keyboard shortcuts that work on every page. Their names and keys are in manifest.json. */
export async function runShortcut(command: string): Promise<void> {
    if (command === 'search') return goTo('#search', true);
    if (command === 'new-space') return goTo('#new-space', true);
    if (command === 'hide-group') {
        await goTo('/app/unsaved', true); // first, so that the window still has a tab
        return tabControl.hideGroup();
    }
    if (command === 'previous-group') {
        const { previousGroupId } = await tabSession.read();
        const group = previousGroupId ? (await SyncManager.getInstance().getDerivedState()).groups[previousGroupId] : undefined;
        // The app does the switch, so that it shows the same group as the browser
        if (group) await goTo(`/app/workspaces/${group.workspaceId}/groups/${group.id}`, false);
    }
}
