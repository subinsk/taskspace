import { useState, useEffect } from 'react';
import { MessageType, type ExtensionMessage } from '../../../shared/messages/types';
import type { SubGroup, AppState } from '../../../shared/models/types';

export const useSubGroups = (groupId: string) => {
    const [subGroups, setSubGroups] = useState<SubGroup[]>([]);

    useEffect(() => {
        const fetch = (state: AppState) => {
            if (state && state.subGroups) {
                const list = Object.values(state.subGroups)
                    .filter(sg => sg.groupId === groupId)
                    .sort((a, b) => a.order - b.order);
                setSubGroups(list);
            }
        };

        // Initial fetch
        chrome.runtime.sendMessage({ type: MessageType.GET_INITIAL_STATE }, (response: AppState) => {
            fetch(response);
        });

        // Listen for updates
        const listener = (message: ExtensionMessage) => {
            if (message.type === MessageType.STATE_UPDATED) {
                fetch(message.payload as AppState);
            }
        };

        chrome.runtime.onMessage.addListener(listener);
        return () => chrome.runtime.onMessage.removeListener(listener);
    }, [groupId]);

    const createSubGroup = (title: string) => {
        chrome.runtime.sendMessage({
            type: MessageType.UI_INTENT,
            payload: {
                type: 'CREATE_SUBGROUP',
                entityId: crypto.randomUUID(),
                payload: {
                    id: crypto.randomUUID(),
                    groupId,
                    title,
                    order: subGroups.length,
                    createdAt: Date.now(),
                    status: 'ACTIVE'
                }
            }
        });
    };

    const activateSubGroup = (subGroupId: string) => {
        chrome.runtime.sendMessage({
            type: MessageType.FOCUS_SUBGROUP,
            payload: { subGroupId }
        });
    };

    return { subGroups, createSubGroup, activateSubGroup };
};
