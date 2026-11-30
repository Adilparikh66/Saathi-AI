# Saathi AI v3.0 upgrade

This archive is based on the supplied v2.2 project. It is a private hackathon development prototype, not a production service. Keep your `.env`, database and SSH keys private. No credentials or database are bundled.

## Changes
- Pitch-deck-inspired dark purple responsive UI; accessible controls and reduced-motion support.
- Device/browser chat list, new chat, rename, delete and localStorage chat persistence. SQLite also retains server chat history. The original device session still owns contacts, reminders and action approvals; individual chats use separate conversation IDs. The original conversation is listed as Previous conversation. The previous server may already have removed older history under its old retention limit. Clearing browser site data, changing origins, private browsing or storage eviction can remove the local chat index. No account or cross-device synchronization is included. Documents and pending actions remain temporary; only chat text is retained.
- Initial opt-in microphone/camera/notification onboarding and a settings entry to manage permissions. The browser, not the app, controls persistent grants. Do not request unrelated permissions. Audio/video tracks are stopped after permission checks. HTTPS or localhost is required. Notifications are optional and on iOS may require an installed web app; calendar export remains the reliable alternative.
- Adaptive answer prompt, 2048 generation-token cap (previously 420), 8192 context, no 1500-character truncation, longer request timeout and explicit malformed/truncated-output errors. More complete answers may take longer. Current routing still waits for complete JSON before rendering; this is not true token streaming. CPU speed and model capability limit response quality. Use narrower questions if a response exceeds the cap.
- Full reply read aloud in chunks, sequential audio playback, interrupt/replay/stop, browser voice fallback where a matching voice is available. Fixed transcription handoff when React still sees the previous busy state. Sarvam key and credits are needed for its cloud service. Long playback, mobile autoplay and permission behavior must be verified on target devices.
- Optional private self-hosted speech alongside Ollama (not inside it): faster-whisper multilingual STT and eSpeak NG TTS. eSpeak voice is robotic, especially Gujarati, and recognition quality depends on model and device. It is a no-Sarvam-credit option, not equivalent to Sarvam's natural voices. Cloud fallback only if a Sarvam key is configured. The Oracle CPU resources are shared with Gemma; measure speed before choosing local speech for the demo.

## Windows upgrade
Follow START-HERE-WINDOWS.txt. Back up `.env` and SQLite database first. Keep your SSH tunnel and existing Gemma model. Do not delete the existing DB or change the localhost origin unnecessarily. Do not publish your private key or filled `.env`.

## Private mobile access over HTTPS
Plain HTTP at a LAN IP is not a secure browser origin. Use a private HTTPS reverse proxy accessible only to your own devices (e.g. Tailscale Serve within your authenticated tailnet). Do not use public Funnel or open the API/Ollama ports to the Internet. Install Tailscale on laptop and mobile, sign into your own tailnet, build the frontend (`npm run build`), restart FastAPI, then from Windows use `tailscale serve --bg http://127.0.0.1:8000` and open the HTTPS URL that Tailscale returns. The backend serves the compiled UI on the same origin. Tailnet access controls should restrict it to your devices; use demo data only. The HTTPS origin will have a separate browser storage history and permission grants. A public deployment requires real authentication, authorization, upload isolation, rate limits and security testing; HTTPS alone is insufficient.

## Optional private Oracle speech server
Only enable this if you want a no-Sarvam-credit option and can tolerate lower voice quality. Gemma/Ollama handles reasoning and images, not audio synthesis or transcription in this project.

1. Copy the `oracle_speech` folder to your Oracle Ubuntu VM using SCP through your existing private SSH connection. Run these commands **on Oracle**, not on Windows:

```bash
cd ~/oracle_speech
sudo apt update
sudo apt install -y python3-venv espeak-ng
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
espeak-ng --voices | grep -E ' gu | hi | en '
WHISPER_MODEL=base WHISPER_THREADS=2 .venv/bin/uvicorn service:app --host 127.0.0.1 --port 8001
```

The first transcription downloads model weights if not already cached. For a 1-OCPU VM, set `WHISPER_THREADS=1`; increase allocated resources only after checking costs. The service listens on loopback; never open port 8001 in Oracle firewall.

2. Start a second private SSH tunnel on Windows, using your existing key and real Oracle public IP:

```powershell
ssh -o ExitOnForwardFailure=yes -N -L 11436:127.0.0.1:8001 -i "$env:USERPROFILE\.ssh\saathi-server.key" ubuntu@YOUR_ORACLE_IP
```

3. Add these lines to `backend\.env`, leaving `OLLAMA_URL` and `OLLAMA_MODEL` unchanged:

```env
LOCAL_SPEECH_URL=http://127.0.0.1:11436
SPEECH_PROVIDER=local
```

Leave `SARVAM_API_KEY` empty for local-only speech. If you want natural Sarvam voice first with local backup, use `SPEECH_PROVIDER=sarvam` and a valid key. Restart FastAPI. The health endpoint reports the configured primary provider, not a live verification of speech credits or readiness. Test each language and confirm that the transcribed text matches your utterance. Use browser/text fallback if the service fails.

## Test before recording
- Run `python -m pytest -q` from backend with dev dependencies installed. Tests use mock LLM/speech responses; no live credits are consumed.
- `npm install` and `npm run build` from frontend. Test width 360, 390, 768, 1024 and 1440 on actual browsers. Check onboarding, camera, microphone, typing, long playback and stop button.
- Test chat A and B isolation, rename, reload, delete, old chat migration and shared contacts/reminders.
- Test actual form upload, field review, export; bill explanation; WhatsApp draft/confirm/open (manual Send); reminders and ICS export; allowed app links. Non-fillable scanned PDFs export a review draft rather than modifying original boxes. Upload processing still analyzes the first page only.
- Test local speech or Sarvam with real credentials in all three languages. No live cloud or Oracle tests were run in the packaging environment. Frontend TypeScript syntax checked; full production build could not run because npm dependencies were not cached. Do not assume the frontend is fully verified.

## Docker (optional submission setup)
`Dockerfile` and `compose.yaml` are included, but no Docker build was run here. Copy the example to `backend/.env`, configure `DOCKER_OLLAMA_URL` if the default `host.docker.internal:11435` is unreachable, and run `docker compose up --build`. On Docker Desktop, verify that the host SSH tunnel is reachable from the container; a loopback-only tunnel may not be accessible on all platforms. Prefer the tested Windows development instructions for the demo. Do not bind the SSH tunnel or API to public interfaces. If using local speech in Docker, set `LOCAL_SPEECH_URL` to the private reachable speech endpoint. Data volume is separate from the old Windows DB, so do not expect automatic migration into Docker.
