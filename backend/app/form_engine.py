"""Saathi AI local MVP API. Keep this service on localhost until authenticated."""
from __future__ import annotations

import base64
import html
import io
import json
import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pymupdf as fitz
import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pypdf import PdfReader, PdfWriter
from PIL import Image

MODEL = os.getenv("OLLAMA_MODEL", "gemma3:4b")
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11435").rstrip("/")
MAX_UPLOAD_BYTES = 8 * 1024 * 1024

app = FastAPI(title="Saathi AI", version="0.1.0", docs_url="/docs")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_credentials=False, allow_methods=["GET", "POST", "DELETE"], allow_headers=["Content-Type"])

@dataclass
class UploadSession:
    filename: str
    content_type: str
    content: bytes

# Demo-only memory store. Do not host publicly without auth, limits and isolation.
uploads: dict[str, UploadSession] = {}

class FieldValue(BaseModel):
    id: str
    label: str
    value: str = ""
    required: bool = True
    field_type: str = "text"

class ExportRequest(BaseModel):
    fields: list[FieldValue]
    source_id: str | None = None
    reviewed: bool = False

class FieldResponse(BaseModel):
    fields: list[FieldValue]
    source_id: str | None = None
    source_kind: str = "demo"
    warning: str = ""

DEMO_FIELDS = [
    FieldValue(id="full_name", label="Full name"),
    FieldValue(id="dob", label="Date of birth", field_type="date"),
    FieldValue(id="mobile", label="Mobile number"),
    FieldValue(id="college", label="College / Institution name"),
    FieldValue(id="course", label="Course / Program"),
    FieldValue(id="year", label="Year of study"),
    FieldValue(id="annual_income", label="Annual family income", required=False),
]

@app.get("/api/health")
async def health():
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            res = await client.get(f"{OLLAMA_URL}/api/tags")
            res.raise_for_status()
            models = [m.get("name", "") for m in res.json().get("models", [])]
        return {"ok": True, "ollama": "connected", "model": MODEL, "model_found": any(m == MODEL or m.startswith(MODEL + "-") for m in models)}
    except Exception:
        return {"ok": True, "ollama": "unavailable", "model": MODEL, "model_found": False}

@app.get("/api/demo", response_model=FieldResponse)
async def demo():
    return FieldResponse(fields=DEMO_FIELDS, source_kind="demo", warning="Demo template: no actual scholarship form uploaded.")

@app.post("/api/upload", response_model=FieldResponse)
async def upload_form(file: UploadFile = File(...), language: str = Form("gu-IN")):
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data or len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Choose a nonempty image or PDF smaller than 8 MB.")
    filename = Path(file.filename or "upload").name
    suffix = Path(filename).suffix.lower()
    if suffix not in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(415, "Supported formats: PDF, PNG, JPG and WEBP.")
    source = UploadSession(filename=filename, content_type=suffix, content=data)
    sid = uuid.uuid4().hex
    try:
        image_b64, pdf_fields = render_first_page(source)
        fields = await extract_fields_with_ollama(image_b64, language)
    except httpx.HTTPError:
        raise HTTPException(502, "Could not contact Gemma. Check that the SSH tunnel and Ollama are running.")
    except Exception as exc:
        raise HTTPException(422, f"Could not read or analyze that form: {str(exc)[:180]}")
    if not fields and pdf_fields:
        fields = [FieldValue(id=f"field_{i}", label=n) for i, n in enumerate(pdf_fields[:25])]
    if not fields:
        raise HTTPException(422, "No form fields could be identified. Try a clearer first-page image or use the demo template.")
    # Keep a small number of forms in memory for the local prototype.
    if len(uploads) >= 20:
        uploads.pop(next(iter(uploads)))
    uploads[sid] = source
    warning = "AI extracted proposed fields from page 1. Verify each field, and add any missing ones before export."
    if suffix == ".pdf" and pdf_fields:
        warning += " The PDF contains fillable fields; matching fields may be filled in place."
    return FieldResponse(fields=fields, source_id=sid, source_kind="uploaded", warning=warning)

def render_first_page(source: UploadSession) -> tuple[str, list[str]]:
    pdf_fields = []
    if source.content_type == ".pdf":
        reader = PdfReader(io.BytesIO(source.content))
        pdf_fields = list((reader.get_fields() or {}).keys())
        doc = fitz.open(stream=source.content, filetype="pdf")
        if len(doc) == 0:
            raise ValueError("Empty PDF")
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(1.6, 1.6), alpha=False)
        raw = pix.tobytes("png")
        doc.close()
    else:
        # PyMuPDF does not reliably decode WEBP streams on all platforms.
        if source.content_type == ".webp":
            converted = io.BytesIO()
            Image.open(io.BytesIO(source.content)).convert("RGB").save(converted, format="PNG")
            image_data, image_type = converted.getvalue(), "png"
        else:
            image_data, image_type = source.content, source.content_type.lstrip(".").replace("jpg", "jpeg")
        doc = fitz.open(stream=image_data, filetype=image_type)
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
        raw = pix.tobytes("png")
        doc.close()
    return base64.b64encode(raw).decode("ascii"), pdf_fields

