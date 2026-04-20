# Voice Agent (OpenAI Agent SDK)

A provider‑agnostic, experimental realtime voice agent framework for local LLM pipe-line, OpenAI, Google, and xAI

This repo explores how a browser‑based voice UI, a websocket session bridge, and a flexible runtime layer can adapt seamlessly across cloud and local realtime models. It also includes an early‑stage local STT → LLM → TTS pipeline aimed at achieving low‑latency, multi‑agent conversational behavior. While cloud providers like OpenAI, Google, and Grok routinely deliver 200–500 ms latencies, replicating that locally remains experimental and typically requires 24 GB+ GPU memory for multi‑user workloads.

---

## Why this repo exists

The objective of this project is to build an **integrated realtime voice bot** that is:

- **Model agnostic** (swap model IDs without rewriting app flow)
- **Provider agnostic** (OpenAI cloud, local self-hosted realtime, future Google and Grok)
- **UI-first for voice** with clear session/event visibility
- **Practical for experimentation** with low ceremony setup

> ⚠️ **Project status: Experimental**  
> This repo is in active development and intentionally optimized for fast iteration.

## Current test coverage (what works today)

This repo and agent are currently built and validated for:

1. **Local OpenAI-compatible realtime server** using a custom **STT → Thinker → TTS** pipeline
2. **OpenAI cloud realtime model** (tested with realtime-1.5)

Local realtime server repository: [realtime-voice-server](https://github.com/jitendraparande/realtime-voice-server), use this repo for local real-time setup, check ReadMe.md for setup details

---

## Runtime compatibility

- **Node.js:** `>=22` (required; aligned to `package.json` engines)
- **SDK baseline in this repo:**
	- `@openai/agents` `^0.8.3`
	- `@openai/agents-realtime` `^0.8.3`

## Provider strategy (agnostic by design)

Provider selection is controlled through (see `.env.example`) make your own .env:

- `local` - [realtime-voice-server](https://github.com/jitendraparande/realtime-voice-server)
- `openai`
- `google` *(planned/future release)*
- `grok` *(planned/future release)*

### Current status

At this stage, **OpenAI cloud** and **Local realtime** are tested paths. Focus is more on to build local real-time compatibility, `google` and `grok` are scaffolded in config and environment shape, and currently fall back to local until full compatibility is released.

---

## UI overview (`public/index.html`) — high level

The current UI is intentionally compact and voice-oriented:

1. **Voice Bot workspace** with a running conversation panel
2. **Start/Stop realtime session control** with connection-state-aware behavior
3. **Live transcript stream** (user and assistant entries)
4. **Session settings panel** for instructions, modalities, audio format, and VAD controls
5. **Provider/voice awareness** surfaced in the UI to reduce ambiguity during testing
6. **Realtime Event Logs** with timestamped SDK/session activity for debugging
7. **Expandable VAD tuning section** (threshold, prefix padding, silence duration)

### UI screenshot

![UI Screenshot](./img/ui-overview.png)

---

## Mode roadmap

This UI framework is currently focused on **Voice** interaction flow.

Planned upcoming releases include:

- **Text-only** real-time sessions
- **Audio + Text + Image** in a single session flow
- Full provider compatibility for **Google** and **Grok** realtime backends

---

## Architecture at a glance

- `src/voiceAgent.ts` — app bootstrap, HTTP + websocket server startup
- `src/app.ts` — Express app wiring and static hosting
- `src/services/openaiagent.ts` — OpenAI Agent SDK realtime session wrapper
- `src/services/user-handler.ts` — browser websocket session lifecycle + event bridge
- `src/config/env.ts` — provider-aware config resolution and startup validation
- `public/index.html` + `public/index.js` — browser UI and session/event handling

### Architecture diagram 

![Architecture Diagram](./img/architecture-diagram.png)

---

## Quick start

### 1) Install dependencies

```bash
npm install
```

### 2) Configure environment

```bash
cp .env.example .env
```

Then edit `.env`:

- set `REALTIME_PROVIDER` to `openai` or `local`
- for `openai`, provide `OPENAI_API_KEY`
- for `local`, point `LOCAL_REALTIME_WS_URL` to your local realtime server

### 3) Build and run

```bash
npm run typecheck
npm run build
npm start
```

Open: `http://localhost:3100`

---

## Scripts

- `npm run dev` — development mode with auto-restart (`ts-node-dev`)
- `npm run typecheck` — TypeScript checks without emitting files
- `npm run build` — compile to `dist/`
- `npm start` — run compiled server (`dist/voiceAgent.js`)

---

## Known limitations (current stage)

- Experimental codebase; API/event shape may evolve
- Google/Grok are defined in env schema but not fully enabled yet
- Tooling/handoffs are wired, but tool catalog is intentionally minimal in current runtime config

---

## Contributing

Issues, suggestions, and focused PRs are welcome.  
If you are integrating a new provider or event contract, keep runtime handlers and message types in sync.

---

## License

MIT — see `LICENSE`.
