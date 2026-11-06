# Direct backend candidate 111

This is an unpublished Cloudflare Durable Object port of the recovered server74 logic. It does not use a repository, GitHub Actions, git revision calls, or GitHub-hosted deployment artifacts. Accounts remain in the existing account service. The currently running Render backend is unchanged.

Run from the project root:

```
node backend/prepare.mjs
node qa/client111/backend-smoke.mjs
npx wrangler deploy --config backend/wrangler.jsonc --dry-run
```

`MULTIPLAYER_SECRET` must be configured through the deployment provider's secret mechanism to match the account service. It is not included in source. Never use the isolated fixture secret in production.

Before deploying, compare the built-in map bytes with the live/client map snapshot, integrate later server changes not contained in recovered74 (including owner-world commands), test WebSocket and HTTP transports with installed clients, and measure active-room memory/CPU/frame pacing. The isolated fixture is protocol coverage, not actual client playtesting.

The current solver is Rapier 0.19. This port does not implement the requested native Roblox physics replacement. `rapier111.mjs` changes only WASM initialization to accept a Workers-compiled module; keep the upstream package license.

The worker-first asset setting prevents the bundled server map assets being exposed by a static fallback. Only the listed API paths reach the room service. The source retains signed-ticket expiry, consumed-ticket handling, account version and ban checks, server cooldown/damage validation, room admission and bounded HTTP queues. Join retry checks signature/expiry again while returning the same existing session.
