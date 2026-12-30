import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { config } from "@chat-agent/config";

export default defineConfig({
  server: {
    host: config.web.host,
    port: config.web.port,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL("../../", import.meta.url)), fileURLToPath(new URL("../../../../packages/", import.meta.url))],
      deny: [".env", ".env.*", "**/.git/**", "**/data/**", "**/.data/**", "**/*.{crt,pem}"] },
    proxy: { "/api": config.server.url },
  },
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
