import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { handleAiRequest } from "./server/ai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), ['VITE_', 'AI_', 'GEMINI_', 'SUPABASE_']);
  return {
    server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
    preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
    plugins: [react(), tailwindcss(), viteSingleFile(), {
      name: 'lifeos-ai-dev-api',
      configureServer(server) {
        server.middlewares.use('/api/ai-chat', (req, res) => { void handleAiRequest(req, res, serverEnv); });
        server.middlewares.use('/api', (_req, res) => {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Không tìm thấy API.', code: 'NOT_FOUND' }));
        });
      },
    }],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
  };
});
