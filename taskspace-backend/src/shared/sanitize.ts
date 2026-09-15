/**
 * Input sanitization for sync payloads (titles, URLs).
 * Used by syncController; unit-tested in tests/sanitize.test.ts.
 */

const MAX_TITLE_LENGTH = 500;

export function sanitizeTitle(title: string | undefined): string {
    if (!title) return 'New Tab';
    const sanitized = title.replace(/[\x00-\x1F\x7F]/g, '');
    if (sanitized.length > MAX_TITLE_LENGTH) {
        return sanitized.substring(0, MAX_TITLE_LENGTH) + '...';
    }
    return sanitized || 'New Tab';
}

export function validateUrl(url: string | undefined): string {
    if (!url) return '';
    if (url.startsWith('javascript:') || url.startsWith('data:')) {
        return '';
    }
    return url;
}
