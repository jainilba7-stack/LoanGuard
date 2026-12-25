import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.API_URL || 'http://localhost:5000/api';

const readFileBlob = (name) => {
  const buf = fs.readFileSync(path.join(__dirname, name));
  return new Blob([buf], { type: 'text/plain' });
};

async function login(email, password) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Login failed for ${email}: ${data.message}`);
  return data.token;
}

async function ingest(token, filename, visibility) {
  const fd = new FormData();
  fd.append('file', readFileBlob(filename), filename);
  fd.append('visibility', visibility);
  const res = await fetch(`${BASE}/ai/ingest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Ingest failed for ${filename}: ${data.message}`);
  return data;
}

async function uploadLoan(token, filename) {
  const fd = new FormData();
  fd.append('file', readFileBlob(filename), filename);
  fd.append('autoExtract', 'true');
  const res = await fetch(`${BASE}/audits`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  return { status: res.status, data: await res.json() };
}

async function chat(token, message, preferredLang = 'en-IN') {
  const res = await fetch(`${BASE}/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, history: [], preferredLang }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Chat failed: ${data.message}`);
  return data;
}

async function main() {
  console.log('=== LoanGuard AI End-to-End Verification ===\n');

  // 1. Admin login & Knowledge Base ingestion
  const adminToken = await login('admin@loanguard.com', '123456');
  const userToken = await login('officer@loanguard.com', '123456');
  console.log('[1] Logged in as Demo Admin & Demo Credit Officer');

  const pubIngest = await ingest(adminToken, 'RBI_Fair_Practices_2026.txt', 'public');
  const privIngest = await ingest(adminToken, 'Internal_Bank_Credit_Policy_2026.txt', 'admin_only');
  console.log('    Public ingest:', pubIngest);
  console.log('    Admin-only ingest:', privIngest);

  // 2. Trap Loan Audit
  const trap = await uploadLoan(userToken, 'Trap_Sanction_Letter_ApexBank.txt');
  console.log('\n[2] Trap Loan Audit Status:', trap.status);
  console.log('    Risk:', trap.data.riskLevel, trap.data.riskScore, '| Stated vs True EMI:', trap.data.statedEmi, 'vs', trap.data.calculatedEmi);
  console.log('    Flags:', trap.data.fraudFlags);
  console.log('    Citations:', trap.data.citations);

  // 3. Clean Loan Audit
  const clean = await uploadLoan(userToken, 'Clean_Sanction_Letter_SBI.txt');
  console.log('\n[3] Clean Loan Audit Status:', clean.status);
  console.log('    Risk:', clean.data.riskLevel, clean.data.riskScore, '| Flags:', clean.data.fraudFlags);

  // 4. Duplicate Guard Check
  const dup = await uploadLoan(userToken, 'Clean_Sanction_Letter_SBI.txt');
  console.log('\n[4] Duplicate Guard HTTP Status:', dup.status, '| Message:', dup.data.message);

  // 5. RBAC Security Chat Check
  const rbacQ = 'What is the CIBIL score and FOIR threshold in Clause A-1 for home loans above 25 lakhs?';
  const userChat = await chat(userToken, rbacQ);
  const adminChat = await chat(adminToken, rbacQ);
  console.log('\n[5] RBAC Chat Check:');
  console.log('    User reply (must NOT leak admin_only):', userChat.reply);
  console.log('    User citations:', userChat.citations);
  console.log('    Admin reply (SHOULD include Clause A-1):', adminChat.reply);
  console.log('    Admin citations:', adminChat.citations);

  // 6. Multilingual Gujlish Copilot Check
  const guj = await chat(
    userToken,
    'Mara floating home loan par bank 2.5% foreclosure charge mange che, aa RBI rule mujab legal che?',
    'gu-IN'
  );
  console.log('\n[6] Gujlish Copilot Check:');
  console.log('    Language:', guj.detectedLanguage, '| Mode:', guj.routeMode);
  console.log('    Reply:', guj.reply);
  console.log('    Citations:', guj.citations);
}

main().catch((err) => {
  console.error('\nE2E Test Error:', err.message);
  process.exit(1);
});
