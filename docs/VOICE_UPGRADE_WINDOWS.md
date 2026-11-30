# Saathi AI v2.2 — Clear multilingual voice upgrade

This patch is for **Saathi AI Action Agent v2.1** (the version that already runs with Gemma 3 4B). You do **not** have to reinstall Ollama, recreate Oracle, or install local speech models.

## What's fixed

1. **Full sentence capture:** The microphone keeps recording while you pause. Say your complete request and tap **Finish speaking** (square button) to submit. Sarvam REST speech transcription accepts clips shorter than 30 seconds; this app caps them at 28 seconds. It does not automatically submit your first phrase.
2. **Auto-detection with Sarvam:** Saaras v4 receives `language_code=unknown`. It detects the predominant language and returns text, which is passed with its language hint to Gemma. Gujarati, Hindi and English are handled. Mixed speech is supported by Sarvam but not guaranteed perfect.
3. **Real Gujarati/Hindi output:** Bulbul v4 Flash generates actual audio for `gu-IN`, `hi-IN`, and `en-IN`, using a supported explicit persona and 0.94 pace. The app does not silently synthesize Gujarati text using a mismatched English browser voice.
4. **Listen while Saathi speaks:** Tap the microphone to cancel its current speech and start your own turn. This is **push-to-interrupt**, not hands-free always-listening barge-in.
5. **Audio improvements:** The browser requests echo cancellation, noise suppression, and automatic microphone gain control. Exact results depend on device and environment.
6. **Saathi still respects app permissions and confirmation before actions.** The Oracle Gemma model and other agent tools are unchanged.

## Before applying the update

1. **Close** the frontend and FastAPI terminals (Ctrl+C). Leave the Oracle Gemma server as it is.
2. Back up `D:\SaathiAI_Action_Agent\backend\.env` and `D:\SaathiAI_Action_Agent\backend\saathi-demo.db` if they exist.
3. Extract the v2.2 update ZIP to `D:\` and **merge** the `SaathiAI_Action_Agent` folder. The ZIP does **not** contain a populated `.env`, nor a database. It has the corrected frontend, backend, docs, and tests.

## Configure Sarvam

1. Create a key in the official [Sarvam developer dashboard](https://dashboard.sarvam.ai/).
2. Open `D:\SaathiAI_Action_Agent\backend\.env`. If the file doesn't exist, copy `.env.example` to `.env`.
3. Set this single line in `.env`:

   ```env
   SARVAM_API_KEY=PASTE_YOUR_SECRET_KEY_HERE
   ```

   Keep `OLLAMA_URL=http://127.0.0.1:11435` and `OLLAMA_MODEL=gemma3:4b` as already configured.

4. **Do not** put this key in the React frontend or GitHub.
5. Sarvam is a cloud speech service. **It is not free forever**: your account may have trial credits, then usage is charged if you opt to pay. Check the dashboard balance and disable auto-recharge if offered. No key means limited browser voice fallback.

## Start the application

**PowerShell 1** — keep your existing SSH tunnel open:

```powershell
ssh -o ExitOnForwardFailure=yes -i "$env:USERPROFILE\.ssh\saathi-server.key" -N -L 11435:127.0.0.1:11434 ubuntu@YOUR_CURRENT_ORACLE_PUBLIC_IP
```

If an existing tunnel is already running, don't start a second one. Verify with:

```powershell
curl.exe http://127.0.0.1:11435/api/tags
```

**PowerShell 2 — Backend**:

```powershell
cd D:\SaathiAI_Action_Agent\backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**PowerShell 3 — Frontend**:

```powershell
cd D:\SaathiAI_Action_Agent\frontend
npm run build
npm run dev
```

Use `npm install` if you have not yet installed this project's packages. Then open http://localhost:5173.

## Confirm the voice setup

1. Open http://127.0.0.1:8000/api/health. It should show `speech: "sarvam"` and `ollama: "connected"` when the key and tunnel are present. **Note:** health only verifies that a key is configured, not that it is valid or has remaining credits.
2. Tap microphone and say a full sentence in Gujarati, with a natural pause in the middle. Tap **Finish speaking**. The recording will be sent to Sarvam, then Gemma receives the transcript.
3. The visible user message should contain the full Gujarati sentence. You should hear a Gujarati reply. Repeat with Hindi and English.
4. Tap the microphone while Saathi is replying; playback should stop so you can speak again.
5. Use the **Read aloud** button on a response to replay it.

## Diagnostics

- **No audio / `Sarvam ... unavailable` toast**: Verify `SARVAM_API_KEY` in the backend `.env`, restart FastAPI, check available Sarvam credits and API access. If missing, the browser can only speak Gujarati or Hindi if native voices are installed.
- **Cuts off after a pause**: Make sure you extracted v2.2 and see **Finish speaking** on screen. In Sarvam mode, tap it after your complete sentence, not after the first clause.
- **Transcription is inaccurate**: Speak 10–20 cm from the microphone, use a quieter room, check browser mic permission, turn off other audio playing from your laptop; try shorter turns. Mixed language and names may still need manual correction.
- **Model reply is slow**: Gemma runs on the CPU-only Oracle VM; speech pipeline speed also depends on your connection. The app does **not** yet support fully streaming voice conversations or an always-listening wake word.
- **Browser listening**: Without Sarvam, the browser fallback still cannot auto-detect languages. It is a compatibility fallback, not a reliable multilingual solution.

## Reference documentation

- Saaras v4 REST: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api
- Bulbul v4 Flash REST: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api
- True streaming turn-taking, a **future enhancement**: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming

This is a development prototype. Sarvam processes user voice remotely; don't capture sensitive information without informed consent. Avoid publishing the unauthenticated localhost API to the Internet.
