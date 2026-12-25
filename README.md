# LoanGuard AI — Bank Credit Policy & RBI Loan Compliance Auditor

A clean, modular 3-tier AI application matching the VendorGuard AI architecture:
- **Frontend (`frontend/`, port `5173`)**: React + Vite + Tailwind CSS + Web Speech API (EN / GU / HI / Gujlish / Hinglish)
- **Backend (`backend/`, port `5000`)**: Node.js + Express 5 + MongoDB/Mongoose + JWT RBAC + Cloudinary + Nodemailer + 3-tier AI fallback
- **AI Service (`ai-service/`, port `8000`)**: Python FastAPI + LangChain LCEL (`RunnableParallel`, `RunnableBranch`, `MessagesPlaceholder`, `PydanticOutputParser`) + Google GenAI (`gemini-3.1-flash-lite`, `gemini-embedding-001`) + MongoDB Vector Search / Cosine Fallback

## Setup & Install

1. **Python AI Microservice**
```bash
cd ai-service
pip install -r requirements.txt
```
2. **Node.js Backend**
```bash
cd backend
npm install
npm run seed
```
3. **React Frontend**
```bash
cd frontend
npm install
```

> Copy each `.env.example` to `.env` if setting up on a fresh machine.

## Run All 3 Servers (3 Terminals from Project Root)

- **Terminal 1 (AI Service — port 8000)**:
```bash
npm run dev:ai
```
- **Terminal 2 (Backend API — port 5000)**:
```bash
npm run dev:backend
```
- **Terminal 3 (Frontend UI — port 5173)**:
```bash
npm run dev:frontend
```

## Demo Logins

- **Senior Auditor (Admin)**: `admin@loanguard.com` / `123456`
- **Credit Officer (User)**: `officer@loanguard.com` / `123456`

## Automated End-to-End Verification

Once all 3 servers are running:
```bash
node samples/test_all_features.js
```

## Sample Files in `samples/`

- `RBI_Fair_Practices_2026.txt` — Ingest with visibility `public`
- `Internal_Bank_Credit_Policy_2026.txt` — Ingest with visibility `admin_only`
- `Trap_Sanction_Letter_ApexBank.txt` — Contains flat-rate EMI trap, 3.5% fee, forced insurance, and illegal 2.5% floating-rate foreclosure clause
- `Clean_Sanction_Letter_SBI.txt` — Compliant reducing-balance home loan (`LOW` risk)
