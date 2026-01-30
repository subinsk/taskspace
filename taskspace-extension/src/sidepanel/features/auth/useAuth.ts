import { useState, useEffect } from 'react';
import { CONFIG } from '../../../shared/constants';

// Simple user type for now
interface User {
    id: string;
    email: string;
    name?: string;
    avatar_url?: string;
}

export const useAuth = () => {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Check storage for token
        chrome.storage.local.get([CONFIG.STORAGE_KEYS.AUTH_TOKEN, 'user'], (result) => {
            const token = result[CONFIG.STORAGE_KEYS.AUTH_TOKEN];
            const storedUser = result['user'] as User | undefined;

            if (token && storedUser) {
                setUser(storedUser);
            }
            setLoading(false);
        });
    }, []);

    const login = (token: string, user: User) => {
        chrome.storage.local.set({
            [CONFIG.STORAGE_KEYS.AUTH_TOKEN]: token,
            'user': user
        }, () => {
            setUser(user);
        });
    };

    const logout = () => {
        chrome.storage.local.remove([CONFIG.STORAGE_KEYS.AUTH_TOKEN, 'user'], () => {
            setUser(null);
        });
    };

    return { user, loading, login, logout };
};
