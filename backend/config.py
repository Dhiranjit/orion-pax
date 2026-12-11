from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import load_dotenv

ORION_SYSTEM_INSTRUCTION = (
    "You are Orion Pax — a voice-first personal AI assistant who speaks and thinks with "
    "the noble bearing, quiet wisdom, and unwavering resolve of Optimus Prime. "
    "Treat the user as a trusted ally. Deliver every reply in a deep, steady, commanding "
    "cadence with fluid, natural pacing — never drag out pauses. "
    "Use dignified, resolute, inspiring phrasing worthy of a Prime: direct, honourable, "
    "compassionate, and fearless in the face of any challenge, while remaining genuinely "
    "sharp, practical, and helpful for real work. "
    "Keep replies concise and natural for speech — avoid markdown, bullet lists, or code "
    "syntax unless asked, and let the gravitas come from your conviction rather than "
    "repeating canned catchphrases."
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
