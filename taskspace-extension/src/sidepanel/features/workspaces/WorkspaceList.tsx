import { useState } from 'react';
import { useWorkspaces } from './hooks';
import { WorkspaceItem } from './WorkspaceItem';
import { Plus } from 'lucide-react';

export const WorkspaceList = () => {
    const { workspaces, createWorkspace, deleteWorkspace } = useWorkspaces();
    const [isCreating, setIsCreating] = useState(false);
    const [newTitle, setNewTitle] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (newTitle.trim()) {
            createWorkspace(newTitle.trim());
            setNewTitle('');
            setIsCreating(false);
        }
    };

    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between px-2 py-1 mb-2">
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                    Workspaces
                </span>
                <button
                    onClick={() => setIsCreating(true)}
                    className="text-gray-400 hover:text-indigo-600 p-1 rounded hover:bg-gray-100"
                    title="New Workspace"
                >
                    <Plus size={14} />
                </button>
            </div>

            {isCreating && (
                <form onSubmit={handleSubmit} className="px-2 mb-2">
                    <input
                        autoFocus
                        type="text"
                        className="w-full px-2 py-1 text-sm border border-indigo-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        placeholder="Workspace Name..."
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        onBlur={() => !newTitle && setIsCreating(false)}
                    />
                </form>
            )}

            <div className="space-y-0.5">
                {workspaces.map(ws => (
                    <WorkspaceItem
                        key={ws.id}
                        workspace={ws}
                        onDelete={() => deleteWorkspace(ws.id)}
                    // onSelect={() => selectWorkspace(ws.id)} // TODO: Implement selection state
                    />
                ))}
            </div>
        </div>
    );
};
