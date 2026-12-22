// @vitest-environment jsdom
/**
 * FIX #26: Unit tests for critical sanitization paths
 */
import { describe, it, expect } from 'vitest';
import { escapeHtml, validateUrl, sanitizeTitle, validateEntityId } from '../src/shared/utils/sanitize';

describe('escapeHtml', () => {
    it('escapes < and >', () => {
        expect(escapeHtml('<script>')).toBe('&lt;script&gt;');
    });
    it('returns safe string for display', () => {
        const out = escapeHtml('"foo"');
        expect(out).toContain('foo');
        expect(typeof out).toBe('string');
    });
    it('leaves safe text unchanged', () => {
        expect(escapeHtml('Hello')).toBe('Hello');
    });
});

describe('validateUrl', () => {
    it('returns null for empty/undefined', () => {
        expect(validateUrl('')).toBeNull();
        expect(validateUrl(undefined)).toBeNull();
    });
    it('returns null for chrome:// and about:blank', () => {
        expect(validateUrl('chrome://extensions')).toBeNull();
        expect(validateUrl('about:blank')).toBeNull();
        expect(validateUrl('chrome-extension://id')).toBeNull();
    });
    it('returns null for javascript: and data:', () => {
        expect(validateUrl('javascript:alert(1)')).toBeNull();
        expect(validateUrl('data:text/html,<script>')).toBeNull();
    });
    it('accepts http and https', () => {
        expect(validateUrl('https://example.com')).toBe('https://example.com');
        expect(validateUrl('http://localhost:3000')).toBe('http://localhost:3000');
    });
    it('returns null for invalid URL', () => {
        expect(validateUrl('not-a-url')).toBeNull();
    });
});

describe('sanitizeTitle', () => {
    it('returns "New Tab" for empty/undefined', () => {
        expect(sanitizeTitle('')).toBe('New Tab');
        expect(sanitizeTitle(undefined)).toBe('New Tab');
    });
    it('strips control characters', () => {
        expect(sanitizeTitle('a\x00b\x1Fc')).toBe('abc');
    });
    it('truncates at 500 chars', () => {
        const long = 'a'.repeat(600);
        const result = sanitizeTitle(long);
        expect(result.length).toBeLessThanOrEqual(504);
        expect(result.length).toBeGreaterThanOrEqual(500);
        expect(result.endsWith('...')).toBe(true);
    });
});

describe('validateEntityId', () => {
    it('returns false for empty/undefined', () => {
        expect(validateEntityId('')).toBe(false);
        expect(validateEntityId(undefined)).toBe(false);
    });
    it('accepts valid UUID v4', () => {
        expect(validateEntityId('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    });
    it('rejects invalid UUID', () => {
        expect(validateEntityId('not-uuid')).toBe(false);
        expect(validateEntityId('550e8400-e29b-41d4-a716')).toBe(false);
    });
});
