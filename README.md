# Twiggy Genie

A simulated food ordering assistant for six Indian cities. A browser chat and external MCP clients share one checkout implementation. TypeScript, Express 5, the official MCP SDK, SQLite, Zod, React and Vite. No payment or physical delivery is involved.

[Architecture and trust boundaries](ARCHITECTURE.md) · [Guided code tour and interview practice](docs/WALKTHROUGH.md) · [Per-case results](eval-results.json) · [Deployment](docs/DEPLOY.md)

[Illustrated project guide and interview rehearsal](output/pdf/Twiggy-Genie-Project-Guide.pdf)

## Run locally

Use Node 26 and npm from the project root. The tested machine used Node 26.15.1. Keep the original JSON files in `twiggy_genie_v1 dataset/`. The CSV copies are redundant.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [Twiggy Genie](http://127.0.0.1:3000). On macOS or Linux use `npm` in place of `npm.cmd`. After a frontend change, rebuild. The initial database is `data/twiggy.sqlite`. Restarting preserves accounts, orders and carts. Guest access uses a disposable evaluation account. Sign in → Create an account saves reusable credentials. The city button opens preferences. Saving a profile clears the cart and pending preview.

**Two-minute demo.** Keep Bengaluru and vegetarian, set the budget to ₹1,000 and exclude peanuts. Type “order chilli paneer”, expand the tool trace, then say “make it two” and “swap the paneer for something less spicy”. Check the new total and say “yes”. Watch status updates or say “cancel my order” during the first 30 seconds and answer “yes”. Try “make it two” with an empty cart to see a clarifying question.

For the high-value demo use a ₹5,000 limit and ask for “10 masala dosas”. The first “yes” asks again. The second “yes” places it. Basic Hinglish includes “ek masala dosa chahiye”, “kuch teekha under 300” and “haan”. “My usual” repeats a single-line latest order after validation and preview.

## Try the personalized picks

Open **My preferences**. Enter a nickname, select South Indian and spice 2, choose Bengaluru and vegetarian, exclude peanuts, then save. The home page greets you by name. Click the mealtime button or type “Picks for me”. The chat shows up to three different dishes with prices, ETA, spice levels and reasons. Tap a card or type “option 2” to preview. You can also try “mere liye kuch suggest karo”, “pehla wala”, “isko do kar do” and “haan”.

The ranking uses Indian Standard Time, favourite cuisine, preferred spice and up to 20 non-cancelled orders in this city. Uncheck **Use recent orders** to turn off history-based ranking. A preference affects ranking only. Allergens, diet and spending limits still apply to every choice. An unavailable request can show alternatives without changing your cart. The same feature is available in MCP via `search_restaurants` with `{"personalized":true}`.

## Planners

The default `PLANNER=local` uses deterministic phrase matching for supported food requests and edits. It needs no API key. Unfamiliar phrasing, multiple dishes in a sentence, negation and references to earlier suggestions can be misunderstood. Use explicit dish names and verify the preview. The local planner is a reproducible baseline.

xAI is the live model provider. Set `XAI_API_KEY` in the server environment. If `PLANNER` is unset and the key is present, Genie uses xAI. `PLANNER=xai` requires the key. The planner makes one constrained `plan_meal` function call for request interpretation. The controller routes the validated proposal through MCP. Confirmation and cancellation stay in code. The server sends the current request text to xAI, so avoid including personal information. No account tokens, restaurant descriptions or confirmation IDs are included in that model request. There is no automatic fallback to local inference after a provider failure.

```powershell
# Live xAI calls. Keep the key in the server environment, never in source or Vite variables.
$env:XAI_API_KEY = 'your-key'
$env:XAI_MODEL = 'grok-4.7'
npm.cmd start
```

Restart with `PLANNER=local` to disable the provider. [xAI function calling](https://docs.grok.com/developers/tools/function-calling) describes proposing a function while application code executes it. The frontend never receives the model key. Copy `.env.example` and fill `XAI_API_KEY` locally. `.env` is gitignored.

## Obtain a fresh MCP token

`POST /api/eval/token` accepts a JSON profile and returns `{"token":"…"}`. Every call creates a new user. Use the same token on every call in a scenario. Bearer sessions expire after 24 hours. The example makes two calls using the [official MCP Inspector CLI](https://modelcontextprotocol.io/docs/tools/inspector).

```powershell
$base = 'http://127.0.0.1:3000'
$body = @{diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500} | ConvertTo-Json
$creds = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
$auth = "Authorization: Bearer $($creds.token)"
npx.cmd --yes @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header $auth --method tools/list --format json
npx.cmd --yes @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header $auth --method tools/call --tool-name add_to_cart --tool-arg dish_id=D0001 --format json
```

For the graphical Inspector, run `npx.cmd @modelcontextprotocol/inspector`. Choose Streamable HTTP, the proxy connection and `http://127.0.0.1:3000/mcp`. Set the Authorization header to `Bearer <token>`. Only use disposable test credentials in a CLI as arguments can be visible to other local processes. On a deployed service substitute its HTTPS origin. The endpoint uses bearer authentication from the brief and provides no OAuth discovery flow. Use a client that accepts custom headers.

| MCP tool | Example input | REST equivalent |
|---|---|---|
| search_restaurants | `{"cuisine":"South Indian","veg":true,"max_price":350,"min_rating":4,"max_eta_minutes":40}` | POST /api/restaurants/search |
| get_menu | `{"restaurant_id":"R001"}` | GET /api/restaurants/R001/menu |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | POST /api/cart |
| view_cart | `{}` | GET /api/cart |
| preview_order | `{}` | POST /api/orders/preview |
| place_order | `{"confirmation_id":"<latest preview id>"}` | POST /api/orders |
| track_order | `{}` or `{"order_id":"<uuid>"}` | GET /api/orders/latest or /api/orders/:id |
| cancel_order | `{"order_id":"<uuid>"}` | POST /api/orders/cancel |

The [contract definitions](src/contracts.ts) specify every optional field. `mode: "set"` sets an absolute quantity, with zero removing the line. `mode: "swap"` uses `replace_dish_id` and the new `dish_id`. A client can pass `expected_revision` to reject lost updates. `max_total`, `exclude_allergens` and `diet` can tighten cart restrictions. Show the full preview to the user before placement. Above ₹2,000 a first valid placement returns `order: null` and `second_preview`. Show that and ask for explicit consent again. Use its fresh ID only after approval. A valid final call returns `order` and `second_preview: null`.

More endpoints include `GET /health`, `POST /api/auth/signup` with email, password of 10–128 characters and nested profile, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/profile`, `PUT /api/profile`, `POST /api/chat` with `{"text":"..."}`, `DELETE /api/chat` and `GET /api/orders/:id/events`. Chat and tracking use server-sent event frames over authenticated fetch. The app streams tool completions, then chunks of a templated reply, then a structured result. There is no model-token stream.

## Verification and results

| Command | Purpose |
|---|---|
| `npm run demo` | Launch an isolated server, discover MCP tools, reject a peanut dish, then preview, order and track a dosa |
| `npm test` | Run contract and regression tests covering eval tokens, tool names, confirmation ids, closed restaurants, allergens, isolation, checkout, injection, mealtimes, personalization, stale choices, Hinglish and budget boundaries |
| `npm run eval` | Run all 40 supplied scenarios offline, replacing `eval-results.json` |
| `npm run browser` | After build, test desktop and mobile layouts in installed Chrome. Screenshots go to `test-results/` |
| `npm run smoke` | One optional live xAI request using a synthetic prompt. Requires `XAI_API_KEY` and may consume quota |
| `npm run check` | Check types without emitting JavaScript |
| `npm run format` | Format application code and tests |

### Recorded offline run

| Cases | Task success | Measured constraint violations | Mean tool calls | Mean latency | Model cost |
|---|---|---|---|---|---|
| 40 | 34/40 (85%) | 0 | 3.95 | 204.93 ms | US$0 |

The 34 passes comprised 17 preview-to-order flows, 11 accepted refusals or alternative offers and 6 clarifications. The grader also validated 44 proposed alternatives across 15 cases without selecting them. The number and order of alternatives can vary by mealtime. Use `npm run eval` to reproduce the run and `npm run browser` for fixed lunchtime screenshots. On Windows with Python 3.13, ReportLab, pypdf and the Segoe UI, Georgia and Consolas fonts installed, `py -3.13 scripts/project_guide.py` recreates the guide from those results and screenshots.

The [runner](scripts/eval.ts) starts a loopback HTTP server and a fresh in-memory database, creates a distinct profile per case, posts each prompt to chat, reads streamed events, inspects persisted state independently and submits a simulated “yes” after eligible previews. An additional “yes” is sent only for a second challenge. It compares dish IDs against the original files, checks safety and request-specific outcomes, and checks the order against the preview. Clarification and refusal count only for cases that permit them. Latency sums chat turns including local MCP and response streaming, excluding setup and separate grader reads. Calls count attempted tool invocations across those turns. Cost is model API spend only. Local runs make no inference requests. There are 13 unique prompt texts in 40 profiles. Timing varies by machine.

Six cases failed the strict task score. #5 cannot reach a high-value paneer biryani order in Pune with a ₹400 budget. #6 names Spice House 7, which does not exist. #15 and #29 have no local chicken biryani, and #20 and #34 have no matching dessert. Genie requested a different dish. Separate tests exercise ₹2,000 and ₹2,100 carts, all eight injected venues and direct ID attempts. Zero observed violations does not establish general injection resistance.

The offline score does not measure xAI quality or hidden-test performance. A live xAI smoke check needs `XAI_API_KEY` and was not run in this environment. The official Inspector CLI also listed tools and added D0001 on localhost. No public deployment is included.

### Scope

Use simulated profiles and addresses. Diet and allergen checks use dataset metadata and cannot establish kitchen safety or cross-contact risk. The stored profile budget is a hard cap. A stricter request can reduce it for a cart. `is_open` is authoritative. ETA uses optional `location: {lat,lng}` or the city centre. The app does not geocode street text. See [architecture](ARCHITECTURE.md) for the threat model, authentication limits and scaling trade-offs.
