/**
 * FIX #27: Integration tests - domain index (tabs by group)
 */
import { describe, it, expect } from 'vitest';
import { buildTabsByGroupIndex } from '../../src/shared/utils/domainIndex';
import type { DomainState, TabItem } from '../../src/shared/models/types';

function makeTab(id: string, groupId: string, chromeTabId = 0): TabItem {
    return {
        id,
        chromeTabId,
        title: 'Tab',
        url: 'https://example.com',
        groupId,
        createdAt: Date.now(),
    };
}

describe('buildTabsByGroupIndex', () => {
    it('returns empty map for empty state', () => {
        const state: DomainState = { workspaces: {}, groups: {}, tabs: {} };
        const index = buildTabsByGroupIndex(state);
        expect(index.size).toBe(0);
    });

    it('groups tabs by groupId', () => {
        const state: DomainState = {
            workspaces: {},
            groups: {},
            tabs: {
                't1': makeTab('t1', 'g1', 1),
                't2': makeTab('t2', 'g1', 2),
                't3': makeTab('t3', 'g2', 3),
            },
        };
        const index = buildTabsByGroupIndex(state);
        expect(index.size).toBe(2);
        expect(index.get('g1')).toHaveLength(2);
        expect(index.get('g2')).toHaveLength(1);
        expect(index.get('g1')!.map(t => t.id).sort()).toEqual(['t1', 't2']);
        expect(index.get('g2')![0].id).toBe('t3');
    });

    it('returns new map each time (no shared reference)', () => {
        const state: DomainState = {
            workspaces: {},
            groups: {},
            tabs: { 't1': makeTab('t1', 'g1') },
        };
        const a = buildTabsByGroupIndex(state);
        const b = buildTabsByGroupIndex(state);
        expect(a).not.toBe(b);
        expect(a.get('g1')).not.toBe(b.get('g1'));
    });
});
