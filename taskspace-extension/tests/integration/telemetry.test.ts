/**
 * FIX #27: Integration tests - telemetry
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { telemetry } from '../../src/shared/telemetry';

describe('Telemetry', () => {
    beforeEach(() => {
        telemetry.clear();
    });

    it('tracks events and returns recent', () => {
        telemetry.track('group_switch', { groupId: 'g1' });
        telemetry.track('tab_added', { groupId: 'g1' });
        const recent = telemetry.getRecent(10);
        expect(recent).toHaveLength(2);
        expect(recent[0].name).toBe('group_switch');
        expect(recent[0].props?.groupId).toBe('g1');
        expect(recent[1].name).toBe('tab_added');
    });

    it('getCounts returns event counts', () => {
        telemetry.track('sync_success');
        telemetry.track('sync_success');
        telemetry.track('sync_failure');
        const counts = telemetry.getCounts();
        expect(counts['sync_success']).toBe(2);
        expect(counts['sync_failure']).toBe(1);
    });
});
