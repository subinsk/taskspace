import { useAuth } from './features/auth/useAuth';
import { LoginPage } from './features/auth/LoginPage';
import { MainLayout } from './layouts/MainLayout';
import { WorkspaceList } from './features/workspaces/WorkspaceList';

function App() {
  const { user, loading: authLoading } = useAuth();

  if (authLoading) return <div className="flex h-screen items-center justify-center">Loading...</div>;

  if (!user) {
    return <LoginPage />;
  }

  return (
    <MainLayout>
      <div className="p-2">
        <WorkspaceList />
      </div>
    </MainLayout>
  );
}

export default App;
