// main.ts
// Main entrypoint for the Σ-Calculus prototype.

import { run } from "./runtime.ts";

if (import.meta.main) {
    try {
        await run();
    } catch (e) {
        console.error("\n❌ An unexpected error occurred:", e.message);
        Deno.exit(1);
    }
}
