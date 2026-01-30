export interface Entity {
    id: string;
    version: number;
    updatedAt: number; // Timestamp
}

export type MutationType =
    | 'CREATE_WORKSPACE' | 'UPDATE_WORKSPACE' | 'DELETE_WORKSPACE'
    | 'CREATE_GROUP' | 'UPDATE_GROUP' | 'DELETE_GROUP'
    | 'CREATE_SUBGROUP' | 'UPDATE_SUBGROUP' | 'DELETE_SUBGROUP'
    | 'ADD_TAB' | 'UPDATE_TAB' | 'REMOVE_TAB'
    | 'move_tab'; // special case for reordering

export interface Mutation {
    type: MutationType;
    entityId: string;
    version: number; // Expected version (optimistic locking)
    payload: any;
    timestamp: number;
    intentId?: string; // For idempotency
}

export interface MutationResult {
    success: boolean;
    entityId: string;
    newVersion?: number;
    error?: string;
    conflict?: Entity; // Return current server state on conflict
}

export interface SyncResponse {
    mutations: MutationResult[];
    timestamp: number;
}

export type SocketEventType = 'ENTITY_CHANGED' | 'ENTITY_DELETED';

export interface SocketEvent {
    type: SocketEventType;
    entityType: 'workspace' | 'group' | 'subgroup' | 'tab';
    entity: Entity & any; // Full entity data
    mutationId?: string; // ID of mutation that caused this (to ignore self-echo if needed)
}
