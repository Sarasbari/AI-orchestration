import { BrowserRouter, Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { Dashboard } from './pages/Dashboard';
import { Builder } from './pages/Builder';
import { AuthPage } from './pages/Auth';
import { RunViewer } from './pages/RunViewer';
import { Tools } from './pages/Tools';
import { Sparkles, LogOut } from 'lucide-react';
import { api } from './lib/api';
import { AppErrorBoundary } from './components/AppErrorBoundary';

function Header() {
  const navigate = useNavigate();
  const token = localStorage.getItem('token');
  
  const handleLogout = () => {
    api.auth.logout();
    navigate('/auth');
  };

  return (
    <header className="h-14 border-b-[3px] border-foreground flex items-center justify-between px-4 shrink-0 bg-card z-10 relative">
      <Link to="/" className="flex items-center gap-2 font-black tracking-tight text-lg text-foreground hover:opacity-80">
        <Sparkles className="text-primary w-5 h-5" />
        AI Agent Orchestrator
      </Link>
      
      {token && <div className="flex items-center gap-3"><Link to="/tools" className="brutal-btn-sm px-3 py-1 text-sm font-medium text-foreground bg-secondary">Tools</Link><button onClick={handleLogout} className="brutal-btn-sm flex items-center gap-2 px-3 py-1 text-sm font-medium text-foreground bg-secondary"><LogOut className="w-4 h-4" />Logout</button></div>}
    </header>
  );
}

function RequireAuth({ children }: { children: React.ReactElement }) {
  return localStorage.getItem('token') ? children : <Navigate to="/auth" replace />;
}

function App() {
  return (
    <BrowserRouter>
      <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden">
        <Header />
        
        <AppErrorBoundary>
          <main className="min-h-0 flex-1 overflow-y-auto">
            <Routes>
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
              <Route path="/build" element={<RequireAuth><Builder /></RequireAuth>} />
              <Route path="/build/:id" element={<RequireAuth><Builder /></RequireAuth>} />
              <Route path="/run/:workflowId/:runId" element={<RequireAuth><RunViewer /></RequireAuth>} />
              <Route path="/tools" element={<RequireAuth><Tools /></RequireAuth>} />
            </Routes>
          </main>
        </AppErrorBoundary>
      </div>
    </BrowserRouter>
  );
}

export default App;
