import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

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
            let body = "";
            req.on("data", (chunk) => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
            req.on("end", async () => {
              try {
                const result = await analyzeWithOllama(JSON.parse(body));
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(result));
              } catch (err) {
                res.statusCode = 503;
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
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
