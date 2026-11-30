import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, ArrowRight, AudioLines, Bell, BookOpen, Camera, CheckCheck, Clock3, Cloud, ContactRound, Download, ExternalLink, FileImage, FilePlus2, FileText, Globe2, Heart, Info, Languages, LoaderCircle, LockKeyhole, Menu, MessageCircle, Mic, Plus, Settings2, ShieldCheck, Sparkles, Square, Trash2, Upload, UserRound, Volume2, VolumeX, WandSparkles, X } from 'lucide-react'

const API = '/api'
type Locale = 'en-IN' | 'gu-IN' | 'hi-IN'
type Nav = 'home' | 'reminders' | 'contacts' | 'documents' | 'settings'
type ChatMessage = { id: string; role: 'assistant' | 'user'; content: string; language: string; created_at?: string }
type Action = { kind: string; title: string; detail: string; token?: string; payload: Record<string,string> }
type ServerHealth = { ollama: string; model: string; speech: string }
type Contact = { id: string; name: string; phone: string }
type Reminder = { id: string; title: string; due_at: string }
type Field = { id: string; label: string; value: string; required: boolean; field_type: string }
type FormExtract = { fields: Field[]; source_id: string; warning: string }
const langDisplay: Record<Locale,string> = { 'en-IN':'English', 'gu-IN':'ગુજરાતી', 'hi-IN':'हिन्दी' }
const ideas = [
  { icon: MessageCircle, title: 'Send a message', text: 'Draft a WhatsApp message for my son in professional English.', color: 'mint' },
  { icon: FileImage, title: 'Understand a document', text: 'Help me understand a document or bill.', color: 'blue' },
  { icon: Bell, title: 'Remember something', text: 'Remind me tomorrow at 8 AM to call my doctor.', color: 'peach' },
  { icon: Globe2, title: 'Navigate an app', text: 'Open Google Maps and guide me how to use it.', color: 'lavender' },
]
const makeId = () => typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}_${Math.random()}`
const safeLocale = (value?: string | null): Locale => value?.startsWith('gu') ? 'gu-IN' : value?.startsWith('hi') ? 'hi-IN' : 'en-IN'
function loadSession() {
  let id = localStorage.getItem('saathi_session')
  if (!id) { id = makeId().replace(/[^A-Za-z0-9_-]/g,''); localStorage.setItem('saathi_session', id) }
  return id
}
function readLocalChat(id:string):ChatMessage[]{try{return JSON.parse(localStorage.getItem('saathi_chat_'+id)||'[]')}catch{return []}}
async function errorOf(response: Response) {
  const data = await response.json().catch(() => ({}))
  return data.detail || `Something went wrong (HTTP ${response.status})`
}
const dateTime = (iso: string) => new Intl.DateTimeFormat('en-IN', {dateStyle:'medium',timeStyle:'short'}).format(new Date(iso))

export default function App() {
  const [session] = useState(loadSession)
  const [chats,setChats] = useState<{id:string;title:string}[]>(()=>{
    try { const value=JSON.parse(localStorage.getItem('saathi_chats_v3')||'null'); if(Array.isArray(value)&&value.length)return value } catch {}
    return [{id:loadSession(),title:'Previous conversation'}]
  })
  const [chatId,setChatId] = useState(()=>localStorage.getItem('saathi_active_chat_v3')||loadSession())
  const [permissionStatus,setPermissionStatus]=useState('')
  const [permissionBusy,setPermissionBusy]=useState(false)
  const [nav, setNav] = useState<Nav>('home')
  const [mobileNav, setMobileNav] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>(()=>readLocalChat(localStorage.getItem('saathi_active_chat_v3')||loadSession()))
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [health, setHealth] = useState<ServerHealth | null>(null)
  const [language, setLanguage] = useState<Locale>(() => safeLocale(localStorage.getItem('saathi_language') || navigator.language))
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem('saathi_voice') !== 'off')
  const [speaking, setSpeaking] = useState(false)
  const [listening, setListening] = useState(false)
  const [toast, setToast] = useState('')
  const [action, setAction] = useState<Action | null>(null)
  const [lastLink, setLastLink] = useState('')
  const [upload, setUpload] = useState<{source_id:string;filename:string;kind:string}|null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [fields, setFields] = useState<Field[]>([])
  const [formReviewed,setFormReviewed] = useState(false)
  const [formBusy,setFormBusy] = useState(false)
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [newContact, setNewContact] = useState({name:'',phone:''})
  const [contactBusy, setContactBusy] = useState(false)
  const [showOnboard, setShowOnboard] = useState(false)
  const chatEnd = useRef<HTMLDivElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const videoEl = useRef<HTMLVideoElement>(null)
  const videoStream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder|null>(null)
  const recognition = useRef<{stop:()=>void}|null>(null)
  const micTimeout = useRef<number|null>(null)
  const micActive = useRef(false)
  const browserTranscript = useRef('')
  const browserCompleted = useRef('')
  const [liveTranscript,setLiveTranscript] = useState('')
  const [voiceStatus,setVoiceStatus] = useState('')
  const ttsAbort = useRef<AbortController|null>(null)
  const audioUrl = useRef<string|null>(null)
  const audio = useRef<HTMLAudioElement|null>(null)
  const lastAudioToken = useRef(0)
  const fired = useRef(new Set<string>())

  const notify = (message:string) => {setToast(message); if(voiceOn && !ttsAbort.current && !speaking && !listening && !busy)speak(message,language); window.setTimeout(()=>setToast(''),6500)}

  const refreshHealth=useCallback(async()=>{
    try { const r=await fetch(`${API}/health`); if(r.ok)setHealth(await r.json()) }
    catch{setHealth({ollama:'unavailable',model:'gemma3:4b',speech:'browser_fallback'})}
  },[])
  const refreshLists=useCallback(async()=>{
    const [cr, rr] = await Promise.all([
      fetch(`${API}/contacts?session_id=${encodeURIComponent(session)}`).catch(()=>null),
      fetch(`${API}/reminders?session_id=${encodeURIComponent(session)}`).catch(()=>null),
    ])
    if(cr?.ok)setContacts((await cr.json()).contacts)
    if(rr?.ok)setReminders((await rr.json()).reminders)
  },[session])
  useEffect(()=>{
    refreshHealth(); refreshLists()
    if(!localStorage.getItem('saathi_permissions_v3'))setShowOnboard(true)
  },[session,refreshHealth,refreshLists])
  useEffect(()=>{localStorage.setItem('saathi_chats_v3',JSON.stringify(chats))},[chats])
  useEffect(()=>{localStorage.setItem('saathi_active_chat_v3',chatId);let active=true;
    fetch(`${API}/history/${chatId}`).then(r=>r.ok?r.json():null).then(d=>{
      if(active && d?.messages?.length && !readLocalChat(chatId).length)setMessages(old=>old.length?old:d.messages.map((m:ChatMessage)=>({...m,id:makeId()})))
    }).catch(()=>{});return()=>{active=false}
  },[chatId])
  useEffect(()=>{try{localStorage.setItem('saathi_chat_'+chatId,JSON.stringify(messages))}catch{setToast('Device storage is full. Server history is still available.')}},[chatId,messages])
  useEffect(()=>{ chatEnd.current?.scrollIntoView({behavior:'smooth',block:'end'})},[messages,busy])
  useEffect(()=>{localStorage.setItem('saathi_language',language)},[language])
  useEffect(()=>{localStorage.setItem('saathi_voice',voiceOn?'on':'off');if(!voiceOn){stopSpeech()}},[voiceOn])
  useEffect(()=>{
    if(!cameraOpen)return
    if(!navigator.mediaDevices?.getUserMedia){setCameraError("Camera access requires HTTPS or localhost. You can upload a photo instead.");return}
    let active=true
    setCameraError('')
    navigator.mediaDevices?.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false}).then(stream=>{
      if(!active){stream.getTracks().forEach(t=>t.stop());return}
      videoStream.current=stream
      if(videoEl.current){ videoEl.current.srcObject=stream; videoEl.current.play().catch(()=>{}) }
    }).catch(()=>setCameraError('Camera permission was denied or no camera is available. You can upload a photo instead.'))
    return ()=>{active=false;videoStream.current?.getTracks().forEach(t=>t.stop());videoStream.current=null}
  },[cameraOpen])
  useEffect(()=>{
    const interval=window.setInterval(()=>{
      for(const r of reminders){
        const due = new Date(r.due_at).getTime(), diff=Date.now()-due
        if(diff>=0 && diff<90_000 && !fired.current.has(r.id)){
          fired.current.add(r.id)
          if('Notification' in window && Notification.permission==='granted'){try{new Notification('Saathi reminder',{body:r.title})}catch{}}
          notify('Reminder: '+r.title)
        }
      }
    },15000)
    return ()=>window.clearInterval(interval)
  },[reminders])

  function stopSpeech(){
    lastAudioToken.current += 1
    ttsAbort.current?.abort()
    ttsAbort.current=null
    if('speechSynthesis' in window)window.speechSynthesis.cancel()
    if(audio.current){audio.current.pause(); audio.current.src=''; audio.current=null}
    if(audioUrl.current){URL.revokeObjectURL(audioUrl.current);audioUrl.current=null}
    setSpeaking(false)
  }
  async function speak(text:string, lang:Locale, ignoreMute=false){
    if(!voiceOn && !ignoreMute)return
    stopSpeech()
    const token=lastAudioToken.current
    setSpeaking(true)
    // Split at natural punctuation, never discard the end of an answer.
    const chunks:string[]=[]; let rest=text.trim();
    while(rest.length>0){let cut=Math.min(rest.length,700);if(rest.length>700){const part=rest.slice(0,cut);const stop=Math.max(part.lastIndexOf('. '),part.lastIndexOf('।'),part.lastIndexOf('\n'),part.lastIndexOf(' '));if(stop>100)cut=stop+1}chunks.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim()}
    const controller=new AbortController();ttsAbort.current=controller
    const browserSpeak=async(chunk:string)=>{
      if(!('speechSynthesis' in window))throw new Error('Speech playback is unavailable in this browser.')
      const voices=window.speechSynthesis.getVoices();const matching=voices.find(v=>v.lang.toLowerCase()===lang.toLowerCase())||voices.find(v=>v.lang.toLowerCase().startsWith(lang.slice(0,2)))
      if(!matching&&lang!=='en-IN')throw new Error('No matching browser voice. Check your server speech configuration.')
      await new Promise<void>((resolve,reject)=>{const u=new SpeechSynthesisUtterance(chunk);u.lang=lang;u.rate=0.94;if(matching)u.voice=matching;u.onend=()=>{controller.signal.removeEventListener('abort',cancel);resolve()};u.onerror=()=>{controller.signal.removeEventListener('abort',cancel);reject(new Error('Browser voice playback failed.'))};const cancel=()=>resolve();controller.signal.addEventListener('abort',cancel,{once:true});window.speechSynthesis.speak(u)})
    }
    try{
      for(const chunk of chunks){
        if(controller.signal.aborted||token!==lastAudioToken.current)return
        if((health?.speech==='sarvam'||health?.speech==='local')){
          let r:Response|null=null
          try{r=await fetch(`${API}/voice/speak`,{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({text:chunk,language:lang,pace:0.94})});if(!r.ok)throw new Error(await errorOf(r))}catch(e){if(controller.signal.aborted)return;setToast(`Speech provider unavailable: ${(e as Error).message}. Trying browser voice.`);await browserSpeak(chunk);continue}
          if(!r)throw new Error('No speech response received.');const url=URL.createObjectURL(await r.blob());if(controller.signal.aborted){URL.revokeObjectURL(url);return}
          const player=new Audio(url);audio.current=player;audioUrl.current=url
          try{await new Promise<void>((resolve,reject)=>{const cancel=()=>resolve();controller.signal.addEventListener('abort',cancel,{once:true});player.onended=()=>{controller.signal.removeEventListener('abort',cancel);resolve()};player.onerror=()=>{controller.signal.removeEventListener('abort',cancel);reject(new Error('Audio playback failed.'))};player.play().catch(reject)})}finally{URL.revokeObjectURL(url);if(audioUrl.current===url)audioUrl.current=null;if(audio.current===player)audio.current=null}
        }else await browserSpeak(chunk)
      }
    }catch(e){if(!controller.signal.aborted)setToast(`${(e as Error).message} Use Read aloud to retry; the full answer remains visible.`)}finally{if(token===lastAudioToken.current){setSpeaking(false);ttsAbort.current=null}}
  }
  async function sendMessage(text:string,source?:string|null, hint?:Locale, fromVoice=false){
    const cleaned=text.trim()
    if(!cleaned || (busy&&!fromVoice))return
    setNav('home');setInput('');setLastLink('');setAction(null);setBusy(true);stopSpeech();setChats(prev=>prev.map(c=>c.id===chatId && c.title==='New chat'?{...c,title:cleaned.slice(0,42)}:c))
    setMessages(prev=>[...prev,{id:makeId(),role:'user',content:cleaned,language:hint||language}])
    try{
      const r=await fetch(`${API}/chat`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_id:session,chat_id:chatId,text:cleaned,language_hint:hint||language,source_id:source||upload?.source_id||null})})
      if(!r.ok)throw new Error(await errorOf(r))
      const d=await r.json()
      const lang=safeLocale(d.language)
      setLanguage(lang)
      setMessages(prev=>[...prev,{id:makeId(),role:'assistant',content:d.reply,language:lang}])
      setAction(d.action||null)
      speak(d.reply,lang)
    }catch(e){
      const message=(e as Error).message
      setMessages(prev=>[...prev,{id:makeId(),role:'assistant',content:message,language}]);notify(message)
    }finally{setBusy(false)}
  }
  const sendRef=useRef(sendMessage)
  sendRef.current=sendMessage

  function finishMicrophone(){
    if(!micActive.current)return
    micActive.current=false
    if(micTimeout.current!==null){window.clearTimeout(micTimeout.current);micTimeout.current=null}
    if(recorder.current?.state==='recording')recorder.current.stop()
    else recognition.current?.stop()
    setListening(false)
    setBusy(true)
    setVoiceStatus('Processing your complete sentence…')
  }
  async function startMicrophone(){
    if(listening){finishMicrophone();return}
    if(busy||micActive.current)return
    if(!window.isSecureContext){notify('Microphone access requires HTTPS or localhost.');return}
    stopSpeech()  // User speech interrupts Saathi's reply
    browserTranscript.current=''
    browserCompleted.current=''
    setLiveTranscript('')
    setVoiceStatus('Listening. Speak naturally, then tap Finish speaking.')
    if((health?.speech==='sarvam'||health?.speech==='local')){
      try{
        const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
        const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(x=>MediaRecorder.isTypeSupported(x))
        let record:MediaRecorder;try{record=new MediaRecorder(stream,mime?{mimeType:mime}:undefined)}catch(e){stream.getTracks().forEach(t=>t.stop());throw e}
        recorder.current=record
        const chunks:BlobPart[]=[]
        record.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
        record.onstop=async()=>{
          stream.getTracks().forEach(x=>x.stop())
          recorder.current=null;micActive.current=false;setListening(false)
          if(micTimeout.current!==null){window.clearTimeout(micTimeout.current);micTimeout.current=null}
          const blob=new Blob(chunks,{type:record.mimeType||'audio/webm'})
          if(blob.size===0){setBusy(false);setVoiceStatus('');notify('No voice was recorded. Try again.');return}
          const form=new FormData()
          form.append('file',blob,blob.type.includes('mp4')?'voice.mp4':'voice.webm')
          try{
            setBusy(true)
            setVoiceStatus('Recognizing Gujarati, Hindi or English…')
            const res=await fetch(`${API}/voice/transcribe`,{method:'POST',body:form})
            if(!res.ok)throw new Error(await errorOf(res))
            const result=await res.json()
            const text=String(result.text||'').trim()
            const detected=result.language ? safeLocale(result.language) : language
            setLanguage(detected)
            setLiveTranscript(text)
            setBusy(false)
            if(text){setVoiceStatus('');sendRef.current(text,null,detected,true)}
            else{setVoiceStatus('');notify('I could not understand that recording. Please repeat or type.')}
          }catch(e){setBusy(false);setVoiceStatus('');notify((e as Error).message)}
        }
        micActive.current=true
        try{record.start(300)}catch(e){stream.getTracks().forEach(t=>t.stop());recorder.current=null;throw e}
        setListening(true)
        // The Sarvam REST endpoint accepts clips under 30 seconds.
        micTimeout.current=window.setTimeout(()=>finishMicrophone(),28_000)
      }catch{micActive.current=false;setVoiceStatus('');notify('Allow microphone access in the browser, or type your request.')}
      return
    }
    const w=window as unknown as {SpeechRecognition?:new()=>any;webkitSpeechRecognition?:new()=>any}
    const Constructor=w.SpeechRecognition||w.webkitSpeechRecognition
    if(!Constructor){setVoiceStatus('');notify('Browser speech input is unavailable. Use text input or configure Sarvam voice.');return}
    const rec=new Constructor()
    recognition.current=rec
    rec.lang=language
    rec.interimResults=true
    rec.continuous=true
    rec.onresult=(event:any)=>{
      const complete:string[]=[]; const temporary:string[]=[]
      for(let i=0;i<event.results.length;i++){
        const value=String(event.results[i][0]?.transcript||'').trim()
        if(event.results[i].isFinal)complete.push(value)
        else temporary.push(value)
      }
      browserTranscript.current=complete.join(' ')
      setLiveTranscript([browserCompleted.current,browserTranscript.current,...temporary].filter(Boolean).join(' '))
    }
    rec.onerror=(event:any)=>{
      if(event.error==='not-allowed' || event.error==='service-not-allowed'){
        micActive.current=false
        setListening(false)
        setVoiceStatus('')
        notify('Microphone permission denied. Allow microphone access or type instead.')
      }
    }
    rec.onend=()=>{
      if(micActive.current){
        browserCompleted.current=[browserCompleted.current,browserTranscript.current].filter(Boolean).join(' ')
        browserTranscript.current=''
        // Some browser recognizers stop on pauses even in continuous mode.
        // Try resuming rather than sending a truncated sentence.
        window.setTimeout(()=>{if(micActive.current){try{rec.start()}catch{finishMicrophone()}}},220)
      }else{
        setVoiceStatus('')
        setListening(false)
        const full=[browserCompleted.current,browserTranscript.current].filter(Boolean).join(' ').trim()
        if(full)sendRef.current(full,null,language,true);else setBusy(false)
      }
    }
    micActive.current=true
    try{
      rec.start()
      setListening(true)
      micTimeout.current=window.setTimeout(()=>finishMicrophone(),55_000)
    }catch{micActive.current=false;setVoiceStatus('');notify('Could not start browser speech recognition. Please try again.')}
  }

  async function uploadMedia(file?:File|Blob|null,filename?:string,autoExplain=false){
    if(!file)return
    const chosen=filename||((file as File).name)||'camera.jpg'
    if(file.size>8*1024*1024){notify('Please use an image or PDF under 8 MB.');return}
    setUploadBusy(true)
    try{
      const form=new FormData();form.append('file',file,chosen)
      const res=await fetch(`${API}/media`,{method:'POST',body:form})
      if(!res.ok)throw new Error(await errorOf(res))
      const d=await res.json()
      setUpload(d);setFields([]);setFormReviewed(false);setNav('home')
      notify(`${d.filename} added. Ask a question or analyze it as a form.`)
      if(autoExplain)await sendRef.current('Please look at this image and explain what it shows in simple language.',d.source_id)
    }catch(e){notify((e as Error).message)}finally{setUploadBusy(false)}
  }

  function capturePhoto(){
    const v=videoEl.current
    if(!v || !v.videoWidth){notify('Camera is not ready yet.');return}
    const canvas=document.createElement('canvas')
    const ratio=Math.min(1,1500/v.videoWidth)
    canvas.width=v.videoWidth*ratio;canvas.height=v.videoHeight*ratio
    canvas.getContext('2d')?.drawImage(v,0,0,canvas.width,canvas.height)
    canvas.toBlob(blob=>{if(blob)uploadMedia(blob,'saathi-camera.jpg',true)},'image/jpeg',0.85)
    setCameraOpen(false)
  }

  async function confirmAction(){
    if(!action?.token||busy)return
    setBusy(true); const original=action
    // Open a blank page synchronously after a real click to prevent popup blockers.
    const opened=(original.kind==='whatsapp'||original.kind==='open_app') ? window.open('about:blank','_blank') : null
    try{
      const r=await fetch(`${API}/actions/confirm`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_id:session,token:original.token})})
      if(!r.ok)throw new Error(await errorOf(r))
      const d=await r.json()
      setAction(null)
      if(d.url){setLastLink(d.url);if(opened)opened.location.href=d.url;else notify('Popup blocked. Use the Open link shown below.')}
      if(d.reminder_id)refreshLists()
      const message=original.kind==='whatsapp'
        ? language==='gu-IN'?'WhatsApp માં મેસેજ તૈયાર છે. મોકલતાં પહેલાં નંબર તપાસો અને Send દબાવો.':language==='hi-IN'?'WhatsApp में मैसेज तैयार है। नंबर जाँचकर Send दबाएँ।':'WhatsApp is ready. Check the recipient and press Send yourself.'
        : original.kind==='reminder'
        ? language==='gu-IN'?'તમારું રિમાઇન્ડર સાચવ્યું છે. ફોન પર સૂચના મેળવવા કેલેન્ડર ફાઇલ ઉમેરો.':language==='hi-IN'?'रिमाइंडर सेव हो गया। फोन पर अलर्ट पाने के लिए कैलेंडर फ़ाइल जोड़ें।':'Reminder saved. Add the calendar file for reliable phone notifications.'
        : language==='gu-IN'?'અધિકૃત વેબસાઇટ ખોલી છે. જરૂર પડે તો તમારે જાતે સાઇન ઇન કરવું.':language==='hi-IN'?'आधिकारिक वेबसाइट खोली है। जरूरत हो तो स्वयं साइन इन करें।':'Opening the official site. Sign in yourself if needed.'
      setMessages(prev=>[...prev,{id:makeId(),role:'assistant',content:message,language}])
      speak(message,language)
    }catch(e){opened?.close();notify((e as Error).message)}finally{setBusy(false)}
  }

  async function extractForm(){
    if(!upload)return
    setFormBusy(true)
    try{
      const r=await fetch(`${API}/forms/extract`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source_id:upload.source_id,language})})
      if(!r.ok)throw new Error(await errorOf(r))
      const d=await r.json() as FormExtract
      setFields(d.fields);setFormReviewed(false);setNav('documents')
      notify(d.fields.length?`${d.fields.length} possible form fields found. Review before export.`:'No obvious form fields found. Try a clearer image.')
    }catch(e){notify((e as Error).message)}finally{setFormBusy(false)}
  }
  async function exportForm(){
    if(!upload || !fields.length)return
    setFormBusy(true)
    try{
      const r=await fetch(`${API}/forms/export`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source_id:upload.source_id,fields,reviewed:formReviewed})})
      if(!r.ok)throw new Error(await errorOf(r))
      const file=URL.createObjectURL(await r.blob())
      const a=document.createElement('a');a.href=file;a.download='saathi-filled-review-draft.pdf';a.click()
      setTimeout(()=>URL.revokeObjectURL(file),30_000)
      notify('Downloaded review draft. Verify carefully before any official submission.')
    }catch(e){notify((e as Error).message)}finally{setFormBusy(false)}
  }
  async function createContact(){
    if(!newContact.name.trim()||!newContact.phone.trim())return
    setContactBusy(true)
    try{
      const r=await fetch(`${API}/contacts`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_id:session,...newContact})})
      if(!r.ok)throw new Error(await errorOf(r))
      setNewContact({name:'',phone:''});await refreshLists();notify('Contact saved for this demo session.')
    }catch(e){notify((e as Error).message)}finally{setContactBusy(false)}
  }
  async function removeItem(type:'contacts'|'reminders',id:string){
    if(!window.confirm('Remove this saved item?'))return
    const r=await fetch(`${API}/${type}/${id}?session_id=${encodeURIComponent(session)}`,{method:'DELETE'})
    if(!r.ok){notify(await errorOf(r));return}refreshLists()
  }
  async function clearChat(){
    if(busy||listening||uploadBusy||formBusy)return; if(!window.confirm('Clear saved conversation history for this demo session?'))return
    const result=await fetch(`${API}/history/${chatId}`,{method:'DELETE'});if(!result.ok){notify(await errorOf(result));return}stopSpeech()
    setMessages([]);setAction(null);setUpload(null);setFields([]);notify('Conversation cleared.')
  }
  function go(tab:Nav){setNav(tab);setMobileNav(false);if(tab==='reminders'||tab==='contacts')refreshLists()}
  function finishIntro(){localStorage.setItem('saathi_permissions_v3','yes');localStorage.setItem('saathi_intro_seen','yes');setShowOnboard(false)}
  async function enableAccess(){setPermissionBusy(true);const status:string[]=[];try{
    if(!window.isSecureContext||!navigator.mediaDevices){setPermissionStatus('Microphone and camera require HTTPS (or localhost). Open the secure site, then try again.');return}
    for(const kind of ['audio','video'] as const){try{const stream=await navigator.mediaDevices.getUserMedia({[kind]:true});stream.getTracks().forEach(t=>t.stop());status.push(kind==='audio'?'Microphone enabled':'Camera enabled')}catch{status.push(kind==='audio'?'Microphone not enabled':'Camera not enabled')}}
    setPermissionStatus(status.join(' · ')+'. You can continue or change access in browser settings.')
    }finally{setPermissionBusy(false)}}
  function switchChat(id:string){if(busy||listening||uploadBusy||formBusy||cameraOpen||id===chatId)return;stopSpeech();setMessages(readLocalChat(id));setChatId(id);setAction(null);setLastLink('');setUpload(null);setFields([]);setFormReviewed(false);setInput('');setNav('home');setMobileNav(false)}
  function newChat(){if(busy||listening||uploadBusy||formBusy||cameraOpen)return;const id=makeId().replace(/[^A-Za-z0-9_-]/g,'');setChats(old=>[{id,title:'New chat'},...old]);switchChat(id)}
  function renameChat(id:string){const item=chats.find(c=>c.id===id);const title=window.prompt('Conversation name',item?.title);if(title?.trim())setChats(old=>old.map(c=>c.id===id?{...c,title:title.trim().slice(0,80)}:c))}
  async function deleteChat(id:string){if(busy||listening||uploadBusy||formBusy||cameraOpen||!window.confirm('Delete this conversation?'))return;try{const res=await fetch(`${API}/history/${id}`,{method:'DELETE'});if(!res.ok)throw new Error(await errorOf(res));localStorage.removeItem('saathi_chat_'+id);const remaining=chats.filter(c=>c.id!==id);setChats(remaining);if(id===chatId){if(remaining.length)switchChat(remaining[0].id);else newChat()}}catch(e){setToast((e as Error).message)}}
  const navLinks: {id:Nav;label:string;icon:typeof Mic}[]=[
    {id:'home',label:'Your companion',icon:AudioLines},{id:'reminders',label:'Reminders',icon:Bell},
    {id:'contacts',label:'My contacts',icon:ContactRound},{id:'documents',label:'Documents',icon:FileText},
    {id:'settings',label:'Preferences',icon:Settings2},
  ]

  return (
    <div className="shell">
      <aside className={`sidebar ${mobileNav?'visible':''}`}>
        <div className="brand"><div className="brand-icon"><AudioLines size={27}/></div><div><strong>saathi<span>.ai</span></strong><small>EVERYDAY, MADE EASY</small></div></div>
        <div className="sidebar-section-label">YOUR SPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navLinks.map(item=><button key={item.id} onClick={()=>go(item.id)} className={`nav-link ${nav===item.id?'selected':''}`}><item.icon size={19}/><span>{item.label}</span>{nav===item.id&&<i/>}</button>)}
        </nav>
        <div className="chat-library"><button className="new-chat" onClick={newChat} disabled={busy||listening||uploadBusy||formBusy}><Plus size={18}/> New chat</button><div className="sidebar-section-label">YOUR CHATS</div><div className="chat-list">{chats.map(c=><div key={c.id} className={`chat-item ${c.id===chatId?'current':''}`}><button className="chat-select" onClick={()=>switchChat(c.id)} title={c.title}><MessageCircle size={15}/><span>{c.title}</span></button><button title="Rename chat" aria-label="Rename chat" onClick={()=>renameChat(c.id)}><Settings2 size={14}/></button><button title="Delete chat" aria-label="Delete chat" onClick={()=>deleteChat(c.id)}><Trash2 size={14}/></button></div>)}</div></div>
        <div className="side-spacer"/>
        <div className="side-kindness"><div className="small-flower"><Heart size={20}/></div><strong>Made for everyone.</strong><p>No complex steps. No tech jargon. Just a little help when you need it.</p></div>
        <div className="sidebar-footer"><span className={`service-dot ${health?.ollama==='connected'?'green':'amber'}`}/><div><strong>{health?.ollama==='connected'?'Gemma is connected':'Check AI connection'}</strong><small>{(health?.speech==='sarvam'||health?.speech==='local')?'Multilingual voice ready':'Browser voice fallback'}</small></div><button className="sidebar-refresh" title="Refresh status" onClick={refreshHealth}><Activity size={16}/></button></div>
      </aside>
      <div className="content">
        <input ref={filePicker} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={e=>{uploadMedia(e.target.files?.[0]);e.target.value=''}}/>
        <header className="topbar">
          <div className="topbar-left"><button className="menu-button" aria-label="Open menu" onClick={()=>setMobileNav(!mobileNav)}><Menu size={22}/></button><span className="topbar-breadcrumb">YOUR PERSONAL ASSISTANT</span><span className="topbar-divider">/</span><b>{navLinks.find(n=>n.id===nav)?.label}</b></div>
          <div className="topbar-actions"><span className="top-lang"><Languages size={16}/>{langDisplay[language]} <small>{(health?.speech==='sarvam'||health?.speech==='local')?'· auto detect':'· browser'}</small></span><button className={`head-icon ${voiceOn?'':'muted'}`} onClick={()=>setVoiceOn(!voiceOn)} aria-label={voiceOn?'Mute spoken responses':'Enable spoken responses'} title={voiceOn?'Voice output on':'Voice output off'}>{voiceOn?<Volume2 size={20}/>:<VolumeX size={20}/>}</button><div className="avatar" title="Local demo session"><UserRound size={18}/></div></div>
        </header>

        {nav==='home' && <div className="home-layout">
          <main className="home-main">
            <div className="eyebrow"><span className="warm-dot"/> YOUR EVERYDAY COMPANION</div>
            <h1>Your voice.<br/><em>Your independence.</em></h1>
            <p className="hero-subtitle">Speak naturally. Show me a photo. Ask me to do something. <strong>Saathi is here to help, in your language.</strong></p>
            <section className="conversation-surface">
              <div className="conversation-head"><div className="conversation-title"><div className="mini-mark"><Sparkles size={16}/></div><div><b>Talk to Saathi</b><span>One conversation, endless possibilities</span></div></div><span className="privacy-pill"><LockKeyhole size={12}/> Development demo</span></div>
              {messages.length===0 ? <div className="voice-stage">
                <div className="orb-wrap"><div className="orb orbit-outer"/><div className="orb orbit-inner"/><button className={`talk-orb ${listening?'listening':speaking?'speaking':busy?'thinking':''}`} aria-label={listening?'Stop listening':'Start speaking'} onClick={startMicrophone} disabled={busy}><AudioLines size={52} strokeWidth={1.6}/></button><div className="orb-wave wave-one"/><div className="orb-wave wave-two"/></div>
                <h2>{listening?'I’m listening to your full sentence…':busy?'Thinking…':speaking?'Speaking…':'Just say it.'}</h2>
                <p>{listening?'Speak normally, even with pauses. Tap Finish speaking when done.':'Tap the microphone and speak in your language.'}</p>{listening && <button className="finish-voice" onClick={finishMicrophone}><Square size={15}/> Finish speaking</button>}{liveTranscript && <p className="heard-voice">Heard: {liveTranscript}</p>}
                <span className="little-translation">“કહો, હું કેવી રીતે મદદ કરું?” &nbsp; · &nbsp; “मैं आपकी कैसे मदद करूँ?”</span>
              </div>:<div className="messages" aria-live="polite">
                <div className="day-marker">YOUR CONVERSATION</div>
                {messages.map(m=><div key={m.id} className={`message-row ${m.role}`}><div className="bubble-icon">{m.role==='assistant'?<AudioLines size={17}/>:<UserRound size={17}/>}</div><div className="message-bubble"><span className="message-sender">{m.role==='assistant'?'Saathi':'You'}</span><p>{m.content}</p>{m.role==='assistant' && <button className="replay" title="Read aloud" onClick={()=>speak(m.content,safeLocale(m.language),true)}><Volume2 size={14}/> Read aloud</button>}</div></div>)}
                {busy&&<div className="message-row assistant"><div className="bubble-icon"><AudioLines size={17}/></div><div className="typing"><span/><span/><span/></div></div>}
                <div ref={chatEnd}/>
              </div>}
              {action && <div className="action-review"><div className="action-top"><div className="action-badge"><ShieldCheck size={17}/></div><div><strong>Waiting for your approval</strong><span>Saathi will never send or save something without asking.</span></div></div><h3>{action.title}</h3><p>{action.detail}</p><div className="action-buttons"><button className="outline-btn" onClick={()=>setAction(null)}>Not now</button><button className="solid-btn" onClick={confirmAction}><CheckCheck size={16}/> {action.kind==='reminder'?'Save reminder':'Confirm & open'}</button></div></div>}
              {lastLink&&<div className="open-fallback"><span>If a new tab didn't open, use this link:</span> <a href={lastLink} target="_blank" rel="noopener noreferrer">Open supported app <ExternalLink size={13}/></a></div>}
              {upload&&<div className="attachment"><div className="attach-icon">{upload.kind==='image'?<FileImage size={19}/>:<FileText size={19}/>}</div><div className="attach-caption"><strong>{upload.filename}</strong><span>Attached for your next message</span></div><button title="Analyze as form" onClick={extractForm} disabled={formBusy}>{formBusy?<LoaderCircle size={16} className="spin"/>:<FilePlus2 size={16}/>} Analyze as form</button><button className="small-x" aria-label="Remove attachment" onClick={()=>{setUpload(null);setFields([])}}><X size={15}/></button></div>}
              <div className="composer"><textarea aria-label="Message Saathi" placeholder="Type anything... or use your voice" rows={2} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage(input)}}}/>
                <div className="composer-toolbar"><div className="composer-tools"><button title="Take a photo" aria-label="Open camera" onClick={()=>setCameraOpen(true)}><Camera size={19}/></button><button title="Upload an image or PDF" aria-label="Upload file" onClick={()=>filePicker.current?.click()}><Upload size={19}/></button><span className="tool-separator"/><span className="tool-hint">{uploadBusy?'Uploading…':listening?'Listening — tap square to finish':voiceStatus|| (speaking?'Saathi is speaking':'Speak, type or share a photo')}</span></div><div className="composer-actions">{speaking&&<button className="outline-btn" title="Stop speaking" aria-label="Stop speaking" onClick={stopSpeech}><Square size={16}/></button>}{messages.length>0&&<button className={`mic-square ${listening?'recording':''}`} onClick={startMicrophone} title={listening?'Finish speaking':'Speak to Saathi'} aria-label={listening?'Finish speaking':'Speak to Saathi'}>{listening?<Square size={18}/>:<Mic size={19}/>}</button>}<button className="send-button" title="Send message" disabled={!input.trim()||busy} onClick={()=>sendMessage(input)}><ArrowRight size={19}/></button></div></div>
              </div>
            </section>
            {messages.length===0&&<section className="suggestions"><div className="section-title"><h3>Not sure what to say?</h3><span>TRY SOMETHING SIMPLE</span></div><div className="suggestion-grid">{ideas.map((idea,i)=><button className="suggestion" key={i} onClick={()=>sendMessage(idea.text)}><div className={`suggestion-icon ${idea.color}`}><idea.icon size={21}/></div><strong>{idea.title}</strong><span>{idea.text}</span><ArrowRight className="suggestion-arrow" size={17}/></button>)}</div></section>}
            <div className="fine-print"><ShieldCheck size={14}/> Saathi asks before external actions. Review important details and never share passwords or OTPs.</div>
          </main>
          <aside className="context-panel"><div className="hello-card"><div className="hello-icon"><Heart size={21}/></div><span>HELLO, FRIEND</span><h2>A little help goes a long way.</h2><p>I'm here to make digital tasks less stressful, one conversation at a time.</p><div className="hello-decoration"/></div>
            <div className="side-card"><h3><WandSparkles size={18}/> Things I can help with</h3><ul><li><MessageCircle size={16}/> Prepare WhatsApp messages</li><li><FileImage size={16}/> Read images & documents</li><li><Bell size={16}/> Save reminders</li><li><Globe2 size={16}/> Open supported apps</li><li><BookOpen size={16}/> Guide you step by step</li></ul></div>
            <div className="side-card small-panel"><div className="side-card-heading"><h3>Coming up</h3><button onClick={()=>go('reminders')}>View all <ArrowRight size={13}/></button></div>{reminders.length===0?<p className="muted-p">No reminders yet. Just ask Saathi to remember something.</p>:reminders.slice(0,2).map(r=><div className="mini-reminder" key={r.id}><Clock3 size={16}/><div><strong>{r.title}</strong><span>{dateTime(r.due_at)}</span></div></div>)}</div>
            <div className="privacy-note"><LockKeyhole size={16}/><span>Contacts and reminders are stored in your local backend; conversations and images are processed on your Oracle model. Sarvam voice, if enabled, uses its cloud API. Optional private speech runs separately on Oracle.</span></div>
          </aside>
        </div>}

        {nav==='reminders'&&<div className="inner-page"><div className="page-eyebrow"><Bell size={17}/> THE THINGS THAT MATTER</div><h1>Never miss a moment.</h1><p className="page-copy">Ask Saathi to create a reminder through conversation. Add it to your device calendar for reliable notifications even when this website is closed.</p><div className="inner-toolbar"><button className="solid-btn" onClick={()=>sendMessage('Remind me tomorrow at 8 AM to call my family.')}><Mic size={17}/> Ask Saathi for a reminder</button><button className="outline-btn" onClick={async()=>{if('Notification' in window){const p=await Notification.requestPermission();notify(p==='granted'?'Browser notifications allowed while this tab stays open.':'Notifications not enabled. You can still export reminders to your calendar.')}}}><Bell size={16}/> Allow browser notifications</button></div><div className="list-card"><div className="list-heading"><h2>Your reminders</h2><span>{reminders.length} saved</span></div>{reminders.length?reminders.map(r=><div className="list-item" key={r.id}><div className="list-icon peach"><Bell size={21}/></div><div className="list-primary"><b>{r.title}</b><span>{dateTime(r.due_at)}</span></div><a title="Download calendar event" href={`${API}/reminders/${r.id}/calendar?session_id=${encodeURIComponent(session)}`}><Download size={18}/></a><button title="Delete reminder" onClick={()=>removeItem('reminders',r.id)}><Trash2 size={17}/></button></div>):<div className="empty-list"><Bell size={30}/><h3>No reminders yet</h3><p>Tell Saathi what you want to remember and when.</p></div>}</div><div className="hint-card"><Info size={19}/><div><strong>A note about notifications</strong><p>The website can notify you while it's open. For reliable reminders when it's closed, download the calendar event and add it to your phone's calendar. Native phone alarms are not controlled by this website.</p></div></div></div>}
        {nav==='contacts'&&<div className="inner-page"><div className="page-eyebrow"><ContactRound size={17}/> YOUR PEOPLE</div><h1>Keep your people close.</h1><p className="page-copy">Save a few phone numbers to help Saathi prepare a WhatsApp chat. We never read your phone's contacts without permission.</p><div className="list-card"><div className="list-heading"><h2>Saved contacts</h2><span>{contacts.length} contacts</span></div><div className="contact-form"><label><span>Name</span><input placeholder="e.g. My son" value={newContact.name} onChange={e=>setNewContact({...newContact,name:e.target.value})}/></label><label><span>WhatsApp number</span><input placeholder="e.g. +91 9876543210" value={newContact.phone} onChange={e=>setNewContact({...newContact,phone:e.target.value})}/></label><button className="solid-btn" onClick={createContact} disabled={!newContact.name.trim()||!newContact.phone.trim()||contactBusy}><Plus size={17}/> Add</button></div>{contacts.length?contacts.map(c=><div className="list-item" key={c.id}><div className="list-icon mint"><UserRound size={21}/></div><div className="list-primary"><b>{c.name}</b><span>+{c.phone}</span></div><button onClick={()=>removeItem('contacts',c.id)} aria-label={`Delete ${c.name}`}><Trash2 size={17}/></button></div>):<div className="empty-list compact"><ContactRound size={29}/><h3>No contacts saved</h3><p>Add a contact above, then ask Saathi to message them.</p></div>}</div><div className="hint-card"><ShieldCheck size={19}/><div><strong>WhatsApp still needs your final Send</strong><p>Saathi prepares the message and opens the official WhatsApp chat. It cannot silently send messages from your personal account.</p></div></div></div>}
        {nav==='documents'&&<div className="inner-page"><div className="page-eyebrow"><FileText size={17}/> SEE, UNDERSTAND & COMPLETE</div><h1>Paperwork, made lighter.</h1><p className="page-copy">Take a photo or upload a form. Saathi can explain it, identify possible fields and make a reviewable PDF draft.</p><div className="doc-actions"><button onClick={()=>{go('home');filePicker.current?.click()}}><Upload size={23}/><b>Upload a document</b><span>PDF, JPG, PNG or WEBP</span></button><button onClick={()=>setCameraOpen(true)}><Camera size={23}/><b>Use your camera</b><span>Photograph a form or notice</span></button></div>{upload&&<div className="document-identity"><FileText size={20}/><div><strong>{upload.filename}</strong><span>Document ready</span></div><button className="solid-btn" onClick={extractForm} disabled={formBusy}>{formBusy?'Reading…':'Find form fields'} <ArrowRight size={16}/></button></div>}{fields.length>0&&<div className="list-card form-card"><div className="list-heading"><h2>Review form details</h2><span>{fields.filter(f=>f.value.trim()).length} / {fields.length} filled</span></div><div className="field-grid">{fields.map((f,i)=><label key={f.id}><span>{i+1}. {f.label}{f.required?' *':''}</span><input value={f.value} placeholder="Speak or enter the correct detail" onChange={e=>{setFields(prev=>prev.map(x=>x.id===f.id?{...x,value:e.target.value}:x));setFormReviewed(false)}}/></label>)}</div><label className="review-checkbox"><input type="checkbox" checked={formReviewed} onChange={e=>setFormReviewed(e.target.checked)}/> I reviewed all details against the original document.</label><button className="solid-btn export" disabled={!formReviewed || fields.some(x=>x.required&&!x.value.trim()) || formBusy} onClick={exportForm}><Download size={18}/> Download reviewed PDF draft</button><p className="muted-p">For non-fillable PDFs, the exported information is a separate draft with the original attached—not text written into the exact original blanks.</p></div>}{!upload&&<div className="empty-list documents-placeholder"><FileImage size={39}/><h3>Your next document starts here.</h3><p>Upload an image or PDF in the conversation, then ask Saathi to explain it or fill the form.</p><button className="outline-btn" onClick={()=>go('home')}>Start a conversation <ArrowRight size={16}/></button></div>}</div>}
        {nav==='settings'&&<div className="inner-page"><div className="page-eyebrow"><Settings2 size={17}/> YOUR PREFERENCES</div><h1>Make Saathi your own.</h1><p className="page-copy">Keep things simple. Saathi listens for your preferred language, and the important controls are always within reach.</p><div className="settings-card"><div className="setting-row"><div className="setting-icon"><Volume2 size={23}/></div><div><h3>Speak every answer aloud</h3><p>Saathi reads responses, instructions and confirmations.</p></div><button className={`toggle ${voiceOn?'active':''}`} onClick={()=>setVoiceOn(!voiceOn)} role="switch" aria-checked={voiceOn}><span/></button></div><div className="setting-row"><div className="setting-icon"><Languages size={23}/></div><div><h3>Your conversation language</h3><p>Currently {langDisplay[language]}. Say “Please speak in Gujarati / Hindi / English” to change it naturally.</p></div><span className="setting-value">{langDisplay[language]}</span></div><div className="setting-row"><div className="setting-icon"><Mic size={23}/></div><div><h3>Speech recognition</h3><p>{(health?.speech==='sarvam'||health?.speech==='local')?'Server speech: automatic language detection. Tap Finish to submit a complete sentence.':'Browser fallback uses your last language, not full auto-detection. Add a Sarvam key for better recognition and Gujarati/Hindi speech.'}</p></div><span className="setting-value">{(health?.speech==='sarvam'||health?.speech==='local')?'Automatic':'Fallback'}</span></div><div className="setting-row"><div className="setting-icon"><Cloud size={23}/></div><div><h3>AI engine</h3><p>{health?.model||'gemma3:4b'} on your Oracle Ollama instance via SSH tunnel.</p></div><span className={`service-dot ${health?.ollama==='connected'?'green':'amber'}`}/></div><div className="setting-row"><div><h3>Device permissions</h3><p>Review microphone, camera and notifications.</p></div><button className="outline-btn" onClick={()=>setShowOnboard(true)}>Manage access</button></div><div className="setting-row"><div className="setting-icon"><LockKeyhole size={23}/></div><div><h3>Delete conversation history</h3><p>Clear chat text saved in the local demo backend for this session.</p></div><button className="outline-btn danger" onClick={clearChat}>Clear chat</button></div></div><div className="hint-card"><Info size={19}/><div><strong>This is a private development prototype</strong><p>No account authentication, encryption-at-rest, rate limits, audit trail or production security review is included. Run only on localhost and never publish this build as-is.</p></div></div></div>}
        <footer className="footer"><span>© 2026 Saathi AI · Created with care for everyday independence</span><span><ShieldCheck size={14}/> Permission-first by design</span></footer>
      </div>
      {toast&&<div className="toast" role="status"><Info size={18}/><span>{toast}</span><button onClick={()=>setToast('')} aria-label="Dismiss"><X size={15}/></button></div>}
      {mobileNav&&<button className="mobile-overlay" onClick={()=>setMobileNav(false)} aria-label="Close menu"/>}
      {cameraOpen&&<div className="modal-backdrop" onClick={()=>setCameraOpen(false)}><div className="camera-modal" onClick={e=>e.stopPropagation()}><div className="modal-header"><div><span>CAMERA</span><h2>Show Saathi what you see</h2></div><button onClick={()=>setCameraOpen(false)} aria-label="Close camera"><X size={20}/></button></div><div className="camera-view">{cameraError?<div className="camera-error"><Camera size={40}/><p>{cameraError}</p><button onClick={()=>{setCameraOpen(false);filePicker.current?.click()}} className="outline-btn">Upload instead</button></div>:<video ref={videoEl} autoPlay muted playsInline/>}</div><div className="camera-footer"><p>Saathi will read the photo and explain it in your language.</p><button className="solid-btn" onClick={capturePhoto} disabled={!!cameraError}><Camera size={18}/> Take photo</button></div></div></div>}
      {showOnboard&&<div className="modal-backdrop"><div className="welcome-modal"><div className="intro-mark"><AudioLines size={42}/></div><div className="eyebrow">MEET YOUR NEW COMPANION</div><h2>Namaste. I'm Saathi.</h2><p>Talk to me in Gujarati, Hindi or English. Ask me anything. I'll speak back and guide you, one simple step at a time.</p><p className="onboard-lang">નમસ્તે &nbsp; · &nbsp; नमस्ते &nbsp; · &nbsp; Hello</p><button className="solid-btn" onClick={enableAccess} disabled={permissionBusy}><Mic size={18}/> {permissionBusy?'Checking access…':'Enable microphone & camera'}</button><button className="outline-btn" onClick={async()=>{try{if('Notification' in window)setPermissionStatus('Notifications: '+await Notification.requestPermission());else setPermissionStatus('Notifications are unavailable in this browser.')}catch{setPermissionStatus('Notifications unavailable.')}}}>Enable notifications (optional)</button>{permissionStatus&&<p role="status">{permissionStatus}</p>}<button className="outline-btn" onClick={finishIntro} disabled={permissionBusy}>Continue / skip <ArrowRight size={18}/></button><small>Access is optional. We remember setup on this browser, but your browser controls permission duration. Microphone and camera are stopped after the check.</small></div></div>}
    </div>
  )
}
