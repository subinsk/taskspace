import type { EntityId } from '../models/types';

export const MessageType = {
    GET_INITIAL_STATE: 'GET_INITIAL_STATE',
    /** Close/reopen tabs for the group (Workona-style) — explicit user action only */
    FOCUS_GROUP: 'FOCUS_GROUP',
    /** Only update activeGroupId for tab tracking — no tab close/reopen */
    SET_ACTIVE_GROUP: 'SET_ACTIVE_GROUP',
    OPEN_OR_FOCUS_TAB: 'OPEN_OR_FOCUS_TAB',
    CREATE_WORKSPACE: 'CREATE_WORKSPACE',
    STATE_UPDATED: 'STATE_UPDATED',
    UI_INTENT: 'UI_INTENT',
    /** Content → background: get all open tabs (chrome.tabs not available in content script) */
    GET_OPEN_TABS: 'GET_OPEN_TABS',
    GET_OPEN_TABS_BY_WINDOW: 'GET_OPEN_TABS_BY_WINDOW',
    FOCUS_TAB_BY_ID: 'FOCUS_TAB_BY_ID',
    RELOAD_TABS: 'RELOAD_TABS',
    CLOSE_TABS: 'CLOSE_TABS',
    CLOSE_TABS_BY_ENTITY: 'CLOSE_TABS_BY_ENTITY',
    SUSPEND_TABS: 'SUSPEND_TABS',
    CLOSE_DUPLICATE_TABS: 'CLOSE_DUPLICATE_TABS',
    /** A group was deleted on the website: close the tabs it had open */
    CLOSE_GROUP_TABS: 'CLOSE_GROUP_TABS',
    /** The website changed saved tabs through the API: reload them */
    REFRESH: 'REFRESH',
    /** The website signed in or out */
    SET_AUTH_TOKEN: 'SET_AUTH_TOKEN',
} as const;
export type MessageType = typeof MessageType[keyof typeof MessageType];

export interface BaseMessage {
    type: MessageType;
    payload?: any;
}

export interface GetInitialStateMessage extends BaseMessage {
    type: typeof MessageType.GET_INITIAL_STATE;
}

export interface FocusGroupMessage extends BaseMessage {
    type: typeof MessageType.FOCUS_GROUP;
    payload: {
        groupId: EntityId | null;
    };
}

export interface SetActiveGroupMessage extends BaseMessage {
    type: typeof MessageType.SET_ACTIVE_GROUP;
    payload: {
        groupId: EntityId | null;
    };
}

export interface OpenOrFocusTabMessage extends BaseMessage {
    type: typeof MessageType.OPEN_OR_FOCUS_TAB;
    payload: {
        url: string;
        /** Saved tab this address belongs to */
        entityId?: EntityId;
    };
}

import type { Mutation, AppState } from '../models/types';

export interface UiIntentMessage extends BaseMessage {
    type: typeof MessageType.UI_INTENT;
    payload: Mutation;
}

export interface StateUpdatedMessage extends BaseMessage {
    type: typeof MessageType.STATE_UPDATED;
    payload: AppState;
}

export interface GetOpenTabsMessage extends BaseMessage {
    type: typeof MessageType.GET_OPEN_TABS;
}

export interface GetOpenTabsByWindowMessage extends BaseMessage {
    type: typeof MessageType.GET_OPEN_TABS_BY_WINDOW;
}

export interface FocusTabByIdMessage extends BaseMessage {
    type: typeof MessageType.FOCUS_TAB_BY_ID;
    payload: { tabId: number };
}

export interface ReloadTabsMessage extends BaseMessage {
    type: typeof MessageType.RELOAD_TABS;
    payload: { tabIds: number[] };
}

export interface CloseTabsMessage extends BaseMessage {
    type: typeof MessageType.CLOSE_TABS;
    payload: { tabIds: number[] };
}

export interface CloseTabsByEntityMessage extends BaseMessage {
    type: typeof MessageType.CLOSE_TABS_BY_ENTITY;
    payload: { entityIds: EntityId[] };
}

export interface SuspendTabsMessage extends BaseMessage {
    type: typeof MessageType.SUSPEND_TABS;
    payload: { tabIds: number[] };
}

export interface CloseDuplicateTabsMessage extends BaseMessage {
    type: typeof MessageType.CLOSE_DUPLICATE_TABS;
    payload: { urls: string[] };
}

export interface CloseGroupTabsMessage extends BaseMessage {
    type: typeof MessageType.CLOSE_GROUP_TABS;
    payload: { groupId: EntityId };
}

export interface RefreshMessage extends BaseMessage {
    type: typeof MessageType.REFRESH;
}

export interface SetAuthTokenMessage extends BaseMessage {
    type: typeof MessageType.SET_AUTH_TOKEN;
    payload: { token?: string; user?: { id?: string } };
}

export type ExtensionMessage =
    | CloseGroupTabsMessage
    | RefreshMessage
    | SetAuthTokenMessage
    | GetInitialStateMessage
    | FocusGroupMessage
    | SetActiveGroupMessage
    | OpenOrFocusTabMessage
    | UiIntentMessage
    | StateUpdatedMessage
    | GetOpenTabsMessage
    | GetOpenTabsByWindowMessage
    | FocusTabByIdMessage
    | ReloadTabsMessage
    | CloseTabsMessage
    | CloseTabsByEntityMessage
    | SuspendTabsMessage
    | CloseDuplicateTabsMessage;
