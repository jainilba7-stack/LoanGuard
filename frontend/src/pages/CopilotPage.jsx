import { useRef, useState } from 'react';
import { Mic, MicOff, Volume2, VolumeX, Send, Upload, Link as LinkIcon, FileText } from 'lucide-react';
import api from '../api.js';

const stripMd = (t = '') => t.replace(/[*_`#>~[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
const fmt = (t = '') => t.split(/(\*\*[^*]+\*\*)/g).map((s, i) => s.startsWith('**') && s.endsWith('**') ? <strong key={i} className="font-semibold text-white">{s.slice(2, -2)}</strong> : s);

export default function CopilotPage({ user }) {
  const [messages, setMessages] = useState([{ role: 'assistant', content: 'Namaste! Ask about RBI rules, EMI/APR traps, or your audited loans in English, Gujarati, Hindi, Gujlish, or Hinglish.', detectedLanguage: 'en-IN', routeMode: 'POLICY RAG MODE', citations: [] }]);
  const [input, setInput] = useState('');
  const [lang, setLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [ttsOn, setTtsOn] = useState(true);
  const [loading, setLoading] = useState(false);
  const [policyFile, setPolicyFile] = useState(null);
  const [policyUrl, setPolicyUrl] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [kbMsg, setKbMsg] = useState('');
  const recRef = useRef(null);

  const speak = (text, dl = lang) => {
    if (!ttsOn || typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(stripMd(text)); u.lang = dl || lang;
    window.speechSynthesis.speak(u);
  };

  const send = async (override) => {
    const q = (override ?? input).trim();
    if (!q || loading) return;
    const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
    const next = [...messages, { role: 'user', content: q }];
    setMessages(next); setInput(''); setLoading(true);
    try {
      const { data: d } = await api.post('/ai/chat', { message: q, history, preferredLang: lang });
      setMessages([...next, { role: 'assistant', content: d.reply, detectedLanguage: d.detectedLanguage, routeMode: d.routeMode, citations: d.citations || [] }]);
      speak(d.reply, d.detectedLanguage);
    } catch (err) { setMessages([...next, { role: 'assistant', content: err.response?.data?.message || 'Copilot request failed.' }]); }
    finally { setLoading(false); }
  };

  const toggleMic = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert('SpeechRecognition is supported in Chrome/Edge.');
    if (listening) { recRef.current?.stop(); return setListening(false); }
    const rec = new SR(); rec.lang = lang; rec.interimResults = false;
    rec.onresult = (e) => { const s = e.results[0][0].transcript; setInput(s); send(s); };
    rec.onend = () => setListening(false); rec.onerror = () => setListening(false);
    recRef.current = rec; setListening(true); rec.start();
  };

  const ingestFile = async () => {
    if (!policyFile) return; setKbMsg('Ingesting...');
    try {
      const fd = new FormData(); fd.append('file', policyFile); fd.append('visibility', visibility);
      const { data: d } = await api.post('/ai/ingest', fd);
      setKbMsg(`Ingested ${d.sourceFile} (${d.chunks} chunks, ${d.visibility})`); setPolicyFile(null);
    } catch (err) { setKbMsg(err.response?.data?.message || 'File ingestion failed'); }
  };

  const ingestUrl = async () => {
    if (!policyUrl.trim()) return; setKbMsg('Ingesting URL...');
    try {
      const { data: d } = await api.post('/ai/ingest-url', { url: policyUrl.trim(), visibility });
      setKbMsg(`Ingested URL (${d.chunks} chunks, ${d.visibility})`); setPolicyUrl('');
    } catch (err) { setKbMsg(err.response?.data?.message || 'URL ingestion failed'); }
  };

  return (
    <div className={`grid gap-6 ${user.role === 'admin' ? 'lg:grid-cols-3' : 'lg:grid-cols-1'}`}>
      <div className={`${user.role === 'admin' ? 'lg:col-span-2' : ''} flex h-[78vh] flex-col rounded-2xl border border-slate-800 bg-slate-900 p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h1 className="text-lg font-bold text-white">Multilingual Voice Copilot</h1>
            <p className="text-xs text-slate-400">Scope: {user.role === 'admin' ? 'Public RBI + Internal Policy' : 'Public RBI Only'} • 6-turn memory</p>
          </div>
          <div className="flex items-center gap-2">
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs">
              <option value="en-IN">English / Hinglish (en-IN)</option>
              <option value="gu-IN">ગુજરાતી / Gujlish (gu-IN)</option>
              <option value="hi-IN">हिंदी / Hinglish (hi-IN)</option>
            </select>
            <button onClick={() => setTtsOn(!ttsOn)} className="rounded-lg border border-slate-700 p-1.5 hover:bg-slate-800">
              {ttsOn ? <Volume2 className="h-4 w-4 text-emerald-400" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
            </button>
          </div>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${m.role === 'user' ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-200'}`}>
                {m.routeMode && <div className="mb-1 text-[10px] uppercase tracking-wide text-emerald-400">{m.routeMode}{m.detectedLanguage ? ` • ${m.detectedLanguage}` : ''}</div>}
                <div className="whitespace-pre-wrap">{fmt(m.content)}</div>
                {m.citations?.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{m.citations.map((c, j) => <span key={j} className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-sky-300"><FileText className="h-2.5 w-2.5" /> {c.sourceFile} p.{c.page}</span>)}</div>}
              </div>
            </div>
          ))}
          {loading && <div className="animate-pulse text-xs text-slate-400">Searching RBI policy chunks & live audits...</div>}
        </div>
        <div className="mt-3 flex items-center gap-2 border-t border-slate-800 pt-3">
          <button onClick={toggleMic} className={`rounded-xl border p-2.5 ${listening ? 'animate-pulse border-rose-500 bg-rose-500/20 text-rose-300' : 'border-slate-700 bg-slate-950 text-slate-300'}`}>
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Ask in English, ગુજરાતી, हिंदी, Gujlish or Hinglish..." className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          <button onClick={() => send()} disabled={loading} className="rounded-xl bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-500 disabled:opacity-50"><Send className="h-4 w-4" /></button>
        </div>
      </div>

      {user.role === 'admin' && (
        <div className="h-fit space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-base font-bold text-white">Knowledge Base Ingestion</h2>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
            <option value="public">Public (RBI Circulars)</option>
            <option value="admin_only">Admin Only (Internal Bank Policy)</option>
          </select>
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
            <label className="text-xs text-slate-300">Upload (.pdf, .txt, .md, .csv)</label>
            <input type="file" accept=".pdf,.txt,.md,.csv" onChange={(e) => setPolicyFile(e.target.files?.[0] || null)} className="w-full text-xs text-slate-300" />
            <button onClick={ingestFile} disabled={!policyFile} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white disabled:opacity-40"><Upload className="h-3.5 w-3.5" /> Ingest File</button>
          </div>
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
            <label className="text-xs text-slate-300">Ingest https:// Web Circular</label>
            <input value={policyUrl} onChange={(e) => setPolicyUrl(e.target.value)} placeholder="https://rbi.org.in/..." className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs" />
            <button onClick={ingestUrl} disabled={!policyUrl.trim()} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white disabled:opacity-40"><LinkIcon className="h-3.5 w-3.5" /> Ingest URL</button>
          </div>
          {kbMsg && <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs text-sky-300">{kbMsg}</div>}
        </div>
      )}
    </div>
  );
}
