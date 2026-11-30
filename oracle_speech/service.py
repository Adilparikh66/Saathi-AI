"""Optional CPU speech service. Bind to loopback only, accessed over SSH tunnel."""
import io
import os
import subprocess
import threading
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from faster_whisper import WhisperModel

app=FastAPI(title='Saathi private speech')
lock=threading.Lock()
model=None
LANG={'gu':'gu-IN','hi':'hi-IN','en':'en-IN'}

@app.get('/health')
def health(): return {'ok':True,'provider':'local','loaded':model is not None}

@app.post('/transcribe')
def transcribe(file:UploadFile=File(...)):
    global model
    raw=file.file.read(8*1024*1024+1)
    if not raw or len(raw)>8*1024*1024: raise HTTPException(413,'Audio too large')
    try:
        with lock:
            if model is None:
                model=WhisperModel(os.getenv('WHISPER_MODEL','base'),device='cpu',compute_type='int8',cpu_threads=max(1,int(os.getenv('WHISPER_THREADS','2'))),num_workers=1)
            segments,info=model.transcribe(io.BytesIO(raw),beam_size=1,vad_filter=True)
            text=' '.join(seg.text.strip() for seg in segments).strip()
        return {'text':text,'language':LANG.get(info.language),'detected_language':info.language,'language_probability':info.language_probability,'provider':'local'}
    except Exception as exc: raise HTTPException(502,'Local transcription failed. Check model download and audio format.') from exc

class Voice(BaseModel):
    text:str=Field(min_length=1,max_length=2500)
    language:str='en-IN'
    pace:float=Field(default=.94,ge=.5,le=1.5)

@app.post('/speak')
def speak(body:Voice):
    lang={'gu-IN':'gu','hi-IN':'hi','en-IN':'en'}.get(body.language,'en')
    try:
        result=subprocess.run(['espeak-ng','-v',lang,'-s',str(int(165*body.pace)),'--stdout','--stdin'],input=body.text.encode(),capture_output=True,check=True,timeout=30)
        return Response(result.stdout,media_type='audio/wav')
    except (OSError,subprocess.SubprocessError) as exc: raise HTTPException(503,'Local speech synthesis failed. Install eSpeak NG and verify language voices.') from exc
