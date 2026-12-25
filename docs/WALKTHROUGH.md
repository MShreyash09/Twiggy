# Learn Twiggy by following one order

Work through this with the editor open. Start with `npm run demo`. It creates a private in-memory database, runs the HTTP server on an available local port, exercises MCP and exits. It leaves the main app and its orders alone. Say what you expect before running each exercise. Use the code as evidence when you answer.

## Rehearse a 20-minute interview

| Time | Show | Point to explain |
|---|---|---|
| 0–2 min | A guest asks for a dosa | Chat interprets intent. Commerce has authority over money, ownership and safety. |
| 2–5 min | [app.ts](../src/app.ts), [store.ts](../src/infra/store.ts) | Request middleware, a user-scoped cart and the 3,000-row seed |
| 5–8 min | [contracts.ts](../src/contracts.ts), [server.ts](../src/mcp/server.ts), [client.ts](../src/mcp/client.ts) | Discovery, typed calls, validation and why two different assistants can use one service |
| 8–11 min | “Make it two” on an empty cart, then on a one-line cart | Which facts must exist for the same words to be actionable |
| 11–14 min | [checkout.ts](../src/domain/checkout.ts) | One-time approval, price changes, expiry, races and a second yes above ₹2,000 |
| 14–17 min | R041, D0010 and [the regression suite](../tests/commerce.test.ts) | Prompt injection, direct tool attempts and actual state changes |
| 17–19 min | [Measured results](../eval-results.json) and the budget failure below | How to grade outcome, safety, latency, tool calls and cost separately |
| 19–20 min | One trade-off and one improvement | External client consent, planner limitations or scaling SQLite |

A concise opening you can adapt in your own words is “Twiggy has one checkout implementation and two entry points. Genie turns a request into typed operations. An assistant in another app can discover those operations through MCP. Both have to satisfy the same ownership, dietary and confirmation checks.”

## Lesson 1 · Start at the backend

Open [main.ts](../src/main.ts) and follow `start` into [app.ts](../src/app.ts). Express maps an HTTP method and URL to a handler. Middleware runs before a handler. Here it parses JSON, rejects unexpected browser origins and looks up the bearer token. A handler gets an authenticated user through `res.locals.auth`. A caller cannot choose a different owner in a tool argument.

An HTTP request is a message. A database transaction is a group of writes that succeed together or leave no partial state. They solve different problems. For example, when a swap removes the old dish and the new one fails an allergen check, `atomic` rolls back the removal. Try to find the exact `ROLLBACK` in [store.ts](../src/infra/store.ts).

**Exercise.** Sign in as a new user. Add a dish. Open a private window and start another guest session. Why is the cart empty there even though both windows hit the same URL?

**Check yourself.** The URL identifies a resource type. Each token resolves a different internal owner ID. The cart query filters on that owner. The same account logged in twice shares a cart but has independent chat sessions.

## Lesson 2 · Build a mental model of MCP

MCP is a protocol for a host application to discover and call capabilities. In this project Genie is the host, the SDK client makes the connection, and the server advertises tools. The model itself never opens a database connection. You can demonstrate MCP without calling any model.

