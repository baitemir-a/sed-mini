import { loadEnv, defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const { API_TARGET = "http://127.0.0.1:3001" } = loadEnv(mode, process.cwd(), "API_");
  const proxy = {
    "/api/": {
      target: API_TARGET,
      changeOrigin: true,
      rewrite: (path: string) => path.slice("/api".length),
    },
  };

  return {
    plugins: [react()],
    server: { proxy, strictPort: true },
    preview: { proxy, strictPort: true },
  };
});
