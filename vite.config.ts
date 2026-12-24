import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { handleAiRequest } from "./server/ai";
import { handleGoogleCalendarRequest } from "./server/google-calendar";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), ['VITE_', 'AI_', 'GEMINI_', 'SUPABASE_', 'GOOGLE_']);
  const installPublicPages = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use((req, _res, next) => {
      if (req.url && (req.method === 'GET' || req.method === 'HEAD')) req.url = req.url.replace(/^\/(privacy|terms)\/?(?=\?|$)/, '/$1/index.html');
      next();
    });
  };
  const installAiApi = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/api/google-calendar/callback', (req, res) => { void handleGoogleCalendarRequest(req, res, serverEnv, true); });
    server.middlewares.use('/api/google-calendar', (req, res) => { void handleGoogleCalendarRequest(req, res, serverEnv); });
    server.middlewares.use('/api/ai-chat', (req, res) => { void handleAiRequest(req, res, serverEnv); });
    server.middlewares.use('/api', (_req, res) => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Không tìm thấy API.', code: 'NOT_FOUND' }));
    });
  };
  return {
    server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
    preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
    plugins: [react(), tailwindcss(), viteSingleFile(), {
      name: 'lifeos-public-pages',
      configureServer: installPublicPages,
      configurePreviewServer: installPublicPages,
    }, {
      name: 'lifeos-ai-api',
      configureServer: installAiApi,
      configurePreviewServer: installAiApi,
    }],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
  };
});
