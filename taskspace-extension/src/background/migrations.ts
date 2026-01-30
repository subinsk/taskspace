import { storageService } from '../shared/storage';
import { CONFIG } from '../shared/constants';

const MIGRATION_KEY = CONFIG.STORAGE_KEYS.MIGRATION_VERSION;

interface Migration {
    version: number;
    run: () => Promise<void>;
}

// Define migrations here
const MIGRATIONS: Migration[] = [
    {
        version: 1,
        run: async () => {
            console.log('Running Migration v1: Initial Setup');
            // Example: Ensure initial state structure exists
            const state = await storageService.getLocalState();
            if (!state) {
                await storageService.init();
            }
        }
    },
    // Future migrations:
    // { version: 2, run: async () => { ... } }
];

export const MigrationManager = {
    async run(reason: string, previousVersion?: string) {
        console.log(`Extension event: ${reason}, prevVersion: ${previousVersion}`);

        const result = await chrome.storage.local.get(MIGRATION_KEY);
        let currentMigrationVersion = (result[MIGRATION_KEY] as number) || 0;

        for (const migration of MIGRATIONS) {
            if (migration.version > currentMigrationVersion) {
                try {
                    await migration.run();
                    currentMigrationVersion = migration.version;
                    await chrome.storage.local.set({ [MIGRATION_KEY]: currentMigrationVersion });
                    console.log(`Migration v${migration.version} completed successfully.`);
                } catch (error) {
                    console.error(`Migration v${migration.version} failed:`, error);
                    // Decide: Stop? Continue? For now, we stop to prevent partial state.
                    throw error;
                }
            }
        }
    }
};
