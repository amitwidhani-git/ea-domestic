import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    // Mirror tsconfig "paths": {"@/*": ["./*"]}
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  // tsconfig has "jsx": "preserve" for Next.js; component tests need the JSX compiled.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
