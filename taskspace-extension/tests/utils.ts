import { DomainState } from '../src/shared/models/types';

export const createMockState = (): DomainState => ({
    workspaces: {},
    groups: {},
    subGroups: {},
    tabs: {},
    activeWorkspaceId: undefined
});
