import os, tempfile
from pathlib import Path
os.environ.setdefault("USER_AGENT", "LoanGuardAI/1.0")
from typing import List, Dict, Any, Optional
import numpy as np
from dotenv import load_dotenv
from pydantic import BaseModel, Field
from pymongo import MongoClient
from google import genai
from google.genai import types
from langchain_community.document_loaders import PyMuPDFLoader, PyPDFLoader, CSVLoader, TextLoader, WebBaseLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter

load_dotenv(Path(__file__).with_name(".env"))
MONGODB_URI = os.getenv("MONGODB_URI", "")
DB_NAME = os.getenv("DB_NAME", "loanguard")
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
EMBED_MODEL = os.getenv("EMBED_MODEL", "gemini-embedding-001")
VECTOR_INDEX = os.getenv("VECTOR_INDEX_NAME", "rbi_vector_index")
splitter = RecursiveCharacterTextSplitter(chunk_size=700, chunk_overlap=120)

class ExtractedLoan(BaseModel):
    bankName: str = Field(default="Unknown Bank")
    loanRefNumber: str = Field(default="")
    loanType: str = Field(default="Home Loan")
    rateType: str = Field(default="floating", description="'floating' or 'fixed'")
    principal: float = Field(default=0)
    interestRate: float = Field(default=0)
    tenureMonths: int = Field(default=0)
    statedEmi: float = Field(default=0)
    processingFee: float = Field(default=0)
    foreclosureClause: str = Field(default="")

