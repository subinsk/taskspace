import { CONFIG } from '../../shared/constants';
import type { Mutation, MutationResult } from '../../shared/models/types';

export class ApiClient {
    private static async getToken(): Promise<string> {
        const local = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.AUTH_TOKEN);
        const token = local[CONFIG.STORAGE_KEYS.AUTH_TOKEN] as string | undefined;
        if (!token) {
            throw new Error('No auth token available');
        }
        return token;
    }

    static async syncMutations(mutations: Mutation[]): Promise<{ results: MutationResult[], timestamp: number }> {
        const token = await this.getToken();

        const response = await fetch(`${CONFIG.API_BASE_URL}/sync/mutate`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ mutations })
        });

        if (!response.ok) {
            if (response.status === 401) {
                console.error('Auth failed during sync');
                // Could emit event here
            }
            throw new Error(`Sync failed: ${response.statusText}`);
        }

        return await response.json();
    }
}
