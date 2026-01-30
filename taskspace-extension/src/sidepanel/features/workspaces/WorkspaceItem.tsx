import type { Workspace } from '../../../shared/models/types';
import { FileBox, Trash2 } from 'lucide-react';

interface WorkspaceItemProps {
    workspace: Workspace;
    isActive?: boolean;
    onSelect?: () => void;
    onDelete?: () => void;
}

import { useState } from 'react';
import { GroupList } from '../groups/GroupList';
import { ChevronRight, ChevronDown } from 'lucide-react';

export const WorkspaceItem = ({ workspace, isActive, onDelete }: WorkspaceItemProps) => {
    const [isExpanded, setIsExpanded] = useState(false);

    return (
        <div className="mb-1">
            <div
                className={`flex items-center justify-between p-2 rounded-md cursor-pointer group transition-colors ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-gray-700 hover:bg-gray-50'
                    }`}
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="flex items-center space-x-2 min-w-0">
                    {isExpanded ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                    <FileBox size={16} className={isActive ? 'text-indigo-600' : 'text-gray-400'} />
                    <span className="font-medium truncate text-sm">{workspace.title}</span>
                </div>

                <div className={`opacity-0 group-hover:opacity-100 transition-opacity flex items-center`}>
                    <button
                        onClick={(e) => { e.stopPropagation(); onDelete?.(); }}
                        className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-red-500"
                    >
                        <Trash2 size={14} />
                    </button>
                </div>
            </div>

            {isExpanded && (
                <div className="ml-2 pl-2 border-l border-gray-100">
                    <GroupList workspaceId={workspace.id} />
                </div>
            )}
        </div>
    );
};
