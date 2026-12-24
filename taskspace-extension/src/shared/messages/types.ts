import type { AppState, EntityId } from '../models/types';

export const MessageType = {
    /** Hide other groups' tabs and show this group's — explicit user action only */
    FOCUS_GROUP: 'FOCUS_GROUP',
    /** Give a group a window to itself */
    OPEN_IN_OWN_WINDOW: 'OPEN_IN_OWN_WINDOW',
    /** Background → content: take the app to a page */
    GO_TO: 'GO_TO',
    /** Only update activeGroupId for tab tracking — no tabs shown or hidden */
    SET_ACTIVE_GROUP: 'SET_ACTIVE_GROUP',
    OPEN_OR_FOCUS_TAB: 'OPEN_OR_FOCUS_TAB',
    CREATE_WORKSPACE: 'CREATE_WORKSPACE',
    STATE_UPDATED: 'STATE_UPDATED',
    /** Content → background: get all open tabs (chrome.tabs not available in content script) */
    GET_OPEN_TABS: 'GET_OPEN_TABS',
    FOCUS_TAB_BY_ID: 'FOCUS_TAB_BY_ID',
    RELOAD_TABS: 'RELOAD_TABS',
    CLOSE_TABS_BY_ENTITY: 'CLOSE_TABS_BY_ENTITY',
    SUSPEND_TABS: 'SUSPEND_TABS',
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

export interface FocusGroupMessage extends BaseMessage {
    type: typeof MessageType.FOCUS_GROUP;
    payload: {
        groupId: EntityId | null;
    };
}

export interface OpenInOwnWindowMessage extends BaseMessage {
    type: typeof MessageType.OPEN_IN_OWN_WINDOW;
    payload: { groupId: EntityId };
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

export interface StateUpdatedMessage extends BaseMessage {
    type: typeof MessageType.STATE_UPDATED;
    payload: AppState;
}

export interface GetOpenTabsMessage extends BaseMessage {
    type: typeof MessageType.GET_OPEN_TABS;
}

export interface FocusTabByIdMessage extends BaseMessage {
    type: typeof MessageType.FOCUS_TAB_BY_ID;
    payload: { tabId: number };
}

export interface ReloadTabsMessage extends BaseMessage {
    type: typeof MessageType.RELOAD_TABS;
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
    | FocusGroupMessage
    | OpenInOwnWindowMessage
    | SetActiveGroupMessage
    | OpenOrFocusTabMessage
    | StateUpdatedMessage
    | GetOpenTabsMessage
    | FocusTabByIdMessage
    | ReloadTabsMessage
    | CloseTabsByEntityMessage
    | SuspendTabsMessage;
