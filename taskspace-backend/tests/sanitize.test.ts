import { sanitizeTitle, validateUrl } from '../src/shared/sanitize';

describe('sanitizeTitle', () => {
    it('returns "New Tab" for undefined', () => {
        expect(sanitizeTitle(undefined)).toBe('New Tab');
    });

    it('returns "New Tab" for empty string', () => {
        expect(sanitizeTitle('')).toBe('New Tab');
    });

    it('returns title unchanged when under 500 chars', () => {
        expect(sanitizeTitle('My Tab')).toBe('My Tab');
        expect(sanitizeTitle('  Hello World  ')).toBe('  Hello World  ');
    });

    it('strips control characters', () => {
        expect(sanitizeTitle('Tab\x00\x1F\x7Fname')).toBe('Tabname');
        expect(sanitizeTitle('a\nb\tc')).toBe('abc');
    });

    it('truncates to 500 chars and appends ...', () => {
        const long = 'a'.repeat(600);
        const result = sanitizeTitle(long);
        expect(result.length).toBe(503);
        expect(result.endsWith('...')).toBe(true);
        expect(result.startsWith('aaa')).toBe(true);
    });

    it('exactly 500 chars stays unchanged', () => {
        const exact = 'a'.repeat(500);
        expect(sanitizeTitle(exact)).toBe(exact);
    });

    it('501 chars gets truncated with ...', () => {
        const over = 'a'.repeat(501);
        const result = sanitizeTitle(over);
        expect(result.length).toBe(503);
        expect(result).toBe('a'.repeat(500) + '...');
    });
});

describe('validateUrl', () => {
    it('returns empty string for undefined', () => {
        expect(validateUrl(undefined)).toBe('');
    });

    it('returns empty string for empty string', () => {
        expect(validateUrl('')).toBe('');
    });

    it('blocks javascript: URLs', () => {
        expect(validateUrl('javascript:alert(1)')).toBe('');
        expect(validateUrl('javascript:void(0)')).toBe('');
    });

    it('blocks data: URLs', () => {
        expect(validateUrl('data:text/html,<script>alert(1)</script>')).toBe('');
        expect(validateUrl('data:image/png;base64,abc')).toBe('');
    });

    it('allows https URLs', () => {
        const url = 'https://example.com/page';
        expect(validateUrl(url)).toBe(url);
    });

    it('allows http URLs', () => {
        const url = 'http://localhost:3000';
        expect(validateUrl(url)).toBe(url);
    });

    it('allows about:blank (no block for it)', () => {
        expect(validateUrl('about:blank')).toBe('about:blank');
    });
});
