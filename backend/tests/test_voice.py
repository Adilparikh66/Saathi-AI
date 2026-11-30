"""Mocks cloud speech so tests never use credits or need a real API key."""
import base64
import httpx
from fastapi.testclient import TestClient
from app import main

client = TestClient(main.app)


class FakeClient:
    last_request = {}

    def __init__(self, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def post(self, url, **kwargs):
        self.last_request = {'url': url, **kwargs}
        FakeClient.last_request = self.last_request
        if 'speech-to-text' in url:
            return httpx.Response(200, json={
                'transcript':'મારે એક મેસેજ મોકલવો છે',
                'language_code': 'gu-IN',
                'language_probability':0.95
            }, request=httpx.Request('POST', url))
        return httpx.Response(200, json={
            'audios':[base64.b64encode(b'RIFFwavtest').decode()]
        }, request=httpx.Request('POST',url))


def test_no_key_is_explicit(monkeypatch):
    monkeypatch.setattr(main, 'SARVAM_KEY', '')
    assert client.post('/api/voice/transcribe',files={'file':('test.webm',b'demo','audio/webm')}).status_code==503
    assert client.post('/api/voice/speak',json={'text':'Hello','language':'en-IN'}).status_code==503


def test_sarvam_auto_detect(monkeypatch):
    monkeypatch.setattr(main, 'SARVAM_KEY', 'test-key')
    monkeypatch.setattr(main.httpx, 'AsyncClient', FakeClient)
    r=client.post('/api/voice/transcribe',files={'file':('test.webm',b'demo audio','audio/webm')})
    assert r.status_code==200, r.text
    assert r.json()['language']=='gu-IN'
    assert r.json()['text'].startswith('મારે')
    assert FakeClient.last_request['data']=={'model':'saaras:v4','mode':'transcribe','language_code':'unknown'}
    assert FakeClient.last_request['headers']['api-subscription-key']=='test-key'


def test_sarvam_indic_tts(monkeypatch):
    monkeypatch.setattr(main, 'SARVAM_KEY', 'test-key')
    monkeypatch.setattr(main.httpx, 'AsyncClient', FakeClient)
    r=client.post('/api/voice/speak',json={'text':'નમસ્તે','language':'gu-IN','pace':0.94})
    assert r.status_code==200, r.text
    assert r.content==b'RIFFwavtest'
    payload=FakeClient.last_request['json']
    assert payload['model']=='bulbul:v4-flash'
    assert payload['speaker']=='simran_en_customer'
    assert payload['language_code']=='gu-IN'
