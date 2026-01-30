import type { ReactNode } from 'react';
import { useAuth } from '../../sidepanel/features/auth/useAuth';

interface TabLayoutProps {
    children: ReactNode;
}

export const TabLayout = ({ children }: TabLayoutProps) => {
    const { user, logout } = useAuth();

    return (
        <div className="flex flex-col h-screen bg-brand-bg-base">
            {/* Header */}
            <header className="px-8 py-4 border-b border-brand-bg-muted flex items-center justify-between bg-white shadow-sm">
                <div className="flex items-center space-x-4">
                    <img src="/logo.png" alt="Taskspace" className="h-10" />
                    <h1 className="text-xl font-semibold text-brand-secondary">Taskspace</h1>
                </div>

                <div className="flex items-center space-x-4">
                    {user?.avatar_url ? (
                        <img src={user.avatar_url} alt="" className="w-8 h-8 rounded-full" />
                    ) : (
                        <div className="w-8 h-8 rounded-full bg-brand-primary/10 flex items-center justify-center text-brand-primary text-sm font-bold">
                            {user?.name?.[0] || user?.email?.[0]}
                        </div>
                    )}
                    <span className="text-sm text-gray-600">{user?.email}</span>
                    <button
                        onClick={logout}
                        className="text-sm text-gray-500 hover:text-red-500 underline transition-colors"
                    >
                        Logout
                    </button>
                </div>
            </header>

            {/* Main Content - Full Width */}
            <main className="flex-1 overflow-y-auto">
                <div className="max-w-7xl mx-auto px-8 py-6">
                    {children}
                </div>
            </main>
        </div>
    );
};
