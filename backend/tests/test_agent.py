import os
import datetime as dt
from pathlib import Path
from unittest.mock import AsyncMock
import pytest
from fastapi.testclient import TestClient

os.environ['SAATHI_DB_PATH']=str(Path(__file__).parent/'unit-tests.db')
from app import main

client=TestClient(main.app)
SID='testingSessionA123'
SID2='testingSessionB123'


def test_health_and_empty_state():
    assert client.get('/api/health').status_code == 200
    assert client.get('/api/contacts', params={'session_id':SID}).json()['contacts'] == []
    assert client.get('/api/reminders', params={'session_id':SID}).json()['reminders'] == []


def test_contact_and_delete():
    r=client.post('/api/contacts',json={'session_id':SID,'name':'My son','phone':'+91 98765 43210'})
    assert r.status_code == 200, r.text
    contact=r.json()
    assert contact['phone']=='919876543210'
    assert any(c['id']==contact['id'] for c in client.get('/api/contacts',params={'session_id':SID}).json()['contacts'])
    assert client.delete('/api/contacts/'+contact['id'],params={'session_id':SID}).json()['deleted'] is True


def test_whatsapp_confirmation_and_phone_hallucination(monkeypatch):
    fake=AsyncMock(return_value={'reply':'Prepared','language':'en-IN','intent':'whatsapp','action':{'kind':'whatsapp','name':'Bob','phone':'919876543210','message':'Hello Bob'}})
    monkeypatch.setattr(main,'ollama_chat',fake)
    # Hallucinated phone is not accepted without user number or a named saved contact
    r=client.post('/api/chat',json={'session_id':SID,'text':'Prepare WhatsApp for Bob','language_hint':'en-IN'})
    assert r.status_code==200
    assert r.json()['action'] is None
    # A number actually supplied by user may be approved
    r=client.post('/api/chat',json={'session_id':SID2,'text':'Please send WhatsApp to +91 98765 43210 saying hello','language_hint':'en-IN'})
    assert r.status_code==200,r.text
    action=r.json()['action']
    assert action['kind']=='whatsapp'
    assert '+919876543210' in action['detail']
    bad=client.post('/api/actions/confirm',json={'session_id':SID,'token':action['token']})
    assert bad.status_code==404
    confirm=client.post('/api/actions/confirm',json={'session_id':SID2,'token':action['token']})
    assert confirm.status_code==200
    assert confirm.json()['url'].startswith('https://wa.me/919876543210?text=')
    assert 'sent' not in confirm.json()['status']
    assert client.post('/api/actions/confirm',json={'session_id':SID2,'token':action['token']}).status_code==404


def test_reminder_confirmation_and_ics(monkeypatch):
    future=(dt.datetime.now(main.USER_TIMEZONE)+dt.timedelta(days=2)).isoformat()
    monkeypatch.setattr(main,'ollama_chat',AsyncMock(return_value={
        'reply':'Ready','language':'en-IN','intent':'reminder','action':{'kind':'reminder','title':'Call family','due_at':future}}))
    r=client.post('/api/chat',json={'session_id':SID2,'text':'Remind me to call family in two days at 8pm'})
    assert r.status_code==200,r.text
    assert 'When:' in r.json()['action']['detail']
    token=r.json()['action']['token']
    confirmed=client.post('/api/actions/confirm',json={'session_id':SID2,'token':token})
    assert confirmed.status_code==200
    reminder_id=confirmed.json()['reminder_id']
    r=client.get('/api/reminders/'+reminder_id+'/calendar',params={'session_id':SID2})
    assert r.status_code==200
    assert 'BEGIN:VCALENDAR' in r.text
    assert 'Call family' in r.text
    assert client.delete('/api/reminders/'+reminder_id,params={'session_id':SID2}).json()['deleted']


def test_supported_app_allowlist(monkeypatch):
    monkeypatch.setattr(main,'ollama_chat',AsyncMock(return_value={
        'reply':'Okay','language':'en-IN','intent':'open_app','action':{'kind':'open_app','app':'evil.com'}}))
    r=client.post('/api/chat',json={'session_id':SID,'text':'Open some unsupported app'})
    assert r.status_code==200
    assert r.json()['action'] is None
    assert 'cannot directly control' in r.json()['reply']


def test_media_validation_and_form_pdf():
    r=client.post('/api/media',files={'file':('thing.exe',b'a','application/octet-stream')})
    assert r.status_code==415
    r=client.post('/api/forms/export',json={'fields':[{'id':'name','label':'Name','value':'John Doe','required':True,'field_type':'text'}], 'reviewed':True})
    assert r.status_code==200,r.text
    assert r.content.startswith(b'%PDF')
    assert r.headers['x-fill-mode']=='review-draft'
    assert client.post('/api/forms/export',json={'fields':[],'reviewed':True}).status_code==400
