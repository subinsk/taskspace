/**
 * FIX #27: Integration tests - TabTrackerState encapsulation
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { TabTrackerState } from '../../src/background/tabTrackerState';

describe('TabTrackerState', () => {
    let state: TabTrackerState;

    beforeEach(() => {
        state = new TabTrackerState();
    });

    it('activeGroupId get/set', () => {
        expect(state.activeGroupId).toBeNull();
        state.setActiveGroupId('g1');
        expect(state.activeGroupId).toBe('g1');
        state.setActiveGroupId(null);
        expect(state.activeGroupId).toBeNull();
    });

    it('intentionallyClosedTabs', () => {
        expect(state.isIntentionallyClosed(1)).toBe(false);
        state.markTabsForGroupSwitch([1, 2]);
        expect(state.isIntentionallyClosed(1)).toBe(true);
        expect(state.isIntentionallyClosed(2)).toBe(true);
        state.removeIntentionallyClosed(1);
        expect(state.isIntentionallyClosed(1)).toBe(false);
        expect(state.isIntentionallyClosed(2)).toBe(true);
    });

    it('tabsBeingReopened', () => {
        expect(state.isTabBeingReopened(10)).toBe(false);
        state.markTabsAsReopening([10, 20]);
        expect(state.isTabBeingReopened(10)).toBe(true);
        state.removeFromReopening(10);
        expect(state.isTabBeingReopened(10)).toBe(false);
    });

    it('reopening phase', () => {
        expect(state.isReopeningInProgress).toBe(false);
        state.startReopeningPhase();
        expect(state.isReopeningInProgress).toBe(true);
        state.endReopeningPhase();
        expect(state.isReopeningInProgress).toBe(false);
    });

    it('enqueueMappingWrite runs in order', async () => {
        const order: number[] = [];
        await state.enqueueMappingWrite(async () => { order.push(1); });
        await state.enqueueMappingWrite(async () => { order.push(2); });
        await state.enqueueMappingWrite(async () => { order.push(3); });
        expect(order).toEqual([1, 2, 3]);
    });
});
