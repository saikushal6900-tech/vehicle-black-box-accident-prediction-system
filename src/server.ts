import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { executeMatlab, getMatlabInfo, launchMatlabDesktopGUI } from "./lib/matlabBridge";
import { analyzeWithOllama, getOllamaStatus } from "./lib/ollamaBridge";
import { isAnalysisPayload, isOllamaRateLimited, OLLAMA_MAX_BODY_BYTES } from "./lib/ollamaRequestGuard";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

async function readLimitedJson(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > OLLAMA_MAX_BODY_BYTES) throw new Error("Request body is too large.");
  if (!request.body) throw new Error("A JSON request body is required.");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > OLLAMA_MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error("Request body is too large.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/ollama/status" && request.method === "GET") {
        return Response.json(await getOllamaStatus());
      }
      if (url.pathname === "/api/ollama/analyze" && request.method === "POST") {
        const forwardedFor = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "unknown";
        const clientKey = forwardedFor.split(",")[0]?.trim() || "unknown";
        if (isOllamaRateLimited(clientKey)) {
          return Response.json(
            { error: "Analysis request limit reached. Please wait a minute and try again." },
            { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } },
          );
        }
        try {
          const body = await readLimitedJson(request);
          if (!isAnalysisPayload(body)) {
            return Response.json({ error: "The analysis request is missing required telemetry fields." }, { status: 400 });
          }
          const result = await analyzeWithOllama(body as Parameters<typeof analyzeWithOllama>[0]);
          return Response.json(result, { headers: { "cache-control": "no-store" } });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message === "Request body is too large.") {
            return Response.json({ error: message }, { status: 413, headers: { "cache-control": "no-store" } });
          }
          if (error instanceof SyntaxError || message === "A JSON request body is required.") {
            return Response.json({ error: "Provide a valid JSON analysis request." }, { status: 400 });
          }
          return Response.json(
            { error: message },
            { status: 503, headers: { "cache-control": "no-store" } },
          );
        }
      }
      if (url.pathname.startsWith("/api/matlab")) {
        if (url.pathname === "/api/matlab/status" && request.method === "GET") {
          const info = await getMatlabInfo();
          return new Response(JSON.stringify(info), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/api/matlab/run" && request.method === "POST") {
          const body = await request.json();
          const result = await executeMatlab(body);
          return new Response(JSON.stringify(result), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/api/matlab/launch" && request.method === "POST") {
          const body = await request.json();
          const result = await launchMatlabDesktopGUI(body);
          return new Response(JSON.stringify(result), {
            headers: { "content-type": "application/json" },
          });
        }
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
