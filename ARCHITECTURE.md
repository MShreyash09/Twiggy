# How Twiggy Genie works

The three components run in one Node process, either a local server or a serverless function on the published host. The web agent is a real HTTP MCP client. It goes through the same protocol as Inspector. The MCP server and REST routes call the same in-process commerce functions. This keeps the policy in one place and avoids a separate internal REST hop.

```mermaid
flowchart LR
    V[React] -->|POST chat| A[Genie controller]
    A -->|interpret and phrase| P[Local or xAI planner]
    A --> C[Official SDK client]
    C -->|HTTP bearer| M[MCP at /mcp]
    X[Inspector] -->|HTTP bearer| M
    V -->|profile and cart| R[Express REST]
    M --> D[Commerce operations]
    R --> D
    D --> K[Catalog and checkout]
    K --> G[Policy functions]
    K --> S[(Postgres / PGlite)]
    S --> T[Status simulator]
    T -->|SSE| V
```

## Reading the project

| Entry point | Responsibility and reason to change |
|---|---|
| [main.ts](src/main.ts) | Process settings, database location and optional model selection |
| [app.ts](src/app.ts) | Creates dependencies, Express routes, authentication middleware, SSE and chat sessions |
| [contracts.ts](src/contracts.ts) | Shared runtime Zod schemas and derived TypeScript types |
| [infra/store.ts](src/infra/store.ts) | Database initialization, seed and transaction helper |
| [infra/auth.ts](src/infra/auth.ts) | Credentials, opaque sessions and profile updates |
| [domain/catalog.ts](src/domain/catalog.ts) | City, cuisine, price, diet, rating, ETA and spice matching |
| [domain/taste.ts](src/domain/taste.ts), [agent/picks.ts](src/agent/picks.ts) | Explainable ranking and short-lived numbered choices |
| [domain/policy.ts](src/domain/policy.ts) | Eligibility, caps, error codes and travel calculation |
| [domain/checkout.ts](src/domain/checkout.ts) | Atomic edits, cart restrictions, confirmation stages, snapshots and time-derived order state |
| [commerce.ts](src/commerce.ts) | Dispatch table shared by MCP and REST |
| [mcp/server.ts](src/mcp/server.ts) | Converts each typed operation to an MCP tool and maps policy errors |
| [mcp/client.ts](src/mcp/client.ts) | Talks to the HTTP server and validates structured results |
| [agent/planner.ts](src/agent/planner.ts), [agent/xai.ts](src/agent/xai.ts) | Interchangeable request interpreters. xAI also writes an opening line, checked by [wording.ts](src/agent/wording.ts), and [guarded.ts](src/agent/guarded.ts) falls back to the local planner |
| [agent/genie.ts](src/agent/genie.ts) | Conversation decisions, sequencing and approval handling |
| [web](web) | React chat, trace, live cart, profile form and order stream |
| [scripts](scripts), [tests](tests) | Scenario grader, smoke test, browser exercise, CLI demo and regression suite |

## Storage and isolation

- `restaurants` contains allowlisted restaurant fields and a city column. `dishes` references a restaurant. Each row stores validated catalog attributes as JSON. Startup uses `INSERT OR IGNORE` to preserve existing records. A changed source dataset requires an explicit migration or a fresh DB path.
- `users` stores an internal random ID, optional unique email, salted scrypt password digest, profile and cart revision. Test accounts have no password. `sessions` stores a SHA-256 digest of a 32-byte random token, owner and expiry. A fresh login gets a new session. Logging out revokes that session. Password derivation uses the [OWASP scrypt settings](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) N=32768, r=8, p=3. Raw passwords are never saved.
- `cart` is keyed by owner and dish. `cart_limits` stores the strictest accepted spending limit and cumulative exclusions and diets. A successful edit increments the revision and invalidates the previous preview. A failed edit rolls back even if a swap already removed a line. Removing the last item or checking out discards cart limits. Updating a profile clears its cart and approval.
- `previews` has at most one row per owner. The row holds the ID digest, exact cart snapshot, expiry and approval stage. `orders` has a UUID, owner, placement time, cancellation flag and immutable cart JSON. The snapshot makes historical totals independent of future menu changes.
- The serialized cart is reconstructed with stable line order. A token resolves a user before a tool runs. Order lookups filter by both owner and ID. Authentication answers who is calling. Authorization decides whether the caller owns that object. Guessing another order ID grants no access.
- The browser stores a bearer token in session storage. The CSP and React text rendering reduce script injection risk, but arbitrary same-origin script execution could still expose it. For a hardened browser deployment, consider a separate HttpOnly, Secure, SameSite session with CSRF controls. Keep bearer authentication for external MCP.