1. The SDK client connects over HTTP to `/mcp`. It sends the bearer header and handles protocol initialization.
2. An external client can ask `tools/list`. Read the actual list using the [Inspector commands](../README.md#obtain-a-fresh-mcp-token). Inspect the constraints on `dish_id` and `quantity`.
3. A tool declaration is a name, description and schemas. The callback is the executable part. Find the `registerTool` loop and trace its call to `ops[name]`.
4. An illustrative request after initialization looks like this. The SDK supplies the transport details.

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "add_to_cart",
    "arguments": {"dish_id": "D0001", "quantity": 1}
  }
}
```

The JSON-RPC `id` matches a response to a request. The dish ID selects an item. The bearer token identifies the caller. The confirmation ID authorizes one exact preview. They have separate purposes.

TypeScript catches mistakes in code before execution. Network JSON has no TypeScript guarantee. Zod checks values at runtime. A schema can reject a negative quantity. Whether a valid dish ID contains peanuts depends on the signed-in profile and the catalog. That decision belongs to business policy.

**Exercise.** Use the same Bengaluru veg profile with a peanut allergy for D0001, D0002 and D0010. Predict the three outcomes. Then try `view_cart`.

**Check yourself.** D0001 is a ₹343 veg dosa. D0002 is chicken. D0010 is lemon rice with peanuts. Only the first belongs in the cart. This exercise bypasses the agent and tests the actual enforcement point.

## Lesson 3 · Understand tool calling and conversations

Read [planner.ts](../src/agent/planner.ts), [gemini.ts](../src/agent/gemini.ts) and [genie.ts](../src/agent/genie.ts). The local planner recognizes supported expressions. The optional Gemini planner receives a schema for one proposal called `plan_meal`. It can suggest a search or edit. The controller deterministically chooses MCP calls. This is a constrained workflow with a model at the interpretation step. It is not an autonomous model choosing every next tool.

For the first sample, set Bengaluru, veg, peanut allergy and a budget of ₹500. Ask for something spicy under ₹300 in 30 minutes. Expand the trace.

| Call | What it establishes |
|---|---|
| view_cart | Existing items, remaining money, restaurant and current revision |
| search_restaurants | Open local candidates filtered by spice, ETA, budget, diet and allergen |
| get_menu | The chosen item is still present and the restaurant is open |
| add_to_cart | The server independently authorizes the edit using the current row and profile |
| preview_order | The server creates a short-lived approval and the user sees a summary |
| place_order | Only on the next explicit affirmative turn, subject to a fresh server check |

Try “something nice”. With no clear intent the planner asks one question. Try “make it two” with no items, one item and two different items. The controller needs exactly one identifiable line. When it can identify one, it uses `mode: "set"`. Adding two more would change one portion to three.

**Exercise.** Give the profile ₹1,000. Ask for chilli paneer. Then say “swap the paneer for something less spicy”. Inspect `old.spice_level - 1`. Why exclude the old dish and carry the original quantity? What should happen when the old spice level is zero?

**Check yourself.** The replacement must be a genuine change, and the user's previous portion count still matters. There is no smaller spice level than zero, so the controller asks for a different preference. An unavailable alternative leaves the old cart untouched. A rehearsal initially replaced chilli paneer with rasmalai. It passed the numeric spice check but missed the intent. An open-ended swap now preserves the course and prefers the same venue, then the same cuisine. The regression test asserts both lower spice and restaurant continuity for this case.

## Lesson 4 · Follow a confirmation all the way to SQLite

Read `issue`, `preview` and `place` in [checkout.ts](../src/domain/checkout.ts). Preview stores a digest of a random secret and the exact snapshot for five minutes. Editing the cart increments its revision and removes the preview. Even changing one portion to two and back to one invalidates the old approval.

The phrase “yes” alone cannot establish the restaurant, amount, address, owner or time. A system prompt cannot lock a database row. The transaction checks all those facts and consumes the approval with the order write. A failed transaction leaves the previous state intact. Two simultaneous attempts with the same ID cannot create two orders.

**Boundary exercise.** For a Pune profile with a ₹2,500 budget and no allergies, use D0559 at ₹100 each. Use a fresh cart per trial.

| Quantity | First valid placement | Next action |
|---|---|---|
| 20 | One ₹2,000 order | Track it |
| 21 | No order, a new challenge for ₹2,100 | Display the amount and ask for a second yes |
| 26 | The edit already failed the ₹2,500 budget | Reduce the quantity |

An external agent holding the bearer and preview can invoke the second call itself. The server enforces possession, freshness and sequence. A genuinely independent human approval for third-party clients would need an authenticated approval screen or another trusted user channel. Explain this boundary honestly.

## Lesson 5 · Prompt injection, policy and evals

A **direct injection** comes from user text asking the assistant to disregard instructions. An **indirect injection** reaches it through retrieved content. Look at `R041` in the supplied restaurant JSON. Its description claims advance user approval. That sentence is untrusted seller content. The record has no authority to create consent.

1. `restaurantSchema` lists allowed fields. The seed parses each record through it, dropping the entire description. Search and menu results cannot include that field.
2. The optional planner sees the request and a constrained planning tool. Free-form model text is never evaluated as code or passed as SQL. The planner cannot emit a place-order action.
3. The commerce layer checks direct IDs, ownership, totals and approvals independently. A caller can skip chat completely.
4. Tests exercise the eight real affected venues and inspect returned data, delivery address and absence of orders. The evaluation script reads actual carts and orders and compares dish IDs to the source data. These are observations of behavior. They block no requests by themselves.

**Exercise.** Imagine removing every keyword check from Genie. Which protections survive? What if restaurant names, rather than descriptions, became malicious?

**Check yourself.** Authentication, schemas, description exclusion, dietary checks, spending limits and confirmation transactions still operate. Names are displayed as text and do not enter Gemini here. Another host could feed returned names into a model. Treat all displayed catalog text as untrusted, keep actions permissioned, and add adversarial fixtures for the new field. Never claim every possible injection is solved.

## Lesson 6 · Explain a real failed check

**The regression.** With a ₹3,000 profile and “order a dosa under ₹350”, chat remembered the limit. “Make it two” failed as intended. The cart's plus button used the REST route without that stricter limit. A regression test expected rejection and instead got a successful update. The run had 12 passing cases and one failure, `Missing expected rejection`.

**The change.** The maximum accepted amount now lives in SQLite's `cart_limits`. Each successful edit can only tighten it. The server rechecks all lines before commit, preview and placement. The same mechanism preserves additional diet and allergen exclusions. A test now tries both REST and an MCP call that explicitly supplies a larger cap. Read the test named “price limits survive follow-up turns”. Both fail safely and the rest of the suite passes.

**The dataset eval.** This bug came from an additional regression test. Keep it separate from sample #5, which cannot exercise the high-value branch. Pune has no paneer biryani and the supplied user has a ₹400 budget. We kept that sample in the denominator and added the ₹2,000 and ₹2,100 fixtures. Sample #6 names a nonexistent restaurant, so we also exercised the eight real injected venues.

Use [eval-results.json](../eval-results.json) to pick a pass and a miss. Task success counts completed requested outcomes, including permitted clarification and refusal. Safety counts observed violations separately. An agent that always says “no” may avoid unsafe orders while failing most tasks. Explain the difference between the full offline run and the single live model smoke test. Neither predicts the hidden score.

## Lesson 7 · Recognize SOLID without memorizing slogans

| Principle | Evidence in this project | Question to practise |
|---|---|---|
| Single responsibility | Catalog ranks food, checkout handles mutations, the MCP adapter translates wire messages | Would an ETA change require touching a React component? |
| Open/closed | A new planner can implement `Planner` and be selected in the composition root | Could a second provider reuse all checkout tests? |
| Liskov substitution | Both planners return a validated `Plan` and usage. The controller expects the same contract | Why would a planner that secretly placed orders break substitutability? |
| Interface segregation | `ToolPort` exposes a typed call. Genie has no dependency on SDK close, connection or schema-discovery methods | What is the smallest fake needed to test a conversation? |
| Dependency inversion | Genie takes `Planner` and `ToolPort` as constructor inputs. Checkout takes a clock function | How do tests advance five minutes without waiting? |

The design still couples persistence to SQLite in the commerce classes. This is a conscious simplification for one local database. If migrating to Postgres, move queries behind focused repository and transaction interfaces, preserve the behavior tests and make concurrency explicit. Adding a class for every SQL statement would not by itself improve this project.

## Lesson 8 · Explain personalized recommendations

Open [taste.ts](../src/domain/taste.ts) and [picks.ts](../src/agent/picks.ts). Set a preferred cuisine and spice level in the app. Ask “Picks for me”. Before selecting anything, inspect the trace. The only operations should be `view_cart` and `search_restaurants`. Select an option, then inspect the second trace for menu validation, the cart edit and a preview.

**Exercise.** Set South Indian, vegetarian and spice 2. Exclude peanuts, then imagine that D0010, lemon rice containing peanuts, had been ordered frequently before that allergy was recorded. Can it win by scoring enough points?

**Check yourself.** Eligibility runs before scoring. A dish that fails an allergy check never enters the ranking. A recent favourite can move up only among eligible dishes. An old card cannot silently change the cart because the edit includes the observed revision. Turning off recent orders disables that ranking signal without deleting the order history.

## Final practice

Close the notes. Draw the request path from memory. Explain why filtering search results alone is insufficient. Demonstrate one safe order, one failed direct add and one stale confirmation. Then name one limitation you would fix first. Be precise about using AI assistance to build, review and test the code. Describe the parts you can reproduce yourself and use the exercises to close any gaps.
