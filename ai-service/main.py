import os
from typing import List, Dict, Any, Optional
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from langchain_core.prompts import PromptTemplate, ChatPromptTemplate, MessagesPlaceholder
from langchain_core.messages import HumanMessage, AIMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.runnables import RunnableLambda, RunnableParallel, RunnableBranch
from rag_engine import PolicyRAGStore, GEMINI_MODEL

app = FastAPI(title="LoanGuard AI", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
store: Optional[PolicyRAGStore] = None
AUDIT_WORDS = {"emi", "fee", "processing", "apr", "foreclosure", "prepayment", "penalty", "flat", "trap", "audit", "risk", "ketlu", "kitna", "charge", "mange", "fraud", "galat", "gadbad", "violation", "violations"}

def get_store() -> PolicyRAGStore:
    global store
    if store is None: store = PolicyRAGStore()
    return store

class LoanAuditReply(BaseModel):
    riskScore: int = Field(ge=0, le=100)
    riskLevel: str = Field(description="LOW, MEDIUM, or HIGH")
    aiExplanation: str = Field(description="Concise compliance explanation citing RBI rules")

class ChatReply(BaseModel):
    reply: str = Field(description="Answer in exact language/script of user (en-IN, gu-IN, hi-IN, Gujlish, Hinglish)")
    detectedLanguage: str = Field(description="en-IN, gu-IN, or hi-IN")
    confidence: float = Field(ge=0.0, le=1.0)
    routeMode: str = Field(description="EMI & FEE AUDIT MODE or POLICY RAG MODE")

audit_parser, chat_parser = PydanticOutputParser(pydantic_object=LoanAuditReply), PydanticOutputParser(pydantic_object=ChatReply)
llm = RunnableLambda(lambda pv: get_store().ai.models.generate_content(
    model=GEMINI_MODEL, contents=pv.to_string() if hasattr(pv, "to_string") else str(pv)).text or "")

class UrlPayload(BaseModel): url: str; visibility: str = "public"
class AuditPayload(BaseModel):
    bankName: str = ""; loanRefNumber: str = ""; loanType: str = "Home Loan"; rateType: str = "floating"
    principal: float = 0; interestRate: float = 0; tenureMonths: int = 0; statedEmi: float = 0
    calculatedEmi: float = 0; effectiveApr: float = 0; processingFee: float = 0
    foreclosureClause: str = ""; fraudFlags: List[str] = []; role: str = "user"
class ChatPayload(BaseModel):
    message: str; history: List[Dict[str, str]] = []; role: str = "user"
    userId: Optional[str] = None; preferredLang: str = "en-IN"

_cite = lambda chunks: [{"sourceFile": c["sourceFile"], "page": c["page"], "score": c["score"]} for c in chunks]
_mode = lambda q: "EMI & FEE AUDIT MODE" if (set(q.lower().replace("?", " ").replace(",", " ").split()) & AUDIT_WORDS) else "POLICY RAG MODE"

@app.get("/health")
def health(): return {"status": "ok", "model": GEMINI_MODEL}

@app.get("/stats")
def stats(): return get_store().stats()

@app.post("/ingest")
async def ingest(file: UploadFile = File(...), visibility: str = Form("public")):
    count = get_store().ingest_file(await file.read(), file.filename or "policy.txt", visibility)
    return {"ok": True, "sourceFile": file.filename, "chunks": count, "visibility": visibility}

@app.post("/ingest-url")
def ingest_url(p: UrlPayload):
    if not p.url.startswith("https://"): raise HTTPException(400, "Only https:// URLs allowed")
    return {"ok": True, "sourceFile": p.url, "chunks": get_store().ingest_url(p.url, p.visibility), "visibility": p.visibility}

@app.post("/extract-loan")
async def extract_loan(file: UploadFile = File(...)):
    try: return get_store().extract_loan(await file.read(), file.filename or "letter.txt", file.content_type or "")
    except Exception as e: raise HTTPException(500, f"Extraction failed: {e}")

@app.post("/audit-loan")
def audit_loan(p: AuditPayload):
    q = f"{p.loanType} {p.rateType} rate EMI mismatch processing fee foreclosure penalty {' '.join(p.fraudFlags)} {p.foreclosureClause}"
    chunks = get_store().retrieve(q, role=p.role, top_k=3)
    ctx = "\n\n".join(f"[{c['sourceFile']} p.{c['page']}]: {c['text']}" for c in chunks) or "No policy documents ingested."
    prompt = PromptTemplate(
        template=(
            "Senior RBI auditor. Audit this loan using math flags and policy context.\n"
            "Bank: {bankName} | Ref: {loanRefNumber} | {loanType} ({rateType}) | Principal: INR {principal} | {interestRate}% | {tenureMonths}m\n"
            "Stated EMI: INR {statedEmi} | True EMI: INR {calculatedEmi} | APR: {effectiveApr}% | Fee: INR {processingFee}\n"
            "Foreclosure: {foreclosureClause} | Flags: {fraudFlags}\nPOLICY:\n{context}\n"
            "Scoring: 0 flags=LOW(10-25), 1=MEDIUM(45-65), 2+=HIGH(75-98).\n{format_instructions}"),
        input_variables=["bankName","loanRefNumber","loanType","rateType","principal","interestRate","tenureMonths",
                         "statedEmi","calculatedEmi","effectiveApr","processingFee","foreclosureClause","fraudFlags","context"],
        partial_variables={"format_instructions": audit_parser.get_format_instructions()},
    )
    res = (prompt | llm | audit_parser).invoke({**p.model_dump(), "fraudFlags": ", ".join(p.fraudFlags) or "None", "context": ctx})
    return {**res.model_dump(), "citations": _cite(chunks)}

@app.post("/chat")
def chat(p: ChatPayload):
    s = get_store()
    fetched = RunnableParallel(
        db_context=RunnableLambda(lambda x: s.live_audit_context(x["userId"], x["role"])),
        chunks=RunnableLambda(lambda x: s.retrieve(x["message"], role=x["role"], top_k=3)),
    ).invoke({"message": p.message, "role": p.role, "userId": p.userId})
    chunks = fetched["chunks"]
    policy_ctx = "\n\n".join(f"[{c['sourceFile']} p.{c['page']} ({c['visibility']})]: {c['text']}" for c in chunks) or "No matching policy clauses for your role."
    sys_tail = "Reply strictly in user's exact language/script (en-IN, gu-IN, hi-IN, Gujlish, Hinglish). Never leak restricted admin_only policies.\n\nLIVE AUDITS:\n{db_context}\n\nPOLICY:\n{policy_ctx}\n\n{format_instructions}"
    audit_p = ChatPromptTemplate.from_messages([("system", f"LoanGuard AI [EMI & FEE AUDIT MODE]. {sys_tail}"), MessagesPlaceholder("history"), ("human", "{question}")])
    rag_p = ChatPromptTemplate.from_messages([("system", f"LoanGuard AI [POLICY RAG MODE]. If absent, say you lack access to internal policy. {sys_tail}"), MessagesPlaceholder("history"), ("human", "{question}")])
    branch = RunnableBranch((lambda x: _mode(x["question"]) == "EMI & FEE AUDIT MODE", audit_p | llm | chat_parser), rag_p | llm | chat_parser)
    hist = [HumanMessage(content=m.get("content", "")) if m.get("role") == "user" else AIMessage(content=m.get("content", "")) for m in p.history[-6:]]
    out = branch.invoke({"question": p.message, "history": hist, "db_context": fetched["db_context"],
                         "policy_ctx": policy_ctx, "format_instructions": chat_parser.get_format_instructions()}).model_dump()
    return {**out, "routeMode": _mode(p.message), "citations": _cite(chunks)}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host=os.getenv("HOST", "0.0.0.0"), port=int(os.getenv("PORT", "8000")), reload=False)
