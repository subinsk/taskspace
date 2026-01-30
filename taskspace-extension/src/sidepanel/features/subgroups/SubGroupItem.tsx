import type { SubGroup } from '../../../shared/models/types';
import { Play, Pause, CircleCheck } from 'lucide-react';

interface SubGroupItemProps {
    subGroup: SubGroup;
    isActive?: boolean;
    onActivate: () => void;
}

export const SubGroupItem = ({ subGroup, isActive, onActivate }: SubGroupItemProps) => {
    // Status Icon
    const getIcon = () => {
        switch (subGroup.status) {
            case 'ACTIVE': return <Play size={10} className="text-green-500 fill-current" />;
            case 'PAUSED': return <Pause size={10} className="text-orange-500" />;
            case 'DONE': return <CircleCheck size={10} className="text-blue-500" />;
            default: return <div className="w-2 h-2 rounded-full bg-gray-300" />;
        }
    };

    return (
        <div
            className={`flex items-center space-x-2 p-1 pl-6 rounded cursor-pointer hover:bg-gray-100 ${isActive ? 'bg-blue-50' : ''
                }`}
            onClick={onActivate}
        >
            <div className="flex-shrink-0 w-4 h-4 flex items-center justify-center">
                {getIcon()}
            </div>
            <span className={`text-xs truncate ${isActive ? 'text-blue-700 font-medium' : 'text-gray-600'}`}>
                {subGroup.title}
            </span>
        </div>
    );
};
