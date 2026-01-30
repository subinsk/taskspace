import type { EntityId } from '../shared/models/types';
import { storageService } from '../shared/storage';

export const tabControl = {
    async focusGroup(groupId: EntityId): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;

        console.log(`Focusing group: ${groupId}`);

        // 1. Get all tabs mapped to this group
        const subGroups = Object.values(state.serverState.subGroups).filter(sg => sg.groupId === groupId);
        const subGroupIds = new Set(subGroups.map(sg => sg.id));

        const relevantTabs = Object.values(state.serverState.tabs).filter(t => subGroupIds.has(t.subGroupId));
        const relevantChromeTabIds = relevantTabs.map(t => t.chromeTabId);

        // 2. Validate availability of these tabs in Chrome
        const currentTabs = await chrome.tabs.query({});
        const currentTabMap = new Map(currentTabs.map(t => [t.id, t]));

        const validChromeTabIds = relevantChromeTabIds.filter(id => currentTabMap.has(id));

        if (validChromeTabIds.length === 0) {
            console.log('No valid tabs to focus for this group.');
            return;
        }

        // 3. Create or Update a Tab Group for this Context
        try {
            // Group valid tabs (chrome.tabs.group takes array, needs at least one)
            // Cast to required tuple type since we checked length > 0
            const tabIds = validChromeTabIds as [number, ...number[]];

            const groupIdChrome = await chrome.tabs.group({ tabIds });

            // Get group details to update title/color
            const group = state.serverState.groups[groupId];
            await chrome.tabGroups.update(groupIdChrome, {
                collapsed: false,
                title: group?.title || 'Context',
                color: 'blue' // mapped from group.color
            });

            // Focus the first tab
            const firstTabId = validChromeTabIds[0];
            await chrome.tabs.update(firstTabId, { active: true });

            // Collapse other groups
            const allGroups = await chrome.tabGroups.query({});
            for (const g of allGroups) {
                if (g.id !== groupIdChrome) {
                    await chrome.tabGroups.update(g.id, { collapsed: true });
                }
            }

        } catch (e) {
            console.warn('Tab grouping failed:', e);
        }
    },

    async focusSubGroup(subGroupId: EntityId): Promise<void> {
        const state = await storageService.getLocalState();
        if (!state) return;

        const subGroup = state.serverState.subGroups[subGroupId];
        if (subGroup) {
            await this.focusGroup(subGroup.groupId);
        }
    }
};