class PolicyRAGStore:
    def __init__(self):
        self.db = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=8000)[DB_NAME]
        self.chunks, self.audits = self.db["rbi_chunks"], self.db["loanaudits"]
        self.ai = genai.Client(api_key=GOOGLE_API_KEY) if GOOGLE_API_KEY else None

    def embed_batch(self, texts: List[str]) -> List[List[float]]:
        if not self.ai or not texts: return []
        vecs: List[List[float]] = []
        for i in range(0, len(texts), 20):
            res = self.ai.models.embed_content(model=EMBED_MODEL, contents=texts[i:i + 20])
            vecs.extend([list(e.values) for e in res.embeddings])
        return vecs

    def _load_file(self, path: str, ext: str):
        if ext == ".pdf":
            try: return PyMuPDFLoader(path).load()
            except Exception: return PyPDFLoader(path).load()
        return CSVLoader(path, encoding="utf-8").load() if ext == ".csv" else TextLoader(path, encoding="utf-8").load()

    def _save_docs(self, docs, source_file: str, visibility: str) -> int:
        chunks = splitter.split_documents(docs)
        texts = [c.page_content.strip() for c in chunks if c.page_content.strip()]
        if not texts: return 0
        vecs, vis = self.embed_batch(texts), ("admin_only" if visibility == "admin_only" else "public")
        self.chunks.delete_many({"sourceFile": source_file})
        self.chunks.insert_many([
            {"sourceFile": source_file, "page": int(chunks[i].metadata.get("page", 0)) + 1, "text": t,
             "visibility": vis, "embedding": vecs[i] if i < len(vecs) else []}
            for i, t in enumerate(texts)
        ])
        return len(texts)

    def ingest_file(self, data: bytes, filename: str, visibility: str = "public") -> int:
        ext = Path(filename).suffix.lower() or ".txt"
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp:
            tmp.write(data); tmp_path = tmp.name
        try: return self._save_docs(self._load_file(tmp_path, ext), filename, visibility)
        finally:
            if os.path.exists(tmp_path): os.unlink(tmp_path)

    def ingest_url(self, url: str, visibility: str = "public") -> int:
        return self._save_docs(WebBaseLoader([url]).load(), url.replace("https://", "").replace("http://", "")[:80], visibility)

    def stats(self) -> Dict[str, Any]:
        return {"totalChunks": self.chunks.count_documents({}), "publicChunks": self.chunks.count_documents({"visibility": "public"}),
                "adminOnlyChunks": self.chunks.count_documents({"visibility": "admin_only"}), "documents": self.chunks.distinct("sourceFile")}

    def retrieve(self, query: str, role: str = "user", top_k: int = 3) -> List[Dict[str, Any]]:
        allowed = ["public", "admin_only"] if role == "admin" else ["public"]
        q_vecs = self.embed_batch([query])
        if not q_vecs: return []
        q_vec = q_vecs[0]
        try:
            res = list(self.chunks.aggregate([
                {"$vectorSearch": {"index": VECTOR_INDEX, "path": "embedding", "queryVector": q_vec,
                                   "numCandidates": 40, "limit": top_k, "filter": {"visibility": {"$in": allowed}}}},
                {"$project": {"_id": 0, "sourceFile": 1, "page": 1, "text": 1, "visibility": 1, "score": {"$meta": "vectorSearchScore"}}},
            ]))
            if res: return res
        except Exception: pass
        q_arr = np.array(q_vec, dtype=np.float32); q_norm = np.linalg.norm(q_arr) or 1.0
        scored = []
        for d in self.chunks.find({"visibility": {"$in": allowed}}, {"_id": 0}):
            emb = d.get("embedding")
            if not emb or len(emb) != len(q_vec): continue
            d_arr = np.array(emb, dtype=np.float32)
            scored.append({"sourceFile": d["sourceFile"], "page": d.get("page", 1), "text": d["text"],
                           "visibility": d.get("visibility", "public"),
                           "score": round(float(np.dot(q_arr, d_arr) / ((np.linalg.norm(d_arr) or 1.0) * q_norm)), 4)})
        return sorted(scored, key=lambda x: x["score"], reverse=True)[:top_k]

    def live_audit_context(self, user_id: Optional[str] = None, role: str = "user") -> str:
        flt = {}
        if role != "admin" and user_id:
            try:
                from bson import ObjectId
                flt = {"user": ObjectId(user_id)}
            except Exception: pass
        rows = list(self.audits.find(flt).sort("createdAt", -1).limit(8))
        return "\n".join(
            f"{r.get('bankName')} ({r.get('loanRefNumber')}): ₹{r.get('principal')}, {r.get('interestRate')}% ({r.get('rateType')}), "
            f"Stated EMI ₹{r.get('statedEmi')} vs True ₹{r.get('calculatedEmi')}, Fee ₹{r.get('processingFee')}, "
            f"Risk {r.get('riskLevel')} ({r.get('riskScore')}/100), Status {r.get('status')}, Flags: {', '.join(r.get('fraudFlags', [])) or 'None'}."
            for r in rows
        ) or "No loan audits submitted yet."

    def extract_loan(self, data: bytes, filename: str, mime_type: str) -> Dict[str, Any]:
        if not self.ai: return ExtractedLoan().model_dump()
        prompt = "Extract exact loan sanction letter details into JSON. rateType strictly 'floating'|'fixed', tenureMonths as integer, processingFee excluding GST."
        ext = Path(filename).suffix.lower()
        contents = [prompt, data.decode("utf-8", errors="ignore")] if (ext in {".txt", ".md", ".csv"} or mime_type.startswith("text/")) else [
            types.Part.from_bytes(data=data, mime_type=mime_type or ("application/pdf" if ext == ".pdf" else "image/png")), prompt]
        res = self.ai.models.generate_content(
            model=GEMINI_MODEL, contents=contents,
            config=types.GenerateContentConfig(response_mime_type="application/json", response_schema=ExtractedLoan, temperature=0.0))
        out = ExtractedLoan.model_validate_json(res.text).model_dump()
        for k, d in (("bankName", "Unknown Bank"), ("loanType", "Home Loan"), ("rateType", "floating"), ("loanRefNumber", ""), ("foreclosureClause", "")):
            if not out.get(k) or str(out[k]).strip().lower() in {"null", "none", "n/a"}: out[k] = d
        return out
