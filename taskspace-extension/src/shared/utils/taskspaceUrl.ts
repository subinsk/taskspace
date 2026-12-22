import { CONFIG } from '../constants';

/** True for the TaskSpace website itself, which must never be saved into a group or closed by a switch. */
export function isTaskSpaceUrl(url: string | undefined): boolean {
    if (!url) return false;
    try {
        return new URL(url).origin === new URL(CONFIG.WEBSITE_URL).origin;
    } catch {
        return false;
    }
}
