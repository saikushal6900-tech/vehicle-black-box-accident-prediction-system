import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import { isAnalysisPayload, isOllamaRateLimited, OLLAMA_MAX_BODY_BYTES } from "./src/lib/ollamaRequestGuard";

function matlabApiPlugin(): Plugin {
  return {
    name: "matlab-api-bridge",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (url.startsWith("/api/ollama")) {
          const { getOllamaStatus, analyzeWithOllama } = await import("./src/lib/ollamaBridge.ts");
          if (url.startsWith("/api/ollama/status") && req.method === "GET") {
            const status = await getOllamaStatus();
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(status));
            return;
          }
          if (url.startsWith("/api/ollama/analyze") && req.method === "POST") {
            const forwardedFor = req.headers["x-vercel-forwarded-for"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "unknown";
            const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] ?? "unknown" : forwardedFor;
            const clientKey = forwardedValue.split(",")[0]?.trim() || "unknown";
            const sendJson = (status: number, data: unknown, headers: Record<string, string> = {}) => {
              res.statusCode = status;
              res.setHeader("Content-Type", "application/json");
              res.setHeader("Cache-Control", "no-store");
              for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
              res.end(JSON.stringify(data));
            };
            if (isOllamaRateLimited(clientKey)) {
              sendJson(429, { error: "Analysis request limit reached. Please wait a minute and try again." }, { "Retry-After": "60" });
              req.resume();
              return;
            }
            if (Number(req.headers["content-length"] ?? 0) > OLLAMA_MAX_BODY_BYTES) {
              sendJson(413, { error: "Request body is too large." });
              req.resume();
              return;
            }
            const chunks: Buffer[] = [];
            let bodyBytes = 0;
            let tooLarge = false;
            req.on("data", (chunk: Buffer) => {
              if (tooLarge) return;
              bodyBytes += chunk.byteLength;
              if (bodyBytes > OLLAMA_MAX_BODY_BYTES) {
                tooLarge = true;
                chunks.length = 0;
                return;
              }
              chunks.push(chunk);
            });
            req.on("end", async () => {
              if (tooLarge) {
                sendJson(413, { error: "Request body is too large." });
                return;
              }
              try {
                const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                if (!isAnalysisPayload(body)) {
                  sendJson(400, { error: "The analysis request is missing required telemetry fields." });
                  return;
                }
                const result = await analyzeWithOllama(body as Parameters<typeof analyzeWithOllama>[0]);
                sendJson(200, result);
              } catch (err) {
                if (err instanceof SyntaxError) {
                  sendJson(400, { error: "Provide a valid JSON analysis request." });
                  return;
                }
                sendJson(503, { error: err instanceof Error ? err.message : String(err) });
              }
            });
            return;
          }
        }
        if (!url.startsWith("/api/matlab")) return next();

        const { getMatlabInfo, executeMatlab, launchMatlabDesktopGUI } =
          await import("./src/lib/matlabBridge.ts");

        if (url.startsWith("/api/matlab/status") && req.method === "GET") {
          try {
            const info = await getMatlabInfo();
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(info));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ installed: false, error: String(err) }));
          }
          return;
        }

        if (url.startsWith("/api/matlab/run") && req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body);
              const result = await executeMatlab(data);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(result));
            } catch (err) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: String(err) }));
            }
          });
          return;
        }

        if (url.startsWith("/api/matlab/launch") && req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body);
              const result = await launchMatlabDesktopGUI(data);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(result));
            } catch (err) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: String(err) }));
            }
          });
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [matlabApiPlugin()],
  nitro: {
    preset: "vercel",
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    ssr: {
      // Leaflet accesses `window` at module-evaluation time — exclude it from
      // SSR bundling so it is only ever loaded in the browser.
      noExternal: ["leaflet"],
    },
  },
});
