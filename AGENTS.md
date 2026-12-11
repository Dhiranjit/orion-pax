# AGENTS.md

## Project Overview

**orion-pax** is a voice-first, Jarvis-style personal AI desktop assistant built around an interactive visual HUD. Rather than plain chat logs, it pairs natural voice interaction with structured, real-time visual interfaces.

- **Current Focus (Phase 1):** Polished Jarvis HUD, LLM integration, and voice interaction over a clean frontend–backend bridge.
- **Roadmap (Phase 2+):** Agentic local execution—terminal/bash commands, browser control, research, and OS integration with live visual feedback.

## Working Agreement

- **Workflow:** The user shares what they need → discuss and agree on a plan → implement → summarize what was done, which files changed, and next steps.
- **Ownership Boundaries:**
  - **AI Engine & Backend (`backend/`, `src-tauri/`):** User-led and collaborative. Always discuss architecture, trade-offs, plans, and refactors with the user before writing or modifying code.
  - **Visual HUD & Frontend (`src/`):** Agent-owned. The user provides requirements and visual inspiration; own UI architecture, visual implementation, and refactors end-to-end. Only pause if requirements are ambiguous or an action is irreversible.
- **Coding Style:** Keep initial core modules minimal—no premature error handling, dead code, placeholder stubs, no-op wrappers, or boilerplate. Keep files focused with clean separation of concerns. For the HUD, keep code lean while delivering a polished Jarvis-style visual experience.
- **Context & Docs:**
  - Treat `AGENTS.md` as the source of truth for stack, commands, and layout—don't run discovery commands for info already listed here, and keep this file updated when the stack or layout changes.
  - Maintain concise Markdown docs in `docs/` for non-trivial architectures, data flows, and design decisions.

## Tech Stack & Commands

- **Desktop Shell:** Tauri v2 (Rust, edition 2024) — `src-tauri/`
- **Visual HUD:** React 19, TypeScript, Three.js (WebGL PBR), Vite 8 (`npm`) — `src/`
- **AI Engine & Backend:** Python 3.12 (`uv`), FastAPI, `google-genai` — `backend/` (runs natively on host on `127.0.0.1:8765` for LLM, voice, and future terminal/browser/OS tools)
- **LLM & Voice:** Vertex AI Gemini Live API (`gemini-3.8-live`, `asia-south1`, native audio streaming over WebSockets)

**Commands:**

- `npm run tauri dev` — run Tauri desktop app with hot reload (`http://localhost:1420`)
- `npm run dev` — run frontend only in browser
- `npm run build` — TypeScript check (`tsc`) and Vite build
- `npm run tauri build` — build native desktop bundle
- `cd backend && uv add <pkg>` — add Python dependencies
- `cd backend && uv run main.py` — run backend entrypoint

## Directory Structure (High level overview)

```text
orion-pax/
├── AGENTS.md
├── docs/                   # Architecture and protocol docs
│   └── live-voice-architecture.md
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── public/                 # Static assets
├── src/                    # React + TypeScript visual HUD
│   ├── main.tsx
│   ├── App.tsx
│   ├── App.css
│   ├── components/         # OrbitalCore, CommandBar
│   ├── engine/             # cybertronScene, soundEngine, audioInput, audioPlayer, orionSession
│   ├── types/              # HUD & link state types
│   └── assets/
├── src-tauri/              # Tauri v2 Rust desktop shell
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/
│   └── src/
│       ├── main.rs
│       └── lib.rs
└── backend/                # Python 3.12 (uv) AI engine
    ├── pyproject.toml
    ├── .python-version
    ├── config.py           # .env settings & system prompt
    ├── live_session.py     # Vertex AI Gemini Live WebSocket bridge
    └── main.py             # FastAPI server (/health, /ws/session)
```
