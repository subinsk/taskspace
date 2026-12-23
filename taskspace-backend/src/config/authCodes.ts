/**
 * One-time auth codes for redirect flow (no token in URL).
 * Code -> { token, user }; TTL 5 minutes; single use.
 */
const TTL_MS = 5 * 60 * 1000;

interface StoredAuth {
    token: string;
    user: { id: string; email?: string; name?: string | null; avatar_url?: string | null };
    expiresAt: number;
}

const store = new Map<string, StoredAuth>();

function cleanup(): void {
    const now = Date.now();
    for (const [code, v] of store.entries()) {
        if (v.expiresAt < now) store.delete(code);
    }
}

export function issueAuthCode(token: string, user: StoredAuth['user']): string {
    cleanup();
    const code = crypto.randomUUID().replace(/-/g, '');
    store.set(code, {
        token,
        user,
        expiresAt: Date.now() + TTL_MS,
    });
    return code;
}

export function consumeAuthCode(code: string): { token: string; user: StoredAuth['user'] } | null {
    const entry = store.get(code);
    if (!entry) return null;
    store.delete(code);
    if (entry.expiresAt < Date.now()) return null;
    return { token: entry.token, user: entry.user };
}
