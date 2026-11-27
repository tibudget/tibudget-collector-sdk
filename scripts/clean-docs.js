import { rm } from "node:fs/promises";

// Remove generated API pages so renamed or deleted symbols leave no stale files.
await rm(new URL("../docs/api/", import.meta.url), { recursive: true, force: true });