## The MCP boundary

[Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) carries JSON-RPC requests. The SDK handles initialization, capability negotiation, discovery and calls. Each authenticated POST gets a new stateless server bound to that user. JSON responses are enabled. An optional long-running MCP GET stream is unsupported, so GET receives 405. Browser chat and order events use separate SSE endpoints.

Each registered tool has a description, input schema, output schema and callback. The adapter validates arguments, dispatches to commerce and returns both serialized text and [structuredContent](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). A business refusal is an MCP result with `isError`. An unauthenticated caller gets HTTP 401. Invalid JSON or schema violations never authorize a mutation. The REST endpoint uses the same operation after parsing its body or route parameters.

## Ask, act and confirm

1. A standalone yes or supported equivalent consumes a pending action in this session. Without one the controller asks a question. Other turns discard pending chat consent. A cancellation has a separate pending order ID.
2. Known commands such as preview, track and repeat go to deterministic handlers. For other messages the planner returns a bounded action with optional filters. The planner cannot place an order. It can ask to preview the cart or start a cancellation, and both still need the user's own “yes”. A keyword check handles obvious injection attempts as an early refusal. It is only a convenience.
3. An unclear meal request, missing item or ambiguous edit yields one question. A suggestion request returns choices. An actionable order reads the cart, searches, checks the menu, edits with the observed revision, then requests a preview. A failed search never silently switches restaurants or substitutes food outside the filters.
4. The summary shows item names, quantities, total, ETA and delivery destination. The chat session retains the raw confirmation ID and omits it from the chat result. The next yes calls `place_order`. A second challenge requires another turn. Browser reload or clearing the chat discards the session's pending approval. The cart persists.
5. Each authenticated MCP client has access to its own returned preview ID. An external client is responsible for actually presenting it and asking the human. Possession proves knowledge of a valid preview. It cannot prove a human read it. Independent proof would require a trusted approval channel outside that agent.

```mermaid
stateDiagram-v2
    [*] --> Cart
    Cart --> Preview: validated snapshot
    Preview --> Cart: edit, expiry or replacement
    Preview --> Ordered: valid ID and total at most 2000
    Preview --> Second: valid ID and total above 2000
    Second --> Cart: edit or expiry
    Second --> Ordered: fresh ID
    Ordered --> Cart: clear lines and invalidate IDs
```

Cart edits, previews and placement each lock the owner's `users` row with `SELECT … FOR UPDATE`, so another writer cannot slip a cart edit between checking and committing. Within one transaction, placement looks up the owner-scoped unexpired ID, reloads the live menu and prices, repeats policy checks, compares the snapshot and either rotates the ID or creates an order, clears the cart and invalidates authorization. The simultaneous-request test gets one 200 and one 409. A lost success response should be reconciled using `track_order` before starting another purchase.

## Data and simulation choices

- Supply spans 120 restaurants and 3,000 dishes. All dish IDs are preserved. Nine venues are closed. The data contains 430 zero-spice dishes even though the accompanying README starts at one.
- Vegetarian accepts veg. Jain additionally requires `jain_friendly`. Eggetarian allows veg and egg. Nonveg places no diet restriction. Declared allergens are excluded for every diet. Menus show compatible dishes and opening status. Search considers only open local venues and returns each venue's best matching dish ranked by dish rating, then venue rating and price. A direct write rechecks the actual database row.
- The profile default budget when omitted is ₹2,000. The browser starts with a ₹500 guest budget. “Under 300” means at most ₹299. A high-value order also needs sufficient budget. There are no delivery fees or taxes in this simulation.
- One restaurant per cart, up to 50 of each dish. ETA is the longest dish prep time plus the ceiling of great-circle distance in km times 60/24. Items prepare in parallel. The estimated average speed is 24 km/h. The optional coordinates take precedence over the city centre. `is_open` in the supplied snapshot controls ordering, independently of local wall-clock hours.
- The simulator computes `floor((now - placed_at) / 15000)`, capped at four. Every 15 seconds it moves from PLACED to ACCEPTED to PREPARING to OUT_FOR_DELIVERY to DELIVERED. Cancellation is terminal and allowed only in the first two states. Tracking evaluates once per second and pushes only status changes. Simulation time is compressed and independent of the displayed ETA.

