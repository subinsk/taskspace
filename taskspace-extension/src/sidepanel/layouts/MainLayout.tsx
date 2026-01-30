import type { ReactNode } from 'react';
import { useAuth } from '../features/auth/useAuth';

interface MainLayoutProps {
    children: ReactNode;
}

export const MainLayout = ({ children }: MainLayoutProps) => {
    const { user, logout } = useAuth();

    return (
        <div className="flex flex-col h-screen bg-brand-bg-base">
            {/* Header */}
            <header className="p-4 border-b border-brand-bg-muted flex items-center justify-between">
                <img src="/logo.png" alt="Taskspace" className="h-8" />

                <div className="flex items-center space-x-2">
                    {user?.avatar_url ? (
                        <img src={user.avatar_url} alt="" className="w-6 h-6 rounded-full" />
                    ) : (
                        <div className="w-6 h-6 rounded-full bg-brand-primary/10 flex items-center justify-center text-brand-primary text-xs font-bold">
                            {user?.name?.[0] || user?.email?.[0]}
                        </div>
                    )}
                    <button
                        onClick={logout}
                        className="text-xs text-gray-400 hover:text-red-500 underline"
                    >
                        Logout
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto">
                {children}
            </main>
        </div>
    );
};
