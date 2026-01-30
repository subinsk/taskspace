import type { Group } from '../../../shared/models/types';
import { Folder, ChevronRight, ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { SubGroupList } from '../subgroups/SubGroupList';

interface GroupItemProps {
    group: Group;
}

export const GroupItem = ({ group }: GroupItemProps) => {
    const [isExpanded, setIsExpanded] = useState(false);

    return (
        <div className="ml-4 border-l border-gray-200 pl-2">
            <div
                className="flex items-center justify-between p-1 rounded hover:bg-gray-100 cursor-pointer group"
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="flex items-center space-x-2">
                    {isExpanded ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                    <Folder size={14} className="text-indigo-500" />
                    <span className="text-sm text-gray-700">{group.title}</span>
                </div>

                <button
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-gray-200 rounded"
                    onClick={(e) => { e.stopPropagation(); setIsExpanded(true); }}
                >
                    <Plus size={12} className="text-gray-500" />
                </button>
            </div>

            {isExpanded && (
                <div className="ml-2">
                    <SubGroupList groupId={group.id} />
                </div>
            )}
        </div>
    );
};
