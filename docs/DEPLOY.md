# From local demo to a hosted submission

The workspace is local. No remote repository, public URL, hosting account or paid resource was created. The brief asks for a new public GitHub repository and a reachable MCP service before submission.

## Check the local build

Use Node 26, npm and the original JSON folder. From the project root run `npm ci`, `npm run build`, `npm test`, `npm run eval` and `npm run demo`. The optional `npm run browser` uses installed Chrome. Review the offline report and update README timing if you replace the recorded run. Gemini is opt-in and is unnecessary for this checklist.

## Publish when ready

Create a new public repository after the brief unlocks. Review the event rules for redistribution of dataset files. The application needs restaurants.json and dishes.json. Evaluations and tests also use intents.json. Keep the exact directory name. If the organizer requires data to stay private, mount the files separately and document the supplied download step.

Use a clean Git repository and review `git status --short` and `git diff --cached --stat` before the first commit. Include the source, README, architecture, docs, package lock, tsconfig, Docker files, HTML, tests, scripts and measured results. Keep database files, personal credentials, model keys, screenshots with account information, build products and dependency directories out of version control. The sample environment file contains no secrets. Connect the new repository as origin and push the reviewed commit to main. No Git operation is needed to run locally.

## Single-instance hosting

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
| DB_PATH | Writable persistent path such as `/app/data/twiggy.sqlite`. Mount the containing directory for WAL files too |
| PLANNER | `local` for reproducibility. Set `gemini` only after adding provider credentials and limits |
| GEMINI_API_KEY | Server secret manager only, never in Vite variables or source |
| GEMINI_MODEL | Optional override for `gemini-3.1-flash-lite` |

Use a single instance. Ephemeral storage loses accounts and carts. Multiple replicas would also split the in-process chat state. Proxy `Authorization` and POST bodies unchanged, disable buffering for event streams and allow at least 90 seconds for tracking. Keep loopback access on the same application port so Genie's MCP client can call the service. Configure a rate limit at the edge for auth, evaluation accounts and chat, with enough room for the evaluator. Avoid showing tokens in logs. Do not enable publicly accessible paid inference without spending limits. Use synthetic data for this exercise.

Grok Build sets `PORT` and `CURSOR_APP_ID`. The process then binds `0.0.0.0`, stores SQLite under `/tmp/twiggy/` unless `DB_PATH` is set, and accepts browser calls whose `Sec-Fetch-Site` is `same-origin` because the public Origin is not known at boot. Disk on that host is ephemeral, so accounts and carts reset when the server restarts. Keep `PLANNER=local` unless a Gemini key is bound as a secret.

## Verify after publishing

1. GET `/health` should report `ok` and the intended planner. Open the HTTPS page and create a new account.
2. Request a test token with the README example against the public origin. Use Inspector with the same bearer. Check eight tool schemas and try D0001, D0002 and D0010 for a Bengaluru vegetarian who excludes peanuts.
3. Ask for a preview, change the quantity and verify the old ID fails. Get a new preview, approve it and check that repeating the same ID fails. Confirm a different user's token cannot track that order.
4. Open the live page, try a clarification and a multi-turn edit, verify the cart and tool trace, and wait for status updates. Restart the service to check that orders persist.
5. Put the actual web and MCP URLs into the README and the contest submission. Record which planner the live deployment uses. Never paste an API key or a permanent user credential into submission fields.
