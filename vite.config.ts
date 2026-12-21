import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { decide, type DecideRequest } from "./server/decide";

// Dev/preview server endpoint so /api/decide works locally exactly like production.
function decideApi(): Plugin {
  const mount = (server: { middlewares: { use: (fn: (req: never, res: never, next: () => void) => void) => void } }) => {
    server.middlewares.use((req: never, res: never, next: () => void) => {
      const r = req as unknown as { url?: string; method?: string; on: (e: string, cb: (c?: Buffer) => void) => void };
      const w = res as unknown as {
        statusCode: number;
        setHeader: (k: string, v: string) => void;
        end: (s: string) => void;
      };
      if (r.url !== "/api/decide" || r.method !== "POST") return next();
      let raw = "";
      r.on("data", (c) => (raw += c?.toString() ?? ""));
      r.on("end", () => {
        void (async () => {
          try {
            const body = JSON.parse(raw) as DecideRequest;
            const result = await decide(body, process.env.GEMINI_API_KEY);
            w.statusCode = 200;
            w.setHeader("Content-Type", "application/json");
            w.end(JSON.stringify(result));
          } catch {
            w.statusCode = 400;
            w.end(JSON.stringify({ error: "bad request" }));
          }
        })();
      });
    });
  };
  return {
    name: "starfall-decide-api",
    configureServer: mount as never,
    configurePreviewServer: mount as never,
  };
}

// Inject the built boot-loader entry into index.html before the app
// bundle (Vite only auto-references the html entry's own script).
function bootLoaderTag(): Plugin {
  return {
    name: "starfall-boot-loader-tag",
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html; // dev: /src/boot-loader.ts tag already there
      const boot = Object.keys(ctx.bundle).find(
        (f) => /^assets\/boot-[^/]+\.js$/.test(f),
      );
      if (!boot) return html;
      return html.replace(
        /(<script type="module"[^>]*src="\/assets\/main-[^"]+"><\/script>)/,
        `<script type="module" crossorigin src="/${boot}"></script>$1`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), decideApi(), bootLoaderTag()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  // Two entries: the tiny boot-loader (kicks off the Three.js WebGL2
  // loader chunk in parallel, never blocks the app) + the app itself.
  build: { chunkSizeWarningLimit: 900, rollupOptions: { input: { main: "index.html", boot: "src/boot-loader.ts" }, output: { manualChunks: { react: ["react", "react-dom"], motion: ["framer-motion"] } } } },
});
