import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { executeMatlab, getMatlabInfo, launchMatlabDesktopGUI } from "./lib/matlabBridge";
import { analyzeWithOllama, getOllamaStatus } from "./lib/ollamaBridge";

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

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/ollama/status" && request.method === "GET") {
        return Response.json(await getOllamaStatus());
      }
      if (url.pathname === "/api/ollama/analyze" && request.method === "POST") {
        try {
          return Response.json(await analyzeWithOllama(await request.json()));
        } catch (error) {
          return Response.json(
            { error: error instanceof Error ? error.message : String(error) },
            { status: 503 },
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
