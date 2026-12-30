import { defineConfig } from "vitest/config";

// The first run compiles the Rust part, and SQLite with it.
export default defineConfig({ test: { hookTimeout: 600_000 } });
