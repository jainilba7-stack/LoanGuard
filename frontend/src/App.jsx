import { useState } from 'react';
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { ShieldCheck, LayoutDashboard, Bot, LogOut } from 'lucide-react';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import CopilotPage from './pages/CopilotPage.jsx';

const readUser = () => {
  try { const t = localStorage.getItem('vg_token'), r = localStorage.getItem('vg_user'); return t && r ? JSON.parse(r) : null; }
  catch { return null; }
};

export default function App() {
  const [user, setUser] = useState(readUser);
  const { pathname } = useLocation();
  const handleAuth = ({ token, user: u }) => { localStorage.setItem('vg_token', token); localStorage.setItem('vg_user', JSON.stringify(u)); setUser(u); };
  const logout = () => { localStorage.removeItem('vg_token'); localStorage.removeItem('vg_user'); setUser(null); };
  const nav = (p) => `flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${pathname === p ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-slate-300 hover:bg-slate-800'}`;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {user && (
        <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
            <div className="flex items-center gap-6">
              <Link to="/dashboard" className="flex items-center gap-2 font-bold text-lg text-white">
                <ShieldCheck className="h-6 w-6 text-emerald-400" /> LoanGuard <span className="text-emerald-400">AI</span>
              </Link>
              <nav className="flex items-center gap-2">
                <Link to="/dashboard" className={nav('/dashboard')}><LayoutDashboard className="h-4 w-4" /> Dashboard</Link>
                <Link to="/copilot" className={nav('/copilot')}><Bot className="h-4 w-4" /> AI Copilot</Link>
              </nav>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden text-right text-xs sm:block">
                <div className="font-semibold text-slate-200">{user.name}</div>
                <div className={user.role === 'admin' ? 'text-amber-400' : 'text-sky-400'}>{user.role === 'admin' ? 'Senior Auditor' : 'Credit Officer'}</div>
              </div>
              <button onClick={logout} className="flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800">
                <LogOut className="h-3.5 w-3.5" /> Logout
              </button>
            </div>
          </div>
        </header>
      )}
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage onAuth={handleAuth} />} />
          <Route path="/dashboard" element={user ? <DashboardPage user={user} /> : <Navigate to="/login" replace />} />
          <Route path="/copilot" element={user ? <CopilotPage user={user} /> : <Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
        </Routes>
      </main>
    </div>
  );
}
