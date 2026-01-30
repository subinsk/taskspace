import { useAuth } from '../sidepanel/features/auth/useAuth';
import { TabLoginPage } from './components/TabLoginPage';
import { TabLayout } from './layouts/TabLayout';
import { WorkspaceList } from '../sidepanel/features/workspaces/WorkspaceList';

function TabApp() {
    const { user, loading: authLoading } = useAuth();

    if (authLoading) {
        return (
            <div className="flex h-screen items-center justify-center bg-brand-bg-base">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-primary mx-auto mb-4"></div>
                    <p className="text-gray-600">Loading...</p>
                </div>
            </div>
        );
    }

    if (!user) {
        return <TabLoginPage />;
    }

    return (
        <TabLayout>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <WorkspaceList />
            </div>
        </TabLayout>
    );
}

export default TabApp;
