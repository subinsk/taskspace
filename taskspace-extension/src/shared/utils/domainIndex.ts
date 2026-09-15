/**
 * FIX #14: Build indices over domain state to avoid O(n) loops in hot paths.
 */
import type { DomainState, TabItem } from '../models/types';

/**
 * Build a map groupId -> TabItem[] so focusGroup can get tabs by group in O(1).
 */
export function buildTabsByGroupIndex(state: DomainState): Map<string, TabItem[]> {
    const map = new Map<string, TabItem[]>();
    for (const tab of Object.values(state.tabs)) {
        const gid = tab.groupId;
        if (!map.has(gid)) map.set(gid, []);
        map.get(gid)!.push(tab);
    }
    return map;
}
