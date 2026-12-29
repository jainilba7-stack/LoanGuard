import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import LoanAudit from '../models/LoanAudit.js';
import { protect, authorize } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { uploadToCloudinary, callPythonAI, analyzeLoanWithAI, extractLoanWithAI, sendAuditEmail, nodeChatFallback } from '../config/services.js';

const router = express.Router();
const signToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

function calcReducingEmi(p, annualRate, n) {
  if (!p || !n) return 0;
  const r = annualRate / 12 / 100;
  if (!r) return Math.round(p / n);
  const f = Math.pow(1 + r, n);
  return Math.round((p * r * f) / (f - 1));
}

function calcEffectiveApr(p, fee, emi, n) {
  const net = p - fee;
  if (!net || !emi || !n || emi * n <= net) return 0;
  let lo = 0.0001, hi = 0.2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if ((emi * (1 - Math.pow(1 + mid, -n))) / mid > net) lo = mid; else hi = mid;
  }
  return Number((((lo + hi) / 2) * 12 * 100).toFixed(2));
}

function hasIllegalForeclosure(rateType, clause = '') {
  if (rateType !== 'floating') return false;
  const t = clause.toLowerCase();
  if (!/(foreclos|pre-?pay|closure|prepayment)/.test(t)) return false;
  if (/\b(nil|zero|no\s+(?:foreclosure|pre-?payment)\s+(?:charge|penalty)|0(?:\.0+)?\s*%)\b/.test(t)) return false;
  const pct = t.match(/(\d+(?:\.\d+)?)\s*%/);
  return pct ? Number(pct[1]) > 0 : /(penalt|charge|fee)/.test(t);
}

router.post('/auth/register', async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body;
    const u = await User.create({ name, email, password, role: role === 'admin' ? 'admin' : 'user' });
    res.status(201).json({ token: signToken(u._id), user: { _id: u._id, name: u.name, email: u.email, role: u.role } });
  } catch (e) { next(e); }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const u = await User.findOne({ email: String(req.body.email || '').toLowerCase() }).select('+password');
    if (!u || !(await bcrypt.compare(req.body.password || '', u.password))) return res.status(401).json({ message: 'Invalid email or password' });
    res.json({ token: signToken(u._id), user: { _id: u._id, name: u.name, email: u.email, role: u.role } });
  } catch (e) { next(e); }
});

router.get('/auth/me', protect, (req, res) => res.json({ user: req.user }));

router.get('/audits', protect, async (req, res, next) => {
  try {
    const flt = req.user.role === 'admin' ? {} : { user: req.user._id };
    res.json(await LoanAudit.find(flt).populate('user', 'name email role').sort({ createdAt: -1 }));
  } catch (e) { next(e); }
});

router.post('/audits/extract', protect, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'File is required for extraction' });
    res.json(await extractLoanWithAI(req.file));
  } catch (e) { next(e); }
});

const toNum = (v, d = 0) => { const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(n) ? n : d; };

router.post('/audits', protect, upload.single('file'), async (req, res, next) => {
  try {
    const ex = req.body.autoExtract === 'true' && req.file ? await extractLoanWithAI(req.file) : {};
    const bankName = req.body.bankName || ex.bankName || 'Unknown Bank';
    const loanRefNumber = String(req.body.loanRefNumber || ex.loanRefNumber || '').trim().toUpperCase();
    const loanType = req.body.loanType || ex.loanType || 'Home Loan';
    const rateType = (req.body.rateType || ex.rateType || 'floating').toLowerCase() === 'fixed' ? 'fixed' : 'floating';
    const principal = toNum(req.body.principal ?? ex.principal);
    const interestRate = toNum(req.body.interestRate ?? ex.interestRate);
    const tenureMonths = toNum(req.body.tenureMonths ?? ex.tenureMonths);
    const statedEmi = toNum(req.body.statedEmi ?? ex.statedEmi);
    const processingFee = toNum(req.body.processingFee ?? ex.processingFee);
    const foreclosureClause = req.body.foreclosureClause || ex.foreclosureClause || '';
    if (!loanRefNumber || !principal || !tenureMonths) return res.status(400).json({ message: 'loanRefNumber, principal, and tenureMonths are required' });

    // Rule 1: Duplicate Loan Ref Guard
    if (await LoanAudit.findOne({ user: req.user._id, loanRefNumber })) return res.status(400).json({ message: `Duplicate blocked: ${loanRefNumber} already exists.` });
    // Rule 2: EMI & Reducing-Balance Formula Verification
    const calculatedEmi = calcReducingEmi(principal, interestRate, tenureMonths);
    const effectiveApr = calcEffectiveApr(principal, processingFee, statedEmi || calculatedEmi, tenureMonths);
    const fraudFlags = [];
    if (statedEmi - calculatedEmi > Math.max(50, calculatedEmi * 0.01)) fraudFlags.push(`EMI Mismatch / Flat-Rate Trap (Stated ₹${statedEmi} vs True ₹${calculatedEmi})`);
    // Rule 3: Processing Fee Cap Check (> 2%)
    const feePct = (processingFee / principal) * 100;
    if (feePct > 2) fraudFlags.push(`Excessive Processing Fee (${feePct.toFixed(2)}% > 2.00% RBI guideline)`);
    // Rule 4: Floating-Rate Foreclosure Guard
    if (hasIllegalForeclosure(rateType, foreclosureClause)) fraudFlags.push('Illegal Foreclosure Penalty on Floating-Rate Loan (RBI Rule 1.1)');

    const [receiptUrl, ai] = await Promise.all([
      req.file ? uploadToCloudinary(req.file.buffer, req.file.originalname) : Promise.resolve(''),
      analyzeLoanWithAI({ bankName, loanRefNumber, loanType, rateType, principal, interestRate, tenureMonths, statedEmi, calculatedEmi, effectiveApr, processingFee, foreclosureClause, fraudFlags, role: req.user.role }),
    ]);
    res.status(201).json(await LoanAudit.create({
      user: req.user._id, bankName, loanRefNumber, loanType, rateType, principal, interestRate, tenureMonths,
      statedEmi, calculatedEmi, effectiveApr, processingFee, foreclosureClause, receiptUrl, fraudFlags,
      riskScore: ai.riskScore, riskLevel: ai.riskLevel, aiExplanation: ai.aiExplanation, citations: ai.citations || [],
    }));
  } catch (e) { next(e); }
});

