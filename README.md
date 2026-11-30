# Saathi AI v3.0 — Upgrade

Start with [START-HERE-WINDOWS.txt](START-HERE-WINDOWS.txt) and [v3 upgrade guide](docs/V3_UPGRADE.md) for current setup, private HTTPS access, local speech option and limitations. The original documentation below is retained for feature reference; v3 instructions take precedence.

## New: v2.2 clear multilingual speech upgrade (29 November 2026)

The update fixes premature speech submission, configures Sarvam **Saaras v4** to auto-detect speech language, uses **Bulbul v4 Flash** for Gujarati/Hindi/English spoken responses, adds a **Finish speaking** control, and supports interrupting the current spoken answer. It does not require any changes to Oracle-hosted Gemma 3 4B. See [docs/VOICE_UPGRADE_WINDOWS.md](docs/VOICE_UPGRADE_WINDOWS.md) for exact steps. The cloud speech feature requires an API key and available credits; it is not an unlimited free service. Real-time full-duplex streaming and always-on wake words are not included.

---

## v2.1 patch — Blank-screen fix (29 November 2026)

- Imported the missing `Activity` icon in `frontend/src/App.tsx`. Without this, React throws `ReferenceError: Activity is not defined`, causing a white screen.
- Added a React error boundary so other rendering errors show a useful on-screen error message rather than an empty page.
- Added `tzdata` to backend dependencies, fixing `ZoneInfoNotFoundError: Asia/Kolkata` on Windows.
- Updated deprecated `import fitz` to `import pymupdf as fitz`.
- Cloud speech is optional; you can run the UI with browser speech fallback. Self-hosted STT and TTS are **not yet integrated**.

**For an existing installation**, back up any local `backend/.env` and SQLite data before replacing files. The four changes above can also be applied individually without replacing the whole project.

---

# Saathi AI — Voice-first Digital Action Companion

**Working local-development prototype (v0.2):** a responsive React/TypeScript website backed by FastAPI, using the `gemma3:4b` model already hosted on your Oracle Ubuntu server through a private SSH tunnel.

Designed for people who would rather **speak than navigate complicated screens**. Supports Gujarati, Hindi and English dialogue, photo/PDF understanding, WhatsApp message preparation, reminders, form review drafts, and simple voice guidance.

> **Scope and limitations:** This is a hackathon development prototype, not a trained foundation model, phone automation service, or secure public multi-user app. It does **not** silently send WhatsApp messages, control arbitrary apps, read contacts without consent, process payments, operate in the background on Android, or guarantee flawless Gujarati. It requests microphone/camera permissions on use. Users review external actions before proceeding.

## Requirements

- Windows 11 with **Node.js 20+**, **Python 3.11–3.13**, and built-in Windows OpenSSH.
- The **new Oracle server** where `gemma3:4b` is running in Ollama (verified in previous steps). Update its public IP if it changes.
- Your downloaded **private SSH key** at `%USERPROFILE%\.ssh\saathi-server.key` (never share it).
- Optional: Sarvam developer API key for genuine automatic speech-language detection and high-quality Indian-language speech. Without this, browser speech recognition is a more limited fallback, and the browser must support installed voices.

## Quick start on Windows — three PowerShell windows

Extract the ZIP to `D:\SaathiAI_Action_Agent`. Use the terminal **on Windows**, not the Ubuntu SSH shell, for the commands below.

### PowerShell #1 — Secure tunnel to Gemma on Oracle

```powershell
ssh -o ExitOnForwardFailure=yes -N -L 11435:127.0.0.1:11434 -i "$env:USERPROFILE\.ssh\saathi-server.key" ubuntu@140.245.3.35
```

**The blinking cursor and no output are normal. Leave this terminal open.** Check that the IP still matches your current instance; if not, replace it. Verify in a **second** PowerShell:

```powershell
curl.exe http://127.0.0.1:11435/api/tags
```

You should see `gemma3:4b`. **Do not open Oracle firewall port 11434.**

### PowerShell #2 — API backend

```powershell
cd D:\SaathiAI_Action_Agent\backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Visit `http://127.0.0.1:8000/api/health` and make sure it says `"ollama":"connected"`. API docs are at `http://127.0.0.1:8000/docs`.

**Optional Sarvam voice:** Edit `backend\.env` and set `SARVAM_API_KEY=your_secret_key`. Restart the backend. The key is only used on the backend; do not put it in frontend source. Sarvam usage can use developer credits and may have charges depending on your account.

The backend uses `saaras:v4` for automatic-language speech recognition and `bulbul:v3` for spoken answers, as described in [Sarvam STT](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api) and [TTS](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api).

### PowerShell #3 — Frontend

```powershell
cd D:\SaathiAI_Action_Agent\frontend
npm install
npm run dev
```

Open **http://localhost:5173** in Chrome or Edge. Allow mic/camera only if you choose to use them. The Vite server proxies `/api` requests to FastAPI on localhost; there is no API key in the browser.

### Subsequent starts

You need to restart the SSH tunnel, FastAPI and Vite each time you want to use the development system. Reuse the same key and keep Ollama running on Oracle (`sudo systemctl status ollama`). You do not need to pull Gemma again.

