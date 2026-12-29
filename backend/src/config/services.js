import { v2 as cloudinary } from 'cloudinary';
import nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';

cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
const AI_URL = () => process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
const GEMINI_MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';

export const uploadToCloudinary = (buffer, filename = 'doc') =>
  new Promise((resolve) => {
    if (!buffer || !process.env.CLOUDINARY_CLOUD_NAME) return resolve('');
    let done = false;
    const finish = (url) => { if (!done) { done = true; clearTimeout(t); resolve(url); } };
    const t = setTimeout(() => finish(''), 8000);
    cloudinary.uploader.upload_stream(
      { folder: 'loanguard', resource_type: 'auto', public_id: `${Date.now()}_${filename.replace(/[^\w.-]/g, '_')}` },
      (err, res) => finish(err ? '' : res?.secure_url || '')
    ).end(buffer);
  });

export async function callPythonAI(endpoint, options = {}, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${AI_URL()}${endpoint}`, { ...options, signal: ctl.signal });
    if (!res.ok) throw new Error(`AI ${res.status}: ${await res.text()}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

export function ruleFallbackAudit(payload) {
  const flags = payload.fraudFlags || [];
  const riskScore = flags.length === 0 ? 12 : flags.length === 1 ? 52 : Math.min(95, 62 + flags.length * 11);
  const riskLevel = riskScore >= 70 ? 'HIGH' : riskScore >= 40 ? 'MEDIUM' : 'LOW';
  const aiExplanation = flags.length
    ? `Deterministic audit flagged ${flags.length} issue(s): ${flags.join(' | ')}. Review against RBI Fair Practices Code.`
    : 'All mathematical checks passed: EMI matches reducing-balance formula, fee <= 2%, and no illegal floating-rate foreclosure clause.';
  return { riskScore, riskLevel, aiExplanation, citations: [] };
}

export function regexExtractLoan(buffer, filename = '') {
  const text = buffer ? buffer.toString('utf8') : '';
  const num = (re, d = 0) => (text.match(re) ? Number(text.match(re)[1].replace(/,/g, '')) : d);
  const str = (re, d = '') => (text.match(re)?.[1] || d).trim();
  const first = text.split(/\r?\n/).find((l) => l.trim()) || filename;
  const rateRaw = str(/Interest Rate Type:\s*(.+)/i) || str(/\b(floating|fixed)\b/i);
  return {
    bankName: str(/^([A-Z][A-Za-z0-9 &.,'-]+?)(?:\s[—-]|$)/m, first.slice(0, 50)),
    loanRefNumber: str(/Loan Reference Number:\s*([A-Z0-9-]+)/i) || str(/Ref(?:erence)?\s*(?:No\.?|#)?:\s*([A-Z0-9-]+)/i),
    loanType: str(/Loan Type:\s*([^\n|]+)/i, 'Home Loan'),
    rateType: /fixed/i.test(rateRaw) ? 'fixed' : 'floating',
    principal: num(/Principal[^:\n]*?:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i),
    interestRate: num(/Interest Rate:\s*([\d.]+)\s*%/i),
    tenureMonths: num(/Tenure:\s*(\d+)\s*Months?/i),
    statedEmi: num(/(?:Monthly\s+)?EMI[^:\n]*?:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i),
    processingFee: num(/Processing Fee:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i),
    foreclosureClause: str(/Foreclosure[^:\n]*:\s*(.+)/i),
  };
}

const geminiJson = async (prompt) => {
  const res = await new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY }).models.generateContent({ model: GEMINI_MODEL(), contents: prompt });
  return JSON.parse((res.text || '').replace(/```json|```/g, '').trim());
};

export async function analyzeLoanWithAI(payload) {
  try { return await callPythonAI('/audit-loan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 12000); }
  catch {
    if (process.env.GOOGLE_API_KEY) {
      try { return { ...ruleFallbackAudit(payload), ...(await geminiJson(`Audit as JSON {"riskScore":0-100,"riskLevel":"LOW|MEDIUM|HIGH","aiExplanation":"..."}. Data: ${JSON.stringify(payload)}`)), citations: [] }; }
      catch { return ruleFallbackAudit(payload); }
    }
    return ruleFallbackAudit(payload);
  }
}

export async function extractLoanWithAI(file) {
  const isText = /\.(txt|md|csv)$/i.test(file.originalname || '');
  try {
    const fd = new FormData();
    fd.append('file', new Blob([file.buffer], { type: file.mimetype || 'application/octet-stream' }), file.originalname);
    return await callPythonAI('/extract-loan', { method: 'POST', body: fd }, 35000);
  } catch (pyErr) {
    if (process.env.GOOGLE_API_KEY) {
      try {
        const prompt = 'Extract JSON with keys bankName, loanRefNumber, loanType, rateType ("floating"|"fixed"), principal, interestRate, tenureMonths, statedEmi, processingFee, foreclosureClause. Return empty string/0 if missing.';
        const mime = file.mimetype || (/\.pdf$/i.test(file.originalname) ? 'application/pdf' : 'image/png');
        const contents = isText
          ? `${prompt}\n${file.buffer.toString('utf8')}`
          : [prompt, { inlineData: { data: file.buffer.toString('base64'), mimeType: mime } }];
        return await geminiJson(contents);
      } catch (gErr) {
        if (!isText) throw new Error(`PDF/Image extraction failed (AI service & Gemini fallback unavailable): ${gErr.message}`);
      }
    }
    if (!isText) throw new Error(`PDF/Image auto-extract failed: ${pyErr.message}. Ensure Python AI service is running or fill fields manually.`);
    return regexExtractLoan(file.buffer, file.originalname);
  }
}

export async function sendAuditEmail(to, audit) {
  if (!to || !process.env.SMTP_USER || !process.env.SMTP_PASS) return false;
  try {
    const port = Number(process.env.SMTP_PORT || 465);
    const tx = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    const color = audit.status === 'approved' ? '#059669' : '#dc2626';
    await tx.sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER, to,
      subject: `LoanGuard AI: ${audit.loanRefNumber} — ${audit.status.toUpperCase()}`,
      html: `<div style="font-family:sans-serif;border-left:5px solid ${color};padding:16px"><h2 style="color:${color};margin:0 0 8px">${audit.loanRefNumber} — ${audit.status.toUpperCase()}</h2><p><b>Bank:</b> ${audit.bankName} | <b>Risk:</b> ${audit.riskLevel} (${audit.riskScore}/100)</p><p><b>EMI:</b> Stated ₹${audit.statedEmi} vs True ₹${audit.calculatedEmi} | <b>APR:</b> ${audit.effectiveApr}%</p><p><b>Flags:</b> ${audit.fraudFlags?.join(', ') || 'None'}</p><p><b>Note:</b> ${audit.reviewNote || 'N/A'}</p></div>`,
    });
    return true;
  } catch (err) { console.warn('Email skipped:', err.message); return false; }
}

const AUDIT_WORDS = /\b(emi|fee|processing|apr|foreclosure|prepayment|penalty|flat|trap|audit|risk|ketlu|kitna|charge|mange|fraud|galat|gadbad|violation|violations)\b/i;

export async function nodeChatFallback({ message, history = [], audits = [], chunks = [], preferredLang = 'en-IN' }) {
  const routeMode = AUDIT_WORDS.test(message) ? 'EMI & FEE AUDIT MODE' : 'POLICY RAG MODE';
  const dbCtx = audits.map((r) => `${r.bankName} (${r.loanRefNumber}): Principal ₹${r.principal}, ${r.interestRate}% (${r.rateType}), Stated EMI ₹${r.statedEmi} vs True ₹${r.calculatedEmi}, Fee ₹${r.processingFee}, Risk ${r.riskLevel} (${r.riskScore}/100), Status ${r.status}, Flags: ${r.fraudFlags?.join(', ') || 'None'}.`).join('\n') || 'No loan audits yet.';
  const polCtx = chunks.map((c) => `[${c.sourceFile} p.${c.page}]: ${c.text}`).join('\n\n') || 'No matching policy clauses found for your role.';
  const citations = chunks.map((c) => ({ sourceFile: c.sourceFile, page: c.page, score: c.score || 0.75 }));
  if (process.env.GOOGLE_API_KEY) {
    try {
      const prompt = `You are LoanGuard AI [${routeMode}]. Reply strictly in user's exact language/script (en-IN, gu-IN, hi-IN, Gujlish, or Hinglish). Never invent restricted admin_only policies absent from POLICY.\nHISTORY: ${JSON.stringify(history.slice(-6))}\nLIVE AUDITS:\n${dbCtx}\n\nPOLICY:\n${polCtx}\n\nQUESTION: ${message}\nReturn JSON {"reply":"...","detectedLanguage":"en-IN|gu-IN|hi-IN","confidence":0.9,"routeMode":"${routeMode}"}`;
      const data = await geminiJson(prompt);
      return { ...data, routeMode, citations };
    } catch { /* fall through to deterministic reply */ }
  }
  return { reply: audits.length ? `Python AI service is currently unreachable, showing live audit summary:\n${dbCtx}` : 'Python AI service is currently unreachable. Please check AI_SERVICE_URL on Render.', detectedLanguage: preferredLang, confidence: 0.5, routeMode, citations };
}
