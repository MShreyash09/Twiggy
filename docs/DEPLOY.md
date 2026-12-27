# From local demo to a hosted submission

The live site is [https://twiggy-genie.apps.grok.bot](https://twiggy-genie.apps.grok.bot). The brief asks for a public GitHub repository and a reachable MCP service.

## Check the local build

Use Node 26, npm and the original JSON folder. From the project root run `npm ci`, `npm run build`, `npm test`, `npm run eval` and `npm run demo`. The optional `npm run browser` uses installed Chrome. Review the offline report and update README timing if you replace the recorded run. xAI is opt-in through `XAI_API_KEY` and is unnecessary for this checklist.

## Publish when ready

Create a new public repository after the brief unlocks. Review the event rules for redistribution of dataset files. The application needs restaurants.json and dishes.json. Evaluations and tests also use intents.json. Keep the exact directory name. If the organizer requires data to stay private, mount the files separately and document the supplied download step.

Use a clean Git repository and review `git status --short` and `git diff --cached --stat` before the first commit. Include the source, README, architecture, docs, package lock, tsconfig, Docker files, HTML, tests, scripts and measured results. Keep database files, personal credentials, model keys, screenshots with account information, build products and dependency directories out of version control. The sample environment file contains no secrets. Connect the new repository as origin and push the reviewed commit to main. No Git operation is needed to run locally.

## Grok Build or Vercel-style hosting

The host serves `dist/` as static files and runs no persistent process. `vercel.json` sends `/api/*`, `/mcp` and `/health` to `api/index.js`, which loads the compiled Express app from `src/serverless.ts`. Without those rewrites the page loads but every backend call gets the host's plain-text 404.

`cursor-app.json` requests a Postgres database and the host sets `DATABASE_URL`. `npm run build` ends with `src/migrate.ts`, which applies new files in `migrations/` once and seeds the catalog. Never edit a migration that has been published. Accounts, carts, orders, pending approvals and the per-chat lock are stored in Postgres, so requests can reach different instances. The host hides the public address, so browser calls are accepted by `Sec-Fetch-Site`. The auth rate limit is counted per instance.

## Single-server hosting

Use a web service with a persistent writable disk, HTTPS termination and support for long-running HTTP requests. Set the project root as its working directory. Choose one of these build paths.

- **Node service** — install dev dependencies for this setup. Build with `npm ci --include=dev && npm run build` and start with `npm start`. The build emits the Vite UI into `dist/` and compiled server JavaScript into `build/`.
- **Container** — build the included Dockerfile. It compiles TypeScript to JavaScript and removes development packages from the runtime installation. Its application user needs write access to `/app/data`. A local Docker check, on a machine with Docker installed, is shown below.

```sh
docker build -t twiggy-genie .
docker run --rm -p 127.0.0.1:3000:3000 -v twiggy-data:/app/data twiggy-genie
```

Free port 3000 first or use a different mapping and set PUBLIC_ORIGIN to the browser origin. The compiled JS path was checked locally. The container build itself still needs a Docker-capable host.

| Environment | Value |
|---|---|
| HOST | `0.0.0.0` inside the hosted service. Keep the local default on your laptop |
| PORT | The platform's assigned port, default 3000 |
| PUBLIC_ORIGIN | Exact HTTPS origin, e.g. `https://your-app.example` without a trailing slash |
| DB_PATH | Writable persistent directory for the embedded PGlite database, such as `/app/data/twiggy`. Ignored when `DATABASE_URL` is set |
| DATABASE_URL | Optional Postgres connection string, kept in the server's secret manager. Run `npm run build` with it set to migrate and seed |
| PLANNER | `local` keeps xAI off. Otherwise an `XAI_API_KEY` turns it on. A missing key falls back to the local planner |
| XAI_API_KEY | Server secret manager only, never in Vite variables or source |
| XAI_MODEL | Optional override for `grok-4.7` |
| XAI_DAILY_LIMIT | xAI calls allowed per day across all users, default 1000 |
| XAI_USER_HOURLY_LIMIT | xAI calls allowed per user per hour, default 40 |
| EVAL_TOKEN_IP_LIMIT | Evaluation tokens allowed per IP per hour, default 300 |
| CHAT_IP_LIMIT | Chat messages allowed per IP per hour, default 1200 |

Use a single instance with PGlite, on persistent storage. Several instances need `DATABASE_URL`. Proxy `Authorization` and POST bodies unchanged, disable buffering for event streams and allow at least 90 seconds for tracking. Keep loopback access on the same application port so Genie's MCP client can call the service. Configure a rate limit at the edge for auth, evaluation accounts and chat, with enough room for the evaluator. Avoid showing tokens in logs. Do not enable publicly accessible paid inference without spending limits. Use synthetic data for this exercise.

## Verify after publishing

Run `npm run live -- https://your-app.example` first. It creates accounts, logs in, lists the MCP tools and places a simulated order against the public URL. Ordering needs an open restaurant.

1. GET `/health` should report `ok` and the intended planner. Open the HTTPS page and create a new account.
2. Request a test token with the README example against the public origin. Use Inspector with the same bearer. Check eight tool schemas and try D0001, D0002 and D0010 for a Bengaluru vegetarian who excludes peanuts.
3. Ask for a preview, change the quantity and verify the old ID fails. Get a new preview, approve it and check that repeating the same ID fails. Confirm a different user's token cannot track that order.
4. Open the live page, try a clarification and a multi-turn edit, verify the cart and tool trace, and wait for status updates. Restart the service to check that orders persist.
5. Put the actual web and MCP URLs into the README and the contest submission. Record which planner the live deployment uses. Never paste an API key or a permanent user credential into submission fields.