async def extract_fields_with_ollama(image_b64: str, language: str) -> list[FieldValue]:
    prompt = (
        "You are inspecting an application form image. Identify the explicit blank fields that a human needs to fill. "
        "Return only a JSON object with a 'fields' array. Each field object has 'label' (short English label), "
        "'required' (boolean), and 'field_type' (one of text, date, number, email, phone). "
        "Do NOT invent answers or labels not present. Do NOT include checkbox choices as separate fields. "
        "If uncertain, include only clear fields. Max 20 fields. Language hint: " + language
    )
    body = {"model": MODEL, "stream": False, "format": "json", "keep_alive": "10m", "options": {"temperature": 0.1, "num_ctx": 4096, "num_predict": 650}, "messages": [{"role": "user", "content": prompt, "images": [image_b64]}]}
    async with httpx.AsyncClient(timeout=150) as client:
        response = await client.post(f"{OLLAMA_URL}/api/chat", json=body)
        response.raise_for_status()
    content = response.json().get("message", {}).get("content", "{}")
    try:
        parsed = json.loads(content)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", content)
        parsed = json.loads(match.group()) if match else {}
    raw_fields = parsed.get("fields", []) if isinstance(parsed, dict) else []
    if not isinstance(raw_fields, list):
        raw_fields = []
    result: list[FieldValue] = []
    seen: set[str] = set()
    for item in raw_fields[:20]:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label", "")).strip()[:90]
        if not label or label.casefold() in seen:
            continue
        seen.add(label.casefold())
        kind = str(item.get("field_type", "text")).lower()
        result.append(FieldValue(id=f"field_{len(result)+1}", label=label, required=bool(item.get("required", True)), field_type=kind if kind in {"text", "date", "number", "email", "phone"} else "text"))
    return result

@app.delete("/api/upload/{source_id}")
async def forget_upload(source_id: str):
    uploads.pop(source_id, None)
    return {"deleted": True}

@app.post("/api/export")
async def export_pdf(body: ExportRequest):
    if not body.reviewed:
        raise HTTPException(400, "Review and confirm your details before exporting.")
    if not body.fields or len(body.fields) > 40:
        raise HTTPException(400, "There must be between 1 and 40 fields.")
    missing = [f.label for f in body.fields if f.required and not f.value.strip()]
    if missing:
        raise HTTPException(422, "Missing required fields: " + ", ".join(missing[:5]))
    source = uploads.get(body.source_id) if body.source_id else None
    filebytes, mode = make_pdf(body.fields, source)
    return Response(content=filebytes, media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="saathi-filled-draft.pdf"', "X-Fill-Mode": mode})

def make_pdf(fields: list[FieldValue], source: UploadSession | None) -> tuple[bytes, str]:
    # A PDF AcroForm can be filled in-place if the field names match labels.
    if source and source.content_type == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(source.content))
            original_names = list((reader.get_fields() or {}).keys())
            if original_names:
                normalized = {re.sub(r"[^a-z0-9]", "", n.casefold()): n for n in original_names}
                values = {}
                for f in fields:
                    key = re.sub(r"[^a-z0-9]", "", f.label.casefold())
                    matched = normalized.get(key)
                    if matched and f.value.strip():
                        values[matched] = f.value
                if values:
                    writer = PdfWriter()
                    writer.append(reader)
                    writer.update_page_form_field_values(None, values, auto_regenerate=False)
                    out = io.BytesIO()
                    writer.write(out)
                    return out.getvalue(), "acroform-filled"
        except Exception:
            pass  # Make a clearly labeled separate draft instead of damaging original.

    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    rows = "".join(
        f"<tr><td>{html.escape(f.label)}</td><td>{html.escape(f.value or '—')}</td></tr>"
        for f in fields
    )
    markup = f"""<div class='wrap'><h1>Saathi AI — Completed Information Draft</h1>
    <p class='warn'>For review only. Not an official government submission or certified filled original.</p>
    <table>{rows}</table><p class='foot'>Check all details against the source form before submitting. Prepared using Saathi AI.</p></div>"""
    css = """* {font-family: sans-serif;} .wrap {font-size:12px; color:#192b39;} h1 {font-size:20px;color:#194e49;} .warn {color:#8a5413;font-size:11px;} table {border-collapse:collapse;width:100%;margin-top:14px;} td {border-bottom:1px solid #d6e0e4;padding:7px;} td:first-child {font-weight:bold;width:42%;} .foot {font-size:9px;color:#65737a;margin-top:25px;}"""
    remainder, scale = page.insert_htmlbox(fitz.Rect(32, 35, 564, 805), markup, css=css, scale_low=0.65)
    if remainder:
        # Avoid silently truncating a draft if HTML doesn't fit.
        page.insert_text((32, 818), "Note: Long form values may be truncated. Review carefully.", fontsize=8)
    if source:
        if source.content_type == ".pdf":
            original = fitz.open(stream=source.content, filetype="pdf")
            doc.insert_pdf(original)
            original.close()
        else:
            appendix = doc.new_page(width=595, height=842)
            appendix.insert_text((32, 35), "Reference: Uploaded original form", fontsize=13)
            if source.content_type == ".webp":
                converted = io.BytesIO()
                Image.open(io.BytesIO(source.content)).convert("RGB").save(converted, format="PNG")
                appendix.insert_image(fitz.Rect(32, 60, 563, 806), stream=converted.getvalue(), keep_proportion=True)
            else:
                appendix.insert_image(fitz.Rect(32, 60, 563, 806), stream=source.content, keep_proportion=True)
    raw = doc.tobytes(garbage=4, deflate=True)
    doc.close()
    return raw, "review-draft-with-original-appendix" if source else "review-draft"