## What works in this prototype

| Feature | Implementation | Important boundary |
|---|---|---|
| Universal conversation | Gemma 3 4B JSON intent/router + FastAPI tool validation | Needs working Oracle SSH tunnel |
| Voice responses | Sarvam TTS if configured; browser TTS fallback | Browser voice quality/available languages vary |
| Automatic speech language detection | Sarvam Saaras v4 if `SARVAM_API_KEY` configured | Browser fallback uses current preferred language, **not** automatic detection |
| Microphone permission | Browser `getUserMedia` or Web Speech API on mic tap | Permission must be granted by user |
| Camera photo | Live device camera with capture, then Gemma image understanding | Camera works on localhost or HTTPS with permission |
| Image/PDF upload | Up to 8 MB; Gemma analyzes image or first PDF page | No handwriting guarantee; review AI interpretation |
| WhatsApp action | Draft message, confirm recipient & message, open `wa.me` | **User presses Send** in WhatsApp; no silent sending |
| Contacts | Add, view, remove saved names/numbers | Manually entered, local SQLite only |
| Reminders | AI proposes time, confirmation, saved SQLite record + `.ics` export | Browser alerts only while page active; calendar file for device alerts |
| App opening | Official safe-link allowlist for WhatsApp/Gmail/Maps/YouTube/Calendar | Cannot operate or sign in to third-party apps |
| Form workflow | Suggested fields, user edits, reviewed PDF draft download | Only first PDF page analyzed; non-fillable PDFs are not filled in place |
| Accessible UX | Keyboard, readable captions, text alternatives, responsive screen | Needs user testing with real assistive tech |

## Realistic first demo script

1. Tap the **microphone** and say in Gujarati: "સાથી, મારા દીકરાને WhatsApp પર મેસેજ લખી આપ કે હું આજે મોડો આવીશ, સારી અંગ્રેજીમાં." (If your Sarvam key is not configured, type it instead.)
2. Saathi asks for the recipient's number or uses a contact you explicitly saved. It prepares a polished English message.
3. User reviews the recipient and message, clicks **Confirm & open**, sees the WhatsApp chat and presses **Send** themselves.
4. Take a camera picture of an electricity bill; ask Saathi to explain it in Gujarati. Verify amounts carefully.
5. Ask to set a reminder. Confirm it. Click **Download** in the Reminders page and import the `.ics` file into a device calendar.
6. Upload a simple PDF form, choose **Analyze as form**, correct proposed fields, then download the reviewed PDF draft.

## Privacy and permissions

- The **browser app runs locally**; Gemma runs on **your Oracle server**, so conversation text and uploaded images are sent to that server through the SSH tunnel. Sarvam, if enabled, processes voice on its cloud service.
- Contacts, reminders and chat history are stored in unencrypted **SQLite** on the backend computer. A random browser session ID is **not authentication**. Files are kept in limited in-memory storage on the backend.
- Don't use actual passwords, OTPs, bank credentials or sensitive patient records. Don't expose this FastAPI/Vite development build directly to the internet.
- Every action affecting an external app is visible and confirmation-gated. There is no arbitrary shell execution, device control or hidden app automation.
- For a real public app add user accounts, per-user storage, encryption, rate limits, secure secrets, logging controls, data deletion/retention policies, consent, accessibility testing, a secure network link to Ollama, and a deployment plan.

## Implementation overview

```text
Browser React/Vite UI (localhost:5173)
  | microphone -> /api/voice/transcribe [Sarvam, optional]
  | photo/PDF -> /api/media
  | chat -> /api/chat -> Agent JSON -> validated action proposal
  | confirm -> /api/actions/confirm -> WhatsApp URL / reminder / app URL
  | form -> /api/forms/extract + /api/forms/export
  | spoken answer <- /api/voice/speak [Sarvam or browser fallback]
  v
FastAPI (127.0.0.1:8000) -> SSH tunnel (127.0.0.1:11435)
                              -> Oracle Ubuntu Ollama (127.0.0.1:11434)
                              -> gemma3:4b
```

### Test the backend without Oracle connection

```powershell
cd D:\SaathiAI_Action_Agent\backend
.\.venv\Scripts\python.exe -m pytest -q
```

The test suite mocks the model to verify action safety and PDF output. The live **speech → Gemma → action → browser** chain requires your Oracle tunnel and optional Sarvam key, and has not been verified in this packaged environment.

## Hackathon submission checklist

- [ ] Run and record a real multilingual flow (with consent) and check response quality.
- [ ] Test mobile responsive layouts and permission fallback.
- [ ] Verify WhatsApp preview and user-driven send.
- [ ] Rehearse <3-minute video: problem → spoken command → actual action → accessibility benefit.
- [ ] Add a short pitch deck describing dependence on Oracle Ollama / Sarvam and security limitations.
- [ ] Publish a cleaned public GitHub repo **without `.env`, SSH keys, or any real user data**.
- [ ] Public URL is optional until a secure, authenticated deployment exists.

### Cost warning

Your recently created `VM.Standard.E3.Flex` is **not an Always Free shape**. Check your Oracle promotional credits and stop/terminate unused compute resources. Budget alerts are not a hard billing cap.
