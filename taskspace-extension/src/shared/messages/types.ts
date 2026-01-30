import type { EntityId } from '../models/types';

export const MessageType = {
    GET_INITIAL_STATE: 'GET_INITIAL_STATE',
    FOCUS_GROUP: 'FOCUS_GROUP',
    FOCUS_SUBGROUP: 'FOCUS_SUBGROUP',
    CREATE_WORKSPACE: 'CREATE_WORKSPACE',
    STATE_UPDATED: 'STATE_UPDATED',
    UI_INTENT: 'UI_INTENT'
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
        groupId: EntityId;
    };
}

export interface FocusSubGroupMessage extends BaseMessage {
    type: typeof MessageType.FOCUS_SUBGROUP;
    payload: {
        subGroupId: EntityId;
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

export type ExtensionMessage =
    | GetInitialStateMessage
    | FocusGroupMessage
    | FocusSubGroupMessage
    | UiIntentMessage
    | StateUpdatedMessage;
