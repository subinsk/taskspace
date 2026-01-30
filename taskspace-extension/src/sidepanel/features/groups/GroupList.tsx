import { useState } from 'react';
import { useGroups } from './hooks';
import { GroupItem } from './GroupItem';
import { Plus } from 'lucide-react';

interface GroupListProps {
    workspaceId: string;
}

export const GroupList = ({ workspaceId }: GroupListProps) => {
    const { groups, createGroup } = useGroups(workspaceId);
    const [isCreating, setIsCreating] = useState(false);
    const [newTitle, setNewTitle] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (newTitle.trim()) {
            createGroup(newTitle.trim());
            setNewTitle('');
            setIsCreating(false);
        }
    };

    return (
        <div className="mt-1">
            {groups.map(g => (
                <GroupItem key={g.id} group={g} />
            ))}

            {isCreating ? (
                <form onSubmit={handleSubmit} className="ml-6 mt-1 pr-2">
                    <input
                        autoFocus
                        type="text"
                        className="w-full px-2 py-1 text-xs border border-blue-300 rounded focus:outline-none"
                        placeholder="Group Name..."
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        onBlur={() => !newTitle && setIsCreating(false)}
                    />
                </form>
            ) : (
                <button
                    onClick={() => setIsCreating(true)}
                    className="ml-6 mt-1 flex items-center space-x-1 text-gray-400 hover:text-blue-600 px-2 py-1 rounded text-xs"
                >
                    <Plus size={12} />
                    <span>Add Group</span>
                </button>
            )}
        </div>
    );
};
