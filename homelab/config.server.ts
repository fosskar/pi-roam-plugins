// Server-only paths (Node APIs): kept out of `config.ts` so the web facet stays browser-safe.
import { homedir } from "node:os";
import { join } from "node:path";

/** The flake checkout the inventory is read from, and the folder investigations work in. */
export const NIXFILES = process.env.HOMELAB_NIXFILES ?? join(homedir(), "Projects", "nixfiles");
