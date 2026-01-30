import { useState, useEffect } from 'react';
import { MessageType, type ExtensionMessage } from '../../../shared/messages/types';
import type { Workspace, AppState } from '../../../shared/models/types';

export const useWorkspaces = () => {
    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Initial fetch
        chrome.runtime.sendMessage({ type: MessageType.GET_INITIAL_STATE }, (response: AppState) => {
            if (response && response.workspaces) {
                setWorkspaces(Object.values(response.workspaces).sort((a, b) => a.order - b.order));
            }
            setLoading(false);
        });

        // Listen for updates
        const listener = (message: ExtensionMessage) => {
            if (message.type === MessageType.STATE_UPDATED) {
                const newState = message.payload as AppState;
                if (newState.workspaces) {
                    setWorkspaces(Object.values(newState.workspaces).sort((a, b) => a.order - b.order));
                }
            }
        };

        chrome.runtime.onMessage.addListener(listener);
        return () => chrome.runtime.onMessage.removeListener(listener);
    }, []);

    const createWorkspace = (title: string) => {
        chrome.runtime.sendMessage({
            type: MessageType.UI_INTENT,
            payload: {
                type: 'CREATE_WORKSPACE',
                payload: {
                    id: crypto.randomUUID(),
                    title,
                    order: workspaces.length
                }
            }
        });
    };

    const deleteWorkspace = (id: string) => {
        chrome.runtime.sendMessage({
            type: MessageType.UI_INTENT,
            payload: {
                type: 'DELETE_WORKSPACE',
                payload: { id }
            }
        });
    };

    return { workspaces, loading, createWorkspace, deleteWorkspace };
};
