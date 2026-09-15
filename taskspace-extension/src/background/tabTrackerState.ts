/**
 * FIX #8: Encapsulated state for tab tracker (no global variables).
 * Single source of truth with accessors; testable and avoids race-prone globals.
 */

export class TabTrackerState {
    private _activeGroupId: string | null = null;
    private _lastLoggedGroupId: string | null = null;
    private readonly _intentionallyClosedTabs = new Set<number>();
    private readonly _tabsBeingReopened = new Set<number>();
    private _isReopeningInProgress = false;
    private _mappingWriteQueue: Promise<void> = Promise.resolve();

    get activeGroupId(): string | null {
        return this._activeGroupId;
    }

    setActiveGroupId(id: string | null): void {
        this._activeGroupId = id;
    }

    get lastLoggedGroupId(): string | null {
        return this._lastLoggedGroupId;
    }

    setLastLoggedGroupId(id: string | null): void {
        this._lastLoggedGroupId = id;
    }

    isIntentionallyClosed(chromeTabId: number): boolean {
        return this._intentionallyClosedTabs.has(chromeTabId);
    }

    removeIntentionallyClosed(chromeTabId: number): void {
        this._intentionallyClosedTabs.delete(chromeTabId);
    }

    markTabsForGroupSwitch(chromeTabIds: number[]): void {
        chromeTabIds.forEach(id => this._intentionallyClosedTabs.add(id));
    }

    isTabBeingReopened(chromeTabId: number): boolean {
        return this._tabsBeingReopened.has(chromeTabId);
    }

    removeFromReopening(chromeTabId: number): void {
        this._tabsBeingReopened.delete(chromeTabId);
    }

    markTabsAsReopening(chromeTabIds: number[]): void {
        chromeTabIds.forEach(id => this._tabsBeingReopened.add(id));
    }

    clearReopeningAfterTimeout(ms: number): void {
        setTimeout(() => {
            this._tabsBeingReopened.clear();
        }, ms);
    }

    get isReopeningInProgress(): boolean {
        return this._isReopeningInProgress;
    }

    startReopeningPhase(): void {
        this._isReopeningInProgress = true;
    }

    endReopeningPhase(): void {
        this._isReopeningInProgress = false;
    }

    enqueueMappingWrite(fn: () => Promise<void>): Promise<void> {
        this._mappingWriteQueue = this._mappingWriteQueue
            .then(fn)
            .catch(err => { throw err; });
        return this._mappingWriteQueue;
    }
}

export const tabTrackerState = new TabTrackerState();
