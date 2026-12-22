import { CONFIG } from '../../shared/constants';
import type { Mutation, MutationResult } from '../../shared/models/types';

export interface ActiveContext {
    workspaceId: string | null;
    groupId: string | null;
}

export interface WorkspaceTreeTab {
    id: string;
    title: string;
    url: string;
    favicon: string | null;
    order_index: number;
}

export interface WorkspaceTreeGroup {
    id: string;
    title: string;
    tabs: WorkspaceTreeTab[];
}

export interface WorkspaceTree {
    workspace: { id: string; title: string };
    groups: WorkspaceTreeGroup[];
}

/** The server answered, but refused the request. */
export class ApiError extends Error {
    readonly status: number;
    readonly body: { error?: string; conflict?: { version?: number } };

    constructor(status: number, body: ApiError['body'] = {}) {
        super(`Request failed: ${status} ${body.error ?? ''}`.trim());
        this.status = status;
        this.body = body;
    }
}

export class ApiClient {
    // FIX #21: Prefer session storage (cleared when browser closes); fallback to local for existing sessions
    private static async getToken(): Promise<string | null> {
        if (chrome.storage?.session) {
            const session = await chrome.storage.session.get(CONFIG.STORAGE_KEYS.AUTH_TOKEN);
            const token = session[CONFIG.STORAGE_KEYS.AUTH_TOKEN] as string | undefined;
            if (token) return token;
        }
        const local = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.AUTH_TOKEN);
        return (local[CONFIG.STORAGE_KEYS.AUTH_TOKEN] as string | undefined) ?? null;
    }

    static async isSignedIn(): Promise<boolean> {
        return (await this.getToken()) !== null;
    }

    private static async getAuthHeaders(): Promise<Record<string, string>> {
        const token = await this.getToken();
        if (!token) throw new ApiError(401, { error: 'Not signed in' });
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
        };
    }

    /** A hung request must not hold up later ones. Retrying is the sync queue's job. */
    private static fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
        return fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
    }

    static async getActiveContext(): Promise<ActiveContext | null> {
        const token = await this.getToken();
        if (!token) return null;
        const response = await fetch(`${CONFIG.API_BASE_URL}/users/me/active-context`, {
            headers: { 'Authorization': `Bearer ${token}` },
        });
        if (!response.ok) return null;
        const data = await response.json();
        return {
            workspaceId: data.workspaceId ?? null,
            groupId: data.groupId ?? null,
        };
    }

    static async getWorkspaceTree(workspaceId: string): Promise<WorkspaceTree | null> {
        const token = await this.getToken();
        if (!token) return null;
        const response = await fetch(`${CONFIG.API_BASE_URL}/workspaces/${workspaceId}/tree`, {
            headers: { 'Authorization': `Bearer ${token}` },
        });
        if (!response.ok) return null;
        return await response.json();
    }

    static async syncMutations(mutations: Mutation[]): Promise<{ results: MutationResult[], timestamp: number }> {
        const headers = await this.getAuthHeaders();
        
        // FIX #22: Custom header for mutate (CSRF-style: only our client sends this)
        const mutateHeaders = { ...headers, 'X-Client': 'TaskSpace-Extension' };
        const response = await this.fetchWithTimeout(`${CONFIG.API_BASE_URL}/sync/mutate`, {
            method: 'POST',
            headers: mutateHeaders,
            body: JSON.stringify({ mutations })
        });

        if (!response.ok) {
            throw new ApiError(response.status, await response.json().catch(() => ({})));
        }

        return await response.json();
    }

    /** Everything the user has saved, or null if signed out or unreachable. */
    static async pullAll(): Promise<{
        changes: {
            workspaces: any[];
            groups: any[];
            tabs: any[];
        };
        timestamp: number;
    } | null> {
        try {
            const token = await this.getToken();
            if (!token) return null;

            const response = await this.fetchWithTimeout(`${CONFIG.API_BASE_URL}/sync/pull?since=0`, {
                headers: { 'Authorization': `Bearer ${token}` },
            });
            if (!response.ok) {
                console.error('[API] Pull failed:', response.status);
                return null;
            }
            return await response.json();
        } catch (error) {
            console.error('[API] Pull error:', error);
            return null;
        }
    }
}
