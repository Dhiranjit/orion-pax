import asyncio
import json

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from config import ORION_SYSTEM_INSTRUCTION, Settings


def build_live_config(settings: Settings) -> types.LiveConnectConfig:
    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=ORION_SYSTEM_INSTRUCTION,
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                    voice_name=settings.voice,
                )
            )
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )


async def _frontend_to_gemini(
    websocket: WebSocket,
    session: genai.live.AsyncSession,
) -> None:
    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            return

        if message.get("bytes") is not None:
            await session.send_realtime_input(
                audio=types.Blob(
                    data=message["bytes"],
                    mime_type="audio/pcm;rate=16000",
                )
            )
        elif message.get("text") is not None:
            payload = json.loads(message["text"])
            msg_type = payload.get("type")
            if msg_type == "text":
                text = str(payload.get("text", "")).strip()
                if text:
                    await session.send_client_content(
                        turns=types.Content(
                            role="user",
                            parts=[types.Part(text=text)],
                        ),
                        turn_complete=True,
                    )
            elif msg_type == "audio_end":
                await session.send_realtime_input(audio_stream_end=True)


async def _gemini_to_frontend(
    websocket: WebSocket,
    session: genai.live.AsyncSession,
) -> None:
    # google-genai's AsyncSession.receive() stops after each turn_complete,
    # so loop continuously across turns for the lifetime of the session.
    while True:
        received_any = False
        async for msg in session.receive():
            received_any = True
            sc = msg.server_content
            if not sc:
                continue

            if sc.interrupted:
                await websocket.send_json({"type": "interrupted"})

            if sc.model_turn:
                for part in sc.model_turn.parts:
                    if part.inline_data and part.inline_data.data:
                        await websocket.send_bytes(part.inline_data.data)

            if sc.input_transcription and sc.input_transcription.text:
                await websocket.send_json(
                    {
                        "type": "transcript",
                        "role": "user",
                        "text": sc.input_transcription.text,
                        "finished": bool(sc.input_transcription.finished),
                    }
                )

            if sc.output_transcription and sc.output_transcription.text:
                await websocket.send_json(
                    {
                        "type": "transcript",
                        "role": "assistant",
                        "text": sc.output_transcription.text,
                        "finished": bool(sc.output_transcription.finished),
                    }
                )

            if sc.turn_complete:
                await websocket.send_json({"type": "turn_complete"})

        if not received_any:
            return


async def bridge_live_session(
    websocket: WebSocket,
    client: genai.Client,
    settings: Settings,
) -> None:
    config = build_live_config(settings)
    try:
        async with client.aio.live.connect(
            model=settings.model,
            config=config,
        ) as session:
            await websocket.send_json(
                {
                    "type": "ready",
                    "model": settings.model,
                    "voice": settings.voice,
                }
            )

            in_task = asyncio.create_task(_frontend_to_gemini(websocket, session))
            out_task = asyncio.create_task(_gemini_to_frontend(websocket, session))

            done, pending = await asyncio.wait(
                {in_task, out_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)

            for task in done:
                exc = task.exception()
                if exc and not isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError)):
                    raise exc
    except WebSocketDisconnect:
        return
    except Exception as exc:
        try:
            await websocket.send_json({"type": "error", "message": str(exc)})
        except Exception:
            pass
