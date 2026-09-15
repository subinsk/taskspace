/**
 * FIX #24: Minimal in-memory telemetry for debugging and future analytics.
 * Events are kept in memory (configurable max). Can be extended to send to backend.
 */

const MAX_EVENTS = 200;

export type TelemetryEventName =
    | 'group_switch'
    | 'tab_added'
    | 'tab_removed'
    | 'tab_updated'
    | 'sync_success'
    | 'sync_failure'
    | 'sync_conflict'
    | 'focus_group_start'
    | 'focus_group_complete';

export interface TelemetryEvent {
    name: TelemetryEventName;
    timestamp: number;
    props?: Record<string, string | number | boolean>;
}

class Telemetry {
    private events: TelemetryEvent[] = [];

    track(name: TelemetryEventName, props?: Record<string, string | number | boolean>): void {
        this.events.push({
            name,
            timestamp: Date.now(),
            props,
        });
        if (this.events.length > MAX_EVENTS) {
            this.events = this.events.slice(-MAX_EVENTS);
        }
    }

    getRecent(count = 50): TelemetryEvent[] {
        return this.events.slice(-count);
    }

    getCounts(): Record<string, number> {
        const counts: Record<string, number> = {};
        for (const e of this.events) {
            counts[e.name] = (counts[e.name] ?? 0) + 1;
        }
        return counts;
    }

    clear(): void {
        this.events = [];
    }
}

export const telemetry = new Telemetry();