router.put('/audits/:id/review', protect, authorize('admin'), async (req, res, next) => {
  try {
    const { status, reviewNote = '' } = req.body;
    if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ message: 'Status must be approved or rejected' });
    const audit = await LoanAudit.findById(req.params.id).populate('user', 'name email');
    if (!audit) return res.status(404).json({ message: 'Loan audit not found' });
    Object.assign(audit, { status, reviewNote, reviewedBy: req.user._id });
    await audit.save();
    res.json({ audit, emailSent: await sendAuditEmail(audit.user?.email, audit) });
  } catch (e) { next(e); }
});

router.get('/policies/stats', protect, async (_req, res) => {
  try { res.json(await callPythonAI('/stats', {}, 6000)); }
  catch {
    try {
      const col = mongoose.connection.db.collection('rbi_chunks');
      const [publicChunks, adminOnlyChunks, documents] = await Promise.all([
        col.countDocuments({ visibility: 'public' }),
        col.countDocuments({ visibility: 'admin_only' }),
        col.distinct('sourceFile'),
      ]);
      res.json({ totalChunks: publicChunks + adminOnlyChunks, publicChunks, adminOnlyChunks, documents });
    } catch { res.json({ totalChunks: 0, publicChunks: 0, adminOnlyChunks: 0, documents: [] }); }
  }
});

router.post('/ai/ingest', protect, authorize('admin'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Policy file required' });
    const fd = new FormData();
    fd.append('file', new Blob([req.file.buffer], { type: req.file.mimetype || 'application/octet-stream' }), req.file.originalname);
    fd.append('visibility', req.body.visibility === 'admin_only' ? 'admin_only' : 'public');
    res.json(await callPythonAI('/ingest', { method: 'POST', body: fd }, 45000));
  } catch (e) { next(e); }
});

router.post('/ai/ingest-url', protect, authorize('admin'), async (req, res, next) => {
  try {
    res.json(await callPythonAI('/ingest-url', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: req.body.url, visibility: req.body.visibility === 'admin_only' ? 'admin_only' : 'public' }),
    }, 45000));
  } catch (e) { next(e); }
});

router.post('/ai/chat', protect, async (req, res, next) => {
  const { message = '', history = [], preferredLang = 'en-IN' } = req.body;
  try {
    res.json(await callPythonAI('/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: history.slice(-6), role: req.user.role, userId: String(req.user._id), preferredLang }),
    }, 30000));
  } catch {
    try {
      const flt = req.user.role === 'admin' ? {} : { user: req.user._id };
      const allowed = req.user.role === 'admin' ? ['public', 'admin_only'] : ['public'];
      const words = message.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const [audits, rawChunks] = await Promise.all([
        LoanAudit.find(flt).sort({ createdAt: -1 }).limit(8).lean(),
        mongoose.connection.db.collection('rbi_chunks').find({ visibility: { $in: allowed } }, { projection: { _id: 0, embedding: 0 } }).limit(50).toArray(),
      ]);
      const chunks = rawChunks.map((c) => {
        const txt = String(c.text || '').toLowerCase();
        const hits = words.reduce((acc, w) => acc + (txt.includes(w) ? 1 : 0), 0);
        return { ...c, score: words.length ? Number((hits / words.length).toFixed(2)) : 0.5 };
      }).sort((a, b) => b.score - a.score).slice(0, 3);
      res.json(await nodeChatFallback({ message, history, audits, chunks, preferredLang }));
    } catch (e) { next(e); }
  }
});

export default router;
