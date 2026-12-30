# Sand recall

Recalls matching long-term memories from `sand` before a main conversation request and injects them into the outbound request messages without mutating the stored transcript.

- Runs `sand-recall-hook` (overridable via `SAND_RECALL_HOOK`) and falls back to `sand hook recall` when `sand-recall-hook` is not on `PATH`.
- Passes `{ prompt, cwd, session_id }` on stdin with a 10-second timeout, matching the CLI `sand-recall` hook contract.
- Deduplicates per user message so tool rounds and retries do not re-query `sand`, while keeping recalled memories attached to that message for subsequent requests in the worker.
- Fails open: timeouts, unreachable servers, missing binaries, and empty results never block or fail a turn.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```
