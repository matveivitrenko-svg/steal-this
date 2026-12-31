import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Dev-сервер Vite проксирует API на тот же порт, который указан в .env (PORT).
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.PORT || '8787';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: `http://localhost:${apiPort}`, changeOrigin: false },
        '/uploads': { target: `http://localhost:${apiPort}`, changeOrigin: false },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Route-level lazy imports otherwise emit dozens of tiny shared icon
            // chunks (measured at ~11.5 KB total). Keep one small icon chunk to
            // avoid request overhead without pulling page code into the entry.
            groups: [
              {
                name: 'lucide-icons',
                test: /node_modules[\\/]lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/,
                minSize: 1024,
                entriesAware: false,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
  };
});