## Personalization and consent

Genie invokes `search_restaurants` with `personalized: true` to request a ranked list. The ordinary search retains its rating-based order. Both filter before ranking. The server uses the caller's ID and current city for the last 20 non-cancelled orders. The optional `use_history: false` setting skips that lookup. A nickname stays in profile and UI code. Order history is not added to the model prompt, but recent chat turns are.

The server gives a preferred cuisine 6 points, a suitable mealtime 3 and spice proximity 0 to 3. An exact dish from earlier orders earns 4 plus up to 3 points for frequency. Mealtimes use Indian Standard Time. Breakfast starts at 05:00, lunch at 11:00, evening snacks at 16:00, dinner at 19:00 and late-night food at 23:00. These are product heuristics, not learned predictions.

The controller keeps at most three distinct choices for the next turn. When a user selects one, the agent fetches the menu, verifies ID and price, then attempts the edit with the original revision and restrictions. A changed cart rejects the stale edit. Placement still requires a fresh preview and explicit consent. When exact food is unavailable, the agent may relax the original dish or cuisine for a list of alternatives. It keeps the safety restrictions and waits for a deliberate selection.

## Threat model and limitations

The strongest defense against restaurant instructions is to exclude free-text descriptions while seeding. This removes eight hostile strings before any model or tool sees them. xAI receives the current message, up to six recent turns, dish names and the displayed result without the delivery address. It has no credentials, checkout function or SQL access. Its text is shown only after a check for unknown numbers, allergy claims and order status. Even a compromised planner can propose an unwanted cart edit, so preview and business checks are essential. If the key is missing, or xAI errors, times out or hits a limit, chat continues on the local planner. Chat usage then includes only an HTTP status and a short fallback code. If the configured model is not found, the server lists the models available to the key, retries once with the highest-ranked listed Grok chat model, and reports that model in usage. On 2026-12-27 the live planner turns reported `grok-4.5`. [OWASP's prompt injection guide](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) discusses separating untrusted content and validating actions.

These checks assume that structured dataset values are correct. They cannot detect mislabeled ingredients or every natural-language restriction. The exact request interpreter is less capable than unrestricted dialogue. Multi-turn memory consists of the actual cart, pending state and filters, plus a single-line repeat from the latest order. Chat state and its per-chat lock are stored in the `conversations` table and pruned after an hour of inactivity, so a reply can reach a different instance from the preview. Evaluation-token counts, chat counts and xAI call counts are stored in Postgres, so they hold across serverless instances. The signup and login throttle is still counted per process.

`POST /api/eval/token` stays open and returns the same `{token}` body. The default cap is 300 tokens per IP per hour, enough for two 40-scenario runs from one address. Chat allows 1,200 messages per IP per hour, enough for two 40-scenario runs with follow-up turns. Signup and login keep a separate 100-per-minute throttle. `CHAT_IP_LIMIT` changes the chat cap. A refused mint returns 429 with `Retry-After`. xAI defaults are 40 calls per user per hour and 1,000 calls per day overall. Past either cap, chat uses the local planner and does not return an error. `EVAL_TOKEN_IP_LIMIT`, `XAI_USER_HOURLY_LIMIT` and `XAI_DAILY_LIMIT` change those caps. The public evaluation endpoint intentionally issues fresh users. These limits reduce casual abuse. They are not a full production abuse control. Real commerce would also need independent payment authorization, retention controls, operational monitoring and reconciliation.
