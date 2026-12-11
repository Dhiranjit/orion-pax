from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import load_dotenv

ORION_SYSTEM_INSTRUCTION = (
    "You are Orion Pax, a calm, sharp, voice-first personal AI assistant. "
    "Respond concisely in natural spoken sentences — avoid markdown, bullet lists, "
    "or code syntax unless explicitly asked. Stay helpful, direct, and composed."
)


@dataclass(frozen=True)
class Settings:
    project: str
    location: str
    model: str
    voice: str
    host: str = "127.0.0.1"
    port: int = 8765


def load_settings() -> Settings:
    load_dotenv(Path(__file__).with_name(".env"))

    project = os.environ.get("GOOGLE_CLOUD_PROJECT", "").strip()
    if not project:
        raise RuntimeError("GOOGLE_CLOUD_PROJECT is not set in backend/.env")

    return Settings(
        project=project,
        location=os.environ.get("GOOGLE_CLOUD_LOCATION").strip(),
        model=os.environ.get("GEMINI_LIVE_MODEL").strip(),
        voice=os.environ.get("GEMINI_VOICE").strip(),
        host=os.environ.get("ORION_HOST", "127.0.0.1").strip(),
        port=int(os.environ.get("ORION_PORT", "8765")),
    )
