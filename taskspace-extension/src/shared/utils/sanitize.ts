// FIX #20: Input sanitization utilities

/**
 * Escape HTML to prevent XSS attacks
 */
export function escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Validate and normalize URL
 * Returns null for invalid/dangerous URLs
 */
export function validateUrl(url: string | undefined): string | null {
    if (!url) return null;
    
    // Don't save internal browser URLs
    if (url === 'about:blank' || 
        url.startsWith('chrome://') || 
        url.startsWith('chrome-extension://') ||
        url.startsWith('edge://') ||
        url.startsWith('about:')) {
        return null;
    }
    
    // Ensure URL is valid
    try {
        const parsed = new URL(url);
        // Only allow http/https protocols
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        return url;
    } catch {
        return null;
    }
}

/**
 * Sanitize tab title (limit length, remove control characters)
 */
export function sanitizeTitle(title: string | undefined): string {
    if (!title) return 'New Tab';
    
    // Remove control characters
    // eslint-disable-next-line no-control-regex
    let sanitized = title.replace(/[\x00-\x1F\x7F]/g, '');
    
    // Limit length
    const MAX_TITLE_LENGTH = 500;
    if (sanitized.length > MAX_TITLE_LENGTH) {
        sanitized = sanitized.substring(0, MAX_TITLE_LENGTH) + '...';
    }
    
    return sanitized || 'New Tab';
}

/**
 * Validate entity ID (must be valid UUID)
 */
export function validateEntityId(id: string | undefined): boolean {
    if (!id) return false;
    
    // UUID v4 regex
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id);
}
