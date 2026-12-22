import { describe, it, expect } from 'vitest';
import type { DomainState, Group, Workspace, TabItem } from '../../src/shared/models/types';

describe('Domain Logic: Hierarchy', () => {
    it('should have valid Group shape', () => {
        const mockGroup: Group = {
            id: 'g-1',
            workspaceId: 'w-1',
            title: 'Test Group',
            order: 0,
            createdAt: Date.now()
        };
        expect(mockGroup.workspaceId).toBeTruthy();
        expect(mockGroup.title).toBe('Test Group');
    });

    it('should have valid Workspace shape', () => {
        const mockWorkspace: Workspace = {
            id: 'w-1',
            title: 'Test Workspace',
            order: 0,
            createdAt: Date.now()
        };
        expect(mockWorkspace.title).toBeTruthy();
    });

    it('should have valid TabItem with groupId', () => {
        const mockTab: TabItem = {
            id: 't-1',
            title: 'Tab',
            url: 'https://example.com',
            groupId: 'g-1',
            order: 0,
            version: 1,
            createdAt: Date.now()
        };
        expect(mockTab.groupId).toBe('g-1');
    });

    it('should have DomainState with workspaces, groups, tabs only', () => {
        const state: DomainState = {
            workspaces: {},
            groups: {},
            tabs: {}
        };
        expect(Object.keys(state)).toEqual(expect.arrayContaining(['workspaces', 'groups', 'tabs']));
    });
});
