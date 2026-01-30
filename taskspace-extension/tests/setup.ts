import { vi } from 'vitest';

// Mock Chrome API
global.chrome = {
    runtime: {
        sendMessage: vi.fn(),
        onMessage: {
            addListener: vi.fn(),
        },
    },
    storage: {
        local: {
            get: vi.fn(),
            set: vi.fn(),
        }
    },
    tabs: {
        create: vi.fn(),
        update: vi.fn(),
        query: vi.fn(),
    }
} as any;
