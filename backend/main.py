from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from google import genai
import uvicorn

from config import load_settings
from live_session import bridge_live_session

settings = load_settings()
client = genai.Client(
    vertexai=True,
    project=settings.project,
    location=settings.location,
)

app = FastAPI(title="Orion Pax Live Backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "tauri://localhost",
        "https://tauri.localhost",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {
        "status": "ok",
        "model": settings.model,
        "location": settings.location,
        "voice": settings.voice,
    }


@app.websocket("/ws/session")
async def ws_session(websocket: WebSocket) -> None:
    await websocket.accept()
    await bridge_live_session(websocket, client, settings)


if __name__ == "__main__":
    uvicorn.run(app, host=settings.host, port=settings.port)
