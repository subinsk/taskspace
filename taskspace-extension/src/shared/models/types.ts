export type EntityId = string;
export type Timestamp = number;

export const SubGroupStatus = {
    ACTIVE: 'ACTIVE',
    PAUSED: 'PAUSED',
    DONE: 'DONE',
} as const;
export type SubGroupStatus = typeof SubGroupStatus[keyof typeof SubGroupStatus];

export interface TabItem {
    id: EntityId;
    chromeTabId: number;
    title: string;
    url: string;
    favIconUrl?: string;
    subGroupId: EntityId;
    createdAt: Timestamp;
}

export interface SubGroup {
    id: EntityId;
    groupId: EntityId;
    title: string;
    status: SubGroupStatus;
    order: number;
    createdAt: Timestamp;
}

export interface Group {
    id: EntityId;
    workspaceId: EntityId;
    title: string;
    order: number;
    createdAt: Timestamp;
    // Visual metadata can be added here (color, icon)
    color?: string;
}

export interface Workspace {
    id: EntityId;
    title: string;
    order: number;
    createdAt: Timestamp;
    // Identifying context (e.g. "Work", "Personal")
    icon?: string;
}

// State container for the entire application (Domain Data)
export interface DomainState {
    workspaces: Record<EntityId, Workspace>;
    groups: Record<EntityId, Group>;
    subGroups: Record<EntityId, SubGroup>;
    tabs: Record<EntityId, TabItem>;
    activeWorkspaceId?: EntityId;
}

export type MutationType =
    | 'CREATE_WORKSPACE' | 'UPDATE_WORKSPACE' | 'DELETE_WORKSPACE'
    | 'CREATE_GROUP' | 'UPDATE_GROUP' | 'DELETE_GROUP'
    | 'CREATE_SUBGROUP' | 'UPDATE_SUBGROUP' | 'DELETE_SUBGROUP'
    | 'ADD_TAB' | 'UPDATE_TAB' | 'REMOVE_TAB'
    | 'MOVE_TAB';

export interface Mutation {
    type: MutationType;
    entityId: EntityId;
    version: number;
    payload: any;
    timestamp: Timestamp;
    intentId?: string;
}

export interface Intent {
    id: string; // Unique Intent ID (UUID)
    mutation: Mutation;
    status: 'PENDING' | 'SYNCING' | 'FAILED';
    retries: number;
    createdAt: Timestamp;
}

// Persisted Local State
export interface LocalState {
    serverState: DomainState; // authoritative state from server
    pendingIntents: Intent[]; // local mutations waiting to sync
    lastSyncTimestamp: Timestamp;
}

// for backward compatibility or UI projection
export type AppState = DomainState;

export interface MutationResult {
    success: boolean;
    entityId: EntityId;
    newVersion?: number;
    error?: string;
    conflict?: any; // Simplify for now
}
