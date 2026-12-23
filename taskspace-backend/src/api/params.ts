import type { AuthRequest } from './middleware/auth';
import { findGroup, findSpace } from '../data/access';
import { db } from '../data/drizzle';
import { HttpError } from './errors';

export const UNSAVED = 'Unsaved';
const MAX_TITLE = 255;

export function param(req: AuthRequest, key: string): string {
    const value = req.params[key];
    return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** Text without line breaks and other control characters. Postgres cannot store a zero byte. */
export const oneLine = (value: unknown) => (typeof value === 'string' ? value.replace(/[\x00-\x1F\x7F]/g, ' ').trim() : '');

export function requireTitle(value: unknown): string {
    const title = oneLine(value);
    if (!title) throw new HttpError(400, 'Please enter a name');
    if (title.length > MAX_TITLE) throw new HttpError(400, `Names can have at most ${MAX_TITLE} characters`);
    return title;
}

/** The Unsaved space is found by its title, so no other space may use it. */
export const isReserved = (title: unknown) => typeof title === 'string' && title.trim().toLowerCase() === UNSAVED.toLowerCase();

export function requireSpaceTitle(value: unknown): string {
    const title = requireTitle(value);
    if (isReserved(title)) throw new HttpError(400, `"${UNSAVED}" is a reserved name`);
    return title;
}

export function requireEmail(value: unknown): string {
    const email = typeof value === 'string' ? value.trim() : '';
    if (email.length > 255 || !/^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]+$/.test(email)) {
        throw new HttpError(400, 'Please enter a valid email address');
    }
    return email;
}

/** The space in the address, if the signed-in person can open it. */
export async function requireSpace(req: AuthRequest) {
    const space = await findSpace(db, param(req, 'workspaceId'), req.user!.id);
    if (!space) throw new HttpError(404, 'Workspace not found');
    return space;
}

/** For what only the owner may do. The Unsaved space is not a real space: it cannot be changed or shared. */
export async function requireOwnSpace(req: AuthRequest) {
    const space = await requireSpace(req);
    if (space.user_id !== req.user!.id) throw new HttpError(403, 'Only the owner of this space can do that');
    if (space.title === UNSAVED) throw new HttpError(400, 'The Unsaved space cannot be changed');
    return space;
}

/** The group in the address. It must be in the space in the address. */
export async function requireGroup(req: AuthRequest) {
    const found = await findGroup(db, param(req, 'groupId'), req.user!.id);
    if (!found || found.space.id !== param(req, 'workspaceId')) throw new HttpError(404, 'Group not found');
    return found;
}
