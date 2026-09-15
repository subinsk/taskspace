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

    private static async getAuthHeaders(): Promise<Record<string, string>> {
        const token = await this.getToken();
        if (!token) throw new Error('No auth token available');
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
        };
    }

    // FIX #3: Network timeout and retry logic with exponential backoff
    private static async fetchWithRetry(
        url: string, 
        options: RequestInit, 
        retries = 3
    ): Promise<Response> {
        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout
                
                const response = await fetch(url, {
                    ...options,
                    signal: controller.signal
                });
                
                clearTimeout(timeout);
                
                // Retry on server errors (5xx), not client errors (4xx)
                if (response.status >= 500 && attempt < retries - 1) {
                    const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
                    console.warn(`[API] Server error ${response.status}, retrying in ${delay}ms (attempt ${attempt + 1}/${retries})`);
                    await this.sleep(delay);
                    continue;
                }
                
                return response;
            } catch (err: any) {
                if (err.name === 'AbortError') {
                    console.warn(`[API] Request timeout (attempt ${attempt + 1}/${retries})`);
                }
                if (attempt === retries - 1) {
                    throw new Error(`Network request failed after ${retries} attempts: ${err.message}`);
                }
                const delay = Math.pow(2, attempt) * 1000;
                await this.sleep(delay);
            }
        }
        throw new Error('Max retries exceeded');
    }

    private static sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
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
        
        // FIX #3: Use retry logic
        // FIX #22: Custom header for mutate (CSRF-style: only our client sends this)
        const mutateHeaders = { ...headers, 'X-Client': 'TaskSpace-Extension' };
        const response = await this.fetchWithRetry(`${CONFIG.API_BASE_URL}/sync/mutate`, {
            method: 'POST',
            headers: mutateHeaders,
            body: JSON.stringify({ mutations })
        });

        if (!response.ok) {
            if (response.status === 401) {
                console.error('[API] Auth failed during sync - token may be expired');
                // TODO: Trigger re-login flow
            }
            throw new Error(`Sync failed: ${response.status} ${response.statusText}`);
        }

        return await response.json();
    }

    // FIX #6-7: Pull delta for multi-device sync
    static async pullDelta(since: number): Promise<{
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
            
            const response = await this.fetchWithRetry(
                `${CONFIG.API_BASE_URL}/sync/pull?since=${since}`,
                { 
                    method: 'GET',
                    headers: { 'Authorization': `Bearer ${token}` } 
                }
            );
            
            if (!response.ok) {
                console.error('[API] Pull delta failed:', response.status);
                return null;
            }
            
            return await response.json();
        } catch (error) {
            console.error('[API] Pull delta error:', error);
            return null;
        }
    }
}
