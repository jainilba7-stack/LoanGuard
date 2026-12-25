import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import api from '../api.js';

export default function LoginPage({ onAuth }) {
  const [reg, setReg] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'user' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (payload, endpoint) => {
    setError(''); setLoading(true);
    try { onAuth((await api.post(endpoint, payload)).data); }
    catch (err) { setError(err.response?.data?.message || 'Authentication failed'); }
    finally { setLoading(false); }
  };

  const cls = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm';
  return (
    <div className="flex min-h-[85vh] items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/15 p-3"><ShieldCheck className="h-8 w-8 text-emerald-400" /></div>
          <h1 className="text-2xl font-bold text-white">LoanGuard AI</h1>
          <p className="mt-1 text-sm text-slate-400">Bank Credit Policy & RBI Loan Compliance Auditor</p>
        </div>
        {error && <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}
        <form onSubmit={(e) => { e.preventDefault(); submit(form, reg ? '/auth/register' : '/auth/login'); }} className="space-y-3">
          {reg && <input className={cls} placeholder="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />}
          <input className={cls} type="email" placeholder="Email Address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <input className={cls} type="password" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          {reg && (
            <select className={cls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="user">Credit Officer / Borrower (User)</option>
              <option value="admin">Senior Credit Auditor (Admin)</option>
            </select>
          )}
          <button disabled={loading} className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
            {loading ? 'Please wait...' : reg ? 'Create Account' : 'Sign In'}
          </button>
        </form>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button disabled={loading} onClick={() => submit({ email: 'officer@loanguard.com', password: '123456' }, '/auth/login')} className="rounded-lg border border-sky-500/40 bg-sky-500/10 py-2 text-xs font-medium text-sky-300">Demo Credit Officer</button>
          <button disabled={loading} onClick={() => submit({ email: 'admin@loanguard.com', password: '123456' }, '/auth/login')} className="rounded-lg border border-amber-500/40 bg-amber-500/10 py-2 text-xs font-medium text-amber-300">Demo Senior Auditor</button>
        </div>
        <button onClick={() => { setReg(!reg); setError(''); }} className="mt-4 w-full text-center text-xs text-slate-400 hover:text-emerald-400">
          {reg ? 'Already have an account? Sign In' : 'Need an account? Register'}
        </button>
      </div>
    </div>
  );
}
