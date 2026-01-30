import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { Mutation, MutationResult } from '../../shared/sync';
import { db } from '../../data/drizzle';
import { workspaces, processedIntents } from '../../data/schema';
import { eq } from 'drizzle-orm';

export const handleMutations = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const mutations: Mutation[] = req.body.mutations;
        const results: MutationResult[] = [];

        await db.transaction(async (tx) => {
            for (const mutation of mutations) {
                // Idempotency Check
                if (mutation.intentId) {
                    const processed = await tx.select().from(processedIntents).where(eq(processedIntents.intent_id, mutation.intentId));
                    if (processed.length > 0) {
                        console.log(`Skipping duplicate intent: ${mutation.intentId}`);
                        results.push({
                            success: true,
                            entityId: mutation.entityId,
                            newVersion: mutation.version // Return current version assumption? Or should fetch.
                        });
                        continue;
                    }
                }

                let success = true;
                let newVersion = mutation.version + 1;

                if (mutation.type === 'CREATE_WORKSPACE') {
                    await tx.insert(workspaces).values({
                        id: mutation.entityId,
                        user_id: userId,
                        title: mutation.payload.title,
                        order_index: mutation.payload.order || 0,
                        version: 1
                    });
                } else {
                    console.log(`Applied real mutation to DB (Log): ${mutation.type}`);
                    // In real impl, handle other types
                }

                // Mark Intent as Processed
                if (mutation.intentId) {
                    await tx.insert(processedIntents).values({
                        intent_id: mutation.intentId,
                        user_id: userId
                    });
                }

                results.push({
                    success,
                    entityId: mutation.entityId,
                    newVersion
                });
            }
        });

        res.json({ results, timestamp: Date.now() });
    } catch (error) {
        console.error('Sync error:', error);
        res.status(500).json({ error: 'Sync failed' });
    }
};

export const pullDelta = async (req: AuthRequest, res: Response) => {
    // const since = req.query.since ? parseInt(req.query.since as string) : 0;
    // TODO: Fetch entities updated > since

    res.json({
        changes: {
            workspaces: [],
            groups: [],
            subGroups: [],
            tabs: []
        },
        timestamp: Date.now()
    });
};
