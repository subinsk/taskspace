import { useState } from 'react';
import { useSubGroups } from './hooks';
import { SubGroupItem } from './SubGroupItem';
import { Plus } from 'lucide-react';

interface SubGroupListProps {
    groupId: string;
}

export const SubGroupList = ({ groupId }: SubGroupListProps) => {
    const { subGroups, createSubGroup, activateSubGroup } = useSubGroups(groupId);
    const [isCreating, setIsCreating] = useState(false);
    const [newTitle, setNewTitle] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (newTitle.trim()) {
            createSubGroup(newTitle.trim());
            setNewTitle('');
            setIsCreating(false);
        }
    };

    return (
        <div className="space-y-0.5 mt-0.5">
            {subGroups.map(sg => (
                <SubGroupItem
                    key={sg.id}
                    subGroup={sg}
                    onActivate={() => activateSubGroup(sg.id)}
                // TODO: Pass isActive based on current active state from global store/context
                />
            ))}

            {isCreating ? (
                <form onSubmit={handleSubmit} className="pl-6 pr-2">
                    <input
                        autoFocus
                        type="text"
                        className="w-full px-2 py-0.5 text-xs border border-gray-300 rounded focus:outline-none focus:border-blue-400"
                        placeholder="Sub-Group Name..."
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        onBlur={() => !newTitle && setIsCreating(false)}
                    />
                </form>
            ) : (
                <button
                    onClick={(e) => { e.stopPropagation(); setIsCreating(true); }}
                    className="ml-6 flex items-center space-x-1 text-gray-400 hover:text-blue-500 px-2 py-0.5 rounded text-[10px] uppercase tracking-wide"
                >
                    <Plus size={10} />
                    <span>Add Task</span>
                </button>
            )}
        </div>
    );
};
