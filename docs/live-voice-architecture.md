# Live Voice Architecture

Orion Pax uses a local WebSocket bridge between the React/Three.js HUD (`src/`) and a Python FastAPI backend (`backend/`) connected to **Vertex AI Gemini Live** (`gemini-3.8-live`) via `google-genai`.

## Data Flow

```text
Mic (48k/44.1kHz) ─▶ AudioWorklet (16kHz Int16 PCM, 100ms chunks) ─▶ WS binary ─▶ FastAPI ─▶ Vertex AI Gemini Live
Mic AnalyserNode (RMS) ──▶ OrbitalCore audioLevel (when listening)

Vertex AI Gemini Live ─▶ FastAPI ─▶ WS binary (24kHz Int16 PCM) ─▶ AudioBufferSourceNode queue ─▶ Speakers
                                                                          └─▶ AnalyserNode (RMS) ─▶ OrbitalCore audioLevel (when speaking)
```

- **Echo cancellation** (`echoCancellation`, `noiseSuppression`, `autoGainControl`) is enabled on `getUserMedia` so speaker output does not falsely trigger Gemini barge-in.
- **Barge-in / Interruption:** When the user speaks over Orion, Gemini emits `interrupted`; the backend forwards `{"type": "interrupted"}` and `AudioPlayer.flush()` stops queued audio buffers immediately.
- **Multi-turn Sessions:** `google-genai`'s `AsyncSession.receive()` terminates after each `turn_complete`, so `backend/live_session.py` loops continuously over `session.receive()` until the WebSocket disconnects.

## Local WebSocket Protocol (`ws://127.0.0.1:8765/ws/session`)

| Direction | Frame | Payload |
|---|---|---|
| Frontend → Backend | Binary | Raw 16kHz 16-bit signed LE mono PCM |
| Frontend → Backend | Text JSON | `{"type": "text", "text": "..."}` or `{"type": "audio_end"}` |
| Backend → Frontend | Binary | Raw 24kHz 16-bit signed LE mono PCM |
| Backend → Frontend | Text JSON | `{"type": "ready", "model": "...", "voice": "..."}` |
| Backend → Frontend | Text JSON | `{"type": "transcript", "role": "user" \| "assistant", "text": "...", "finished": bool}` |
| Backend → Frontend | Text JSON | `{"type": "turn_complete"}`, `{"type": "interrupted"}`, or `{"type": "error", "message": "..."}` |

## Configuration (`backend/.env`)

```env
GOOGLE_CLOUD_PROJECT=dhirans-project
GOOGLE_CLOUD_LOCATION=asia-south1
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_VOICE=Charon
```

Optional overrides: `ORION_HOST` (default `127.0.0.1`), `ORION_PORT` (default `8765`), and frontend `VITE_BACKEND_WS_URL`.
