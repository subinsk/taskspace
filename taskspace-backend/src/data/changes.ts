import { randomUUID } from 'crypto';

/**
 * Counts changes in memory, so that "is there anything new?" can be answered without the database, which can then
 * go to sleep. This works because everything is written by this one process: see "Run a single instance" in
 * docs/DEPLOYMENT.md.
 */

/**
 * `spaces`: spaces and what is in them, except tabs. Others may see this, if the person shares a space with anyone.
 * `tabs` and `context` (the group opened last): only ever seen by the person themselves.
 */
export type Part = 'spaces' | 'tabs' | 'context';

/** Look again now and then all the same, in case someone changed the database by hand. */
export const TRUST_MS = 60 * 60 * 1000;

const startedAs = randomUUID(); // changes made before a restart were not counted
const counts = new Map<string, number>();
const count = (key: string) => counts.get(key) ?? 0;
const add = (key: string) => counts.set(key, count(key) + 1);

/**
 * Everyone who shares any space, as owner or guest. They have one count together: a bit too many reloads, but no way to
 * forget someone. People are only ever added, so an answer that was on its way cannot undo it.
 */
const sharing = new Set<string>();
const SHARED = 'shared';

/** Call as soon as someone is known to share a space, before counting the change that made it so. */
export function sharesSpaces(userId: string): void {
    sharing.add(userId);
}

/** Call once the change is stored, never before: a reader in between would keep the old data. */
export function changed(part: Part, userId: string): void {
    add(`${part}:${userId}`);
    if (part === 'spaces' && sharing.has(userId)) add(SHARED);
}

/** Stays the same for as long as these parts do. Every answer also depends on `spaces`. */
export function versionOf(userId: string, ...parts: Exclude<Part, 'spaces'>[]): string {
    const own = ['spaces', ...parts].map((part) => count(`${part}:${userId}`));
    return [startedAs, userId, Math.floor(Date.now() / TRUST_MS), ...own, sharing.has(userId) ? `s${count(SHARED)}` : ''].join('.');
}
