# Vehicle Black Box Accident Prediction System

A telemetry dashboard and incident-analysis demo built with React, TanStack Start, TypeScript, and Three.js. It can parse CSV/JSON logs, replay telemetry, connect to a WebSocket stream, calculate rule-based risk and incident findings, compare readings with bundled CSV scenario references, and optionally request a structured explanatory review from Ollama.

## Requirements

- Node.js 24 (or a compatible recent Node.js release)
- npm
- Optional: Ollama for local LLM-assisted review
- Optional: MATLAB for local MATLAB/Simulink export and execution

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

The Ollama bridge defaults to `http://127.0.0.1:11434` and `qwen2.5-coder:7b`. Start Ollama and install the model if you want AI-assisted review. The CSV classifier is separate: it loads the bundled synthetic scenario traces in a browser worker and matches telemetry to those references. The CSV match is a resemblance score, not a calibrated crash probability; the LLM is not fine-tuned on these CSV files.

To run the sample synthetic ECU WebSocket feed in another terminal:

```sh
npm run ecu:stream
```

This feed is synthetic demo data, not a physical vehicle connection. For remote Ollama and ECU setup, see [REMOTE-SERVICES.md](REMOTE-SERVICES.md).

## Project map

- `src/routes/index.tsx` - dashboard state and page orchestration
- `src/lib/telemetry.ts`, `importLog.ts`, `incident.ts` - telemetry, import, and deterministic analysis
- `src/lib/scenarioModel.ts` and `src/workers/scenarioTrainingWorker.ts` - CSV reference model
- `src/lib/ollamaBridge.ts` and `src/server.ts` - server-side Ollama and MATLAB routes
- `src/components/blackbox/3d/` - crash scene, vehicle, obstacle, and damage simulation
- `src/data/scenarios/` - bundled source and augmented synthetic CSV traces

## Build

```sh
npm run build
```

This project is a demonstration and research prototype. Its heuristic risk scores, CSV similarity, LLM explanations, and procedural crash visualization are not safety-certified or validated for real-world driving decisions.
