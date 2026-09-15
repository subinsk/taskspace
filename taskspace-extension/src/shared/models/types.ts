export type EntityId = string;
export type Timestamp = number;

export interface TabItem {
    id: EntityId;
    chromeTabId: number;
    title: string;
    url: string;
    favIconUrl?: string;
    groupId: EntityId;
    createdAt: Timestamp;
    version: number;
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
    tabs: Record<EntityId, TabItem>;
    activeWorkspaceId?: EntityId;
}

export type MutationType =
    | 'CREATE_WORKSPACE' | 'UPDATE_WORKSPACE' | 'DELETE_WORKSPACE'
    | 'CREATE_GROUP' | 'UPDATE_GROUP' | 'DELETE_GROUP'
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

// Persisted Local State (schema version for migrations)
export const CURRENT_SCHEMA_VERSION = 1;

export interface LocalState {
    version?: number; // schema version; missing = 0 (legacy)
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
