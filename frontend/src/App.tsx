import { BrowserRouter, Routes, Route, Link, useNavigate } from 'react-router-dom';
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
    <header className="h-14 border-b flex items-center justify-between px-4 shrink-0 bg-card z-10 relative">
      <Link to="/" className="flex items-center gap-2 font-bold text-lg text-foreground hover:opacity-80">
        <Sparkles className="text-primary w-5 h-5" />
        AI Agent Orchestrator
      </Link>
      
      {token && <div className="flex items-center gap-4"><Link to="/tools" className="text-sm text-muted-foreground hover:text-foreground">Tools</Link><button onClick={handleLogout} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"><LogOut className="w-4 h-4" />Logout</button></div>}
    </header>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden">
        <Header />
        
        <AppErrorBoundary>
          <main className="min-h-0 flex-1 overflow-y-auto">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/build" element={<Builder />} />
              <Route path="/build/:id" element={<Builder />} />
              <Route path="/run/:workflowId/:runId" element={<RunViewer />} />
              <Route path="/tools" element={<Tools />} />
            </Routes>
          </main>
        </AppErrorBoundary>
      </div>
    </BrowserRouter>
  );
}

export default App;
