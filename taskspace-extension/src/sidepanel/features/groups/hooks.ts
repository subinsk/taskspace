import { useState, useEffect } from 'react';
import { MessageType, type ExtensionMessage } from '../../../shared/messages/types';
import type { Group, AppState } from '../../../shared/models/types';

export const useGroups = (workspaceId: string) => {
    const [groups, setGroups] = useState<Group[]>([]);

    useEffect(() => {
        const fetchGroups = (state: AppState) => {
            if (state && state.groups) {
                const workspaceGroups = Object.values(state.groups)
                    .filter(g => g.workspaceId === workspaceId)
                    .sort((a, b) => a.order - b.order);
                setGroups(workspaceGroups);
            }
        };

        // Initial fetch
        chrome.runtime.sendMessage({ type: MessageType.GET_INITIAL_STATE }, (response: AppState) => {
            fetchGroups(response);
        });

        // Listen for updates
        const listener = (message: ExtensionMessage) => {
            if (message.type === MessageType.STATE_UPDATED) {
                fetchGroups(message.payload as AppState);
            }
        };

        chrome.runtime.onMessage.addListener(listener);
        return () => chrome.runtime.onMessage.removeListener(listener);
    }, [workspaceId]);

    const createGroup = (title: string) => {
        chrome.runtime.sendMessage({
            type: MessageType.UI_INTENT,
            payload: {
                type: 'CREATE_GROUP',
                entityId: crypto.randomUUID(),
                payload: {
                    id: crypto.randomUUID(),
                    workspaceId,
                    title,
                    order: groups.length,
                    createdAt: Date.now(),
                    status: 'ACTIVE' // Default
                }
            }
        });
    };

    return { groups, createGroup };
};
