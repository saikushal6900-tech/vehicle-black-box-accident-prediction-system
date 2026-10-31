# Connecting the deployed site to Ollama and the ECU stream

The local setup uses Ollama at `127.0.0.1:11434` and the sample WebSocket server at `127.0.0.1:8765`. Those addresses refer to the machine running the app. A Vercel deployment needs internet-reachable service endpoints.

## Ollama

1. Run Ollama on a server that stays online, install the desired model there, and place it behind an HTTPS reverse proxy or Cloudflare Tunnel.
2. Protect that hostname with Cloudflare Access (service-token authentication) or an equivalent server-side credential check. Do not expose the Ollama port directly to the public internet.
3. In Vercel Project Settings → Environment Variables, set:
   - `OLLAMA_HOST` to the protected HTTPS origin (for example `https://ollama-api.example.com`), without `/api`.
   - `OLLAMA_MODEL` to the model installed on that server, such as `qwen2.5-coder:7b`.
   - `OLLAMA_ACCESS_CLIENT_ID` and `OLLAMA_ACCESS_CLIENT_SECRET` to the Cloudflare Access service-token values when using Cloudflare Access.
4. Redeploy so the Vercel server functions pick up the new settings. The client ID and secret are read only by the server-side Ollama bridge; never put them in a `VITE_` variable.

## ECU stream

The demo stream server is a separate Node process, not part of Vercel's serverless deployment. Run it on an always-on host with `ECU_STREAM_HOST=0.0.0.0` and `ECU_STREAM_PORT` set to the port provided by that host. Put a `wss://` WebSocket endpoint in Vercel's `VITE_ECU_STREAM_URL` build environment variable. For example:

```text
wss://ecu-demo.example.com/stream?scenario=frontal_collision
```

The site will prefill this address in the ECU stream field. `VITE_` values are visible to every site visitor: only use a public URL for synthetic demo data. Real vehicle telemetry requires an authenticated gateway that issues short-lived access credentials and restricts who can connect. Terminate TLS at the host's HTTPS/WebSocket proxy to provide `wss://`, and redeploy after changing the value.

## Local development

Keep `OLLAMA_HOST` unset (or set it to `http://127.0.0.1:11434`), start Ollama, and run `npm run ecu:stream` for the sample stream. A Vercel deployment cannot use a laptop's loopback address; the host running the site and the host running the service must be connected through reachable endpoints.

## Before opening the endpoints to the public

The app applies a per-instance limit of six Ollama analyses per minute and caps analysis JSON requests at 64 KiB. This reduces accidental and basic abusive use; it is not a shared, account-level quota across serverless instances. Add gateway-level authentication or distributed rate limiting before serving sensitive or costly model capacity publicly. Restrict Ollama to the required routes and monitor usage. The ECU simulator binds to loopback by default; only bind it to `0.0.0.0` on a remote host after configuring network access controls.
