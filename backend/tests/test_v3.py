from unittest.mock import AsyncMock
from fastapi.testclient import TestClient
from app import main
client=TestClient(main.app)

def test_long_answer_and_separate_chats(monkeypatch):
    answer='Detailed explanation. '*130
    monkeypatch.setattr(main,'ollama_chat',AsyncMock(return_value={'reply':answer,'language':'en-IN','intent':'chat','action':{'kind':'none'}}))
    device='v3deviceTest123'; a='v3chatAlpha123'; b='v3chatBeta123'
    for c in (a,b): client.delete('/api/history/'+c)
    response=client.post('/api/chat',json={'session_id':device,'chat_id':a,'text':'Explain the entire process'})
    assert response.status_code==200,response.text
    assert response.json()['reply']==answer.strip()
    assert len(client.get('/api/history/'+a).json()['messages'])==2
    assert client.get('/api/history/'+b).json()['messages']==[]
    client.delete('/api/history/'+a)
    assert client.get('/api/history/'+a).json()['messages']==[]


def test_invalid_chat_id():
    assert client.post('/api/chat',json={'session_id':'v3deviceTest123','chat_id':'bad!','text':'hello'}).status_code==422


def test_local_tts_fallback(monkeypatch):
    import httpx
    monkeypatch.setattr(main,'LOCAL_SPEECH_URL','http://localhost:11436')
    monkeypatch.setattr(main,'SARVAM_KEY','')
    class Fake:
        def __init__(self,**kw): pass
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,url,**kwargs):
            return httpx.Response(200,content=b'RIFFtest',request=httpx.Request('POST',url))
    monkeypatch.setattr(main.httpx,'AsyncClient',Fake)
    r=client.post('/api/voice/speak',json={'text':'hello','language':'en-IN'})
    assert r.status_code==200 and r.content==b'RIFFtest'
