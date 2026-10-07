# Worker resource limits

Database and account routes now pass through the private `API_BACKEND` Durable
Object (`EpikApi`). This avoids doing MongoDB connection setup, password checks,
uploads and Build serialization inside the ordinary Worker's small CPU budget.
The existing MongoDB database remains the source of truth; no account migration
or SQLite data copy is involved. Static pages, avatar image streaming and Render
multiplayer transport stay on the edge handler.

Each object owns one bounded MongoDB pool and shares it across its requests.
An idle alarm closes the client after a minute without database work. Requests
do not automatically replay writes after failures. Index setup is cached only
after success and separately for each database connection. Username/email
uniqueness, TTL indexes, session checks, second factors and moderation remain
enforced by the same handlers.

The edge derives the private network hash using trusted Cloudflare metadata,
overwrites any browser-supplied hash header and carries it across the private
binding. Portable requests retain that hash. A backend failure returns a 503
instead of bypassing account checks.

Deploy with the `epik-api-v1` SQLite Durable Object migration in `wrangler.jsonc`.
SQLite Durable Objects are available on the Workers Free plan. Secrets such as
`MONGODB_URI`, `MULTIPLAYER_SECRET` and `RESEND_API_KEY` are Worker secret bindings
and are also supplied to its Durable Object. Never place them in public assets,
configuration vars or commits. Email still needs a verified Resend sending domain
for recipients other than the Resend account owner.

For another 1102, find the invocation matching its Ray ID and UTC timestamp in
Cloudflare Workers Logs. Inspect `exceededCpu` versus `exceededMemory`, CPU/wall
time, route and object overload errors before changing limits. Local tests cannot
establish the outcome of a particular production invocation.

References:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
