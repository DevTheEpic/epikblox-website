# Cloudflare website and Render multiplayer

The live website is https://epikblox-website.justusguy421.workers.dev.
Cloudflare serves the pages and account API, stores accounts in the existing
MongoDB database, and issues short-lived multiplayer tickets. Render runs
the Crossroads world at wss://epikblox-website.onrender.com/.

## Render configuration

- Root directory: `multiplayer-server`
- Build command: `npm ci`
- Start command: `npm start`
- Health check: `/health`
- `MULTIPLAYER_SECRET`: keep the existing shared secret (at least 32 characters).
- `WEBSITE_ORIGIN`: `https://epikblox-website.justusguy421.workers.dev`

Cloudflare must have the matching `MULTIPLAYER_SECRET`, the existing secret
`MONGODB_URI`, and `MULTIPLAYER_URL=wss://epikblox-website.onrender.com`.
Do not expose these secrets in source code or client files.

Render no longer starts the experimental native account service or builds its
website copy. `PUBLIC_ORIGIN` and Render's `MONGODB_URI` are not used by the live
multiplayer server. Existing migration files remain available in the repository,
but are not loaded by `server.js`. Browsing a Render page redirects to the same
page on the Cloudflare website. Players should log in on Cloudflare.

## Verification

Run `node --test cloudflare-multiplayer.test.js portable.test.js` to exercise
Cloudflare-issued tickets, two-player synchronization, and ticket validation.
The integration test uses temporary local identities and does not modify accounts.

The live `/health` response must report `accounts: "cloudflare"`, the Cloudflare
`website` origin, and the current player count. A logged-in Cloudflare player
should be able to open Games and join Crossroads. The same secret must be configured
on both services; do not rotate only one side.
