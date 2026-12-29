import { useEffect, useState } from 'react';
import { Upload, Sparkles, CheckCircle2, XCircle, Eye, AlertTriangle, FileText } from 'lucide-react';
import api from '../api.js';

const EMPTY = { bankName: '', loanRefNumber: '', loanType: 'Home Loan', rateType: 'floating', principal: '', interestRate: '', tenureMonths: '', statedEmi: '', processingFee: '', foreclosureClause: '' };
const RISK = { LOW: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', MEDIUM: 'bg-amber-500/15 text-amber-300 border-amber-500/40', HIGH: 'bg-rose-500/15 text-rose-300 border-rose-500/40' };
const INP = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm';

export default function DashboardPage({ user }) {
  const [audits, setAudits] = useState([]);
  const [stats, setStats] = useState({ totalChunks: 0, publicChunks: 0, adminOnlyChunks: 0 });
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');

  const load = async () => {
    try {
      const [a, s] = await Promise.all([api.get('/audits'), api.get('/policies/stats')]);
      setAudits(a.data || []); setStats(s.data || {});
    } catch (err) { setError(err.response?.data?.message || 'Failed to load dashboard'); }
  };
  useEffect(() => { load(); }, []);

  const handleExtract = async (f = file) => {
    if (!f) return;
    setExtracting(true); setError(''); setMsg('');
    try {
      const fd = new FormData(); fd.append('file', f);
      const { data: d } = await api.post('/audits/extract', fd);
      const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? n : ''; };
      setForm({ bankName: d.bankName || '', loanRefNumber: d.loanRefNumber || '', loanType: d.loanType || 'Home Loan', rateType: /fixed/i.test(d.rateType || '') ? 'fixed' : 'floating', principal: num(d.principal), interestRate: num(d.interestRate), tenureMonths: num(d.tenureMonths), statedEmi: num(d.statedEmi), processingFee: num(d.processingFee), foreclosureClause: d.foreclosureClause || '' });
      setMsg('Auto-extracted loan terms. Review and click Run Compliance Audit.');
    } catch (err) { setError(err.response?.data?.message || 'Auto-extract failed'); }
    finally { setExtracting(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append('file', file);
      await api.post('/audits', fd);
      setForm(EMPTY); setFile(null); setMsg('Loan sanction letter audited.'); await load();
    } catch (err) { setError(err.response?.data?.message || 'Audit submission failed'); }
    finally { setBusy(false); }
  };

  const review = async (id, status) => {
    const reviewNote = window.prompt(`Optional note for ${status.toUpperCase()}:`) || '';
    try {
      const { data } = await api.put(`/audits/${id}/review`, { status, reviewNote });
      setMsg(`Audit ${status.toUpperCase()}${data.emailSent ? ' — email sent!' : ''}`); await load();
    } catch (err) { setError(err.response?.data?.message || 'Review failed'); }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4"><div className="text-xs text-slate-400">Total Audits</div><div className="mt-1 text-2xl font-bold">{audits.length}</div></div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4"><div className="text-xs text-rose-300">High Risk</div><div className="mt-1 text-2xl font-bold text-rose-400">{audits.filter((a) => a.riskLevel === 'HIGH').length}</div></div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4"><div className="text-xs text-amber-300">Pending Review</div><div className="mt-1 text-2xl font-bold text-amber-400">{audits.filter((a) => a.status === 'pending').length}</div></div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4"><div className="text-xs text-emerald-300">Policy Chunks</div><div className="mt-1 text-2xl font-bold text-emerald-400">{stats.publicChunks} <span className="text-xs font-normal text-slate-400">pub / {stats.adminOnlyChunks} int</span></div></div>
      </div>

      {error && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}
      {msg && <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">{msg}</div>}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Upload className="h-5 w-5 text-emerald-400" /> Upload Loan Sanction Letter</h2>
          <div className="flex items-center gap-2">
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.md,.csv" onChange={(e) => { const f = e.target.files?.[0] || null; setFile(f); if (f) handleExtract(f); }} className="text-xs text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:text-emerald-300" />
            <button type="button" disabled={!file || extracting} onClick={() => handleExtract()} className="flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-300 disabled:opacity-40">
              <Sparkles className="h-3.5 w-3.5" /> {extracting ? 'Extracting...' : 'Auto-Extract'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <input className={INP} placeholder="Bank Name" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} required />
          <input className={INP} placeholder="Loan Ref #" value={form.loanRefNumber} onChange={(e) => setForm({ ...form, loanRefNumber: e.target.value })} required />
          <input className={INP} placeholder="Loan Type" value={form.loanType} onChange={(e) => setForm({ ...form, loanType: e.target.value })} />
          <select className={INP} value={form.rateType} onChange={(e) => setForm({ ...form, rateType: e.target.value })}><option value="floating">Floating Rate</option><option value="fixed">Fixed Rate</option></select>
          <input className={INP} type="number" placeholder="Principal (₹)" value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })} required />
          <input className={INP} type="number" step="0.01" placeholder="Interest Rate (%)" value={form.interestRate} onChange={(e) => setForm({ ...form, interestRate: e.target.value })} required />
          <input className={INP} type="number" placeholder="Tenure (Months)" value={form.tenureMonths} onChange={(e) => setForm({ ...form, tenureMonths: e.target.value })} required />
          <input className={INP} type="number" placeholder="Stated EMI (₹)" value={form.statedEmi} onChange={(e) => setForm({ ...form, statedEmi: e.target.value })} required />
          <input className={INP} type="number" placeholder="Processing Fee (₹)" value={form.processingFee} onChange={(e) => setForm({ ...form, processingFee: e.target.value })} />
          <button disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">{busy ? 'Auditing...' : 'Run Compliance Audit'}</button>
        </div>
        <input className={`w-full ${INP}`} placeholder="Foreclosure / Pre-payment Clause" value={form.foreclosureClause} onChange={(e) => setForm({ ...form, foreclosureClause: e.target.value })} />
        {error && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">{error}</div>}
        {msg && <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">{msg}</div>}
      </form>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Loan Compliance Audit Queue</h2>
        {!audits.length && <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">No loan audits yet. Upload a sample sanction letter above.</div>}
        {audits.map((a) => (
          <div key={a._id} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-white">{a.bankName}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">{a.loanRefNumber}</span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${RISK[a.riskLevel] || RISK.LOW}`}>{a.riskLevel} • {a.riskScore}/100</span>
                  <span className="rounded-full border border-slate-700 px-2.5 py-0.5 text-xs uppercase text-slate-300">{a.status}</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{a.loanType} • {a.rateType.toUpperCase()} • ₹{Number(a.principal).toLocaleString('en-IN')} • {a.interestRate}% • {a.tenureMonths}mo • Fee ₹{Number(a.processingFee).toLocaleString('en-IN')}</p>
              </div>
              <div className="flex items-center gap-2">
                {a.receiptUrl && <button onClick={() => setPreview(a.receiptUrl)} className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs hover:bg-slate-800"><Eye className="h-3.5 w-3.5" /> Proof</button>}
                {user.role === 'admin' && a.status === 'pending' && <>
                  <button onClick={() => review(a._id, 'approved')} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-1.5 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                  <button onClick={() => review(a._id, 'rejected')} className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-600/20 px-2.5 py-1.5 text-xs text-rose-300"><XCircle className="h-3.5 w-3.5" /> Reject</button>
                </>}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-950 p-3 text-center text-xs">
              <div><div className="text-slate-400">Stated EMI</div><div className="text-sm font-bold text-white">₹{Number(a.statedEmi).toLocaleString('en-IN')}</div></div>
              <div><div className="text-slate-400">True Reducing EMI</div><div className="text-sm font-bold text-emerald-400">₹{Number(a.calculatedEmi).toLocaleString('en-IN')}</div></div>
              <div><div className="text-slate-400">Effective APR</div><div className="text-sm font-bold text-amber-400">{a.effectiveApr}%</div></div>
            </div>
            {a.fraudFlags?.length > 0 && <div className="flex flex-wrap gap-2">{a.fraudFlags.map((f, i) => <span key={i} className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300"><AlertTriangle className="h-3.5 w-3.5" /> {f}</span>)}</div>}
            <p className="text-sm text-slate-300">{a.aiExplanation}</p>
            {a.reviewNote && <p className="text-xs text-amber-300"><b>Auditor Note:</b> {a.reviewNote}</p>}
            {a.citations?.length > 0 && <div className="flex flex-wrap gap-2">{a.citations.map((c, i) => <span key={i} className="flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300"><FileText className="h-3 w-3" /> {c.sourceFile} • p.{c.page} ({Number(c.score || 0).toFixed(2)})</span>)}</div>}
          </div>
        ))}
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setPreview('')}>
          <div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex justify-between"><span className="text-sm font-semibold">Document Preview</span><button onClick={() => setPreview('')} className="rounded bg-slate-800 px-2.5 py-1 text-xs">Close</button></div>
            {/\.(png|jpg|jpeg|webp)$/i.test(preview) ? <img src={preview} alt="Proof" className="w-full rounded-lg" /> : <iframe src={preview} title="Document" className="h-[65vh] w-full rounded-lg bg-white" />}
          </div>
        </div>
      )}
    </div>
  );
}
