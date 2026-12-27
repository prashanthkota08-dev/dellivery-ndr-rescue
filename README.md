# Dellivery NDR Rescue

[Open the public demo](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site) · [Discovery](docs/discovery.md) · [Demo script and incident response](docs/walkthrough.md) · [Evaluation](docs/evaluation.md)

This pilot handles failed COD deliveries through a WhatsApp-style web chat. The public desk shows synthetic shipments isolated by browser. **New chat** starts a scenario. **Customer chat** opens the other side. Use **Take over** to pause the agent. The **Demo data** control connects to an existing sandbox tenant. Enter the key alone to inspect its eval conversations, or include an open AWB to start a new one. Use test data only.

The [public release](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site) includes an interactive day selector, multilingual corrections and web confirmation tied to the proposal displayed. The [verification report](docs/evaluation.md) distinguishes public checks, local integration tests and the remaining sandbox dependency.

For a guided code review, use the [20-minute walkthrough](docs/interview.md).

## Try the voice call

Choose **New chat → Scenario → Voice call**, then open **Customer chat**. Leave the message unanswered. A reminder arrives after eight seconds and a browser call follows at sixteen seconds. Answer to hear the menu. Press **1** to continue in chat, **2** to request the desk or **9** to opt out. See [voice setup and safety](docs/voice.md) for the separate, opt-in Twilio phone adapter.

## Try a failed write in one minute

1. Open **New chat** and choose **Lose the first write response**. Leave **Not reachable** selected. Pick English, Hinglish, Hindi or Tamil.
2. Open **Customer chat**. Tap a suggested date and slot. Check the read-back before confirming.
3. Return to the shipment details. The simulator saved the change and then dropped the response. Look for **2 requests · 1 stored change**, two matching references and one accepted booking. Send another “yes” and check that the count stays at one.
4. Try **No reply** in a second new chat. Leave it alone. The web inbox shows one reminder at 15 seconds and desk review at 30 seconds. The standard intervals are 60 minutes each.

For a human-assisted outcome, choose **Take over → Propose fix**. A reply that changes or declines the proposal cancels it. The operator must propose again. Only the customer's explicit agreement submits the change.

## What if the confirmed slot is wrong?

Select **Report a problem** in the customer chat after a booking, or type “You booked the wrong time.” Open **Review** in the desk. The disputed update moves to the front, the previous receipt stays visible, and the rescue count drops. **Take over** lets the operator reply. A second booking and agent restart are blocked. **Log handoff** records a referral already made through dispatch. The sandbox provides no amendment endpoint and this button does not contact a dispatcher.

On a separate booked demo shipment, select **Simulate final scan → Returned to origin**. Open **Insights** and compare the accepted updates with the final outcomes. A recorded final return removes provisional rescue credit. With a sandbox tenant, **Check TMS record** reads the shipment's final status instead. Missing, non-terminal or mismatched records cannot create delivery credit.

## Test access

The [public desk](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site) is open without a login or invitation. There is no shared test password. A new browser profile receives 20 synthetic cases. In **New chat**, choose **Address issue**. Open **Customer chat**, send “Flat 8, Lake Road, near Central School, PIN 11001”, correct the PIN to “110016”, and send “Haan sahi hai”. Return to the desk to inspect the outcome. Use **Review** and **Take over** on a different case to test human intervention.

The live sandbox requires the evaluator’s own test API key. Do not enter real recipient details. Connecting with a key alone lists cases already started on this deployment for that key. Use **Open AWB** to start one conversation or import up to ten events from the paginated feed. After a write, **Check TMS record** reads the shipment status and counts matching timeline events if available. For a dedicated local desk, the operator sign-in token is the administrator’s own `OPS_TOKEN`. Credentials and the pilot data are intentionally absent from this repository.

## Feature status

| Area | Available | Evidence and limits |
| --- | --- | --- |
| Discovery and design | Yes | [Discovery](docs/discovery.md) and [architecture, data model and trade-offs](ARCHITECTURE.md) |
| Conversation agent | Yes | English, Hinglish, Hindi and Tamil. Explicit confirmation and correction handling. [Evaluation](docs/evaluation.md) |
| Polling, retry and idempotency | Verified in pilot | Two offline feed scans, injected lost responses and [official sandbox read-back](docs/evaluation.md#official-sandbox-verification) of all five operations |
| Test hooks | Enabled publicly | Both required paths use JSON. The AWB lookup always uses the supplied sandbox key |
| Console | Yes | Filterable inbox, assisted proposals, multilingual quick replies, prioritised disputes, receipt history, unit cost and final outcomes |
| Reminder and escalation | Web inbox | Unattended demo reminders, durable due times and recorded processing source. Node checks every five seconds. See [verification](docs/voice.md) |
| Safety | Pilot controls | Local inference, constrained replies, opt-out, encrypted case contents and removal of labelled OTPs and payment PINs. See [rollout limits](#rollout-limits) |
| Optional features | Partial | Brand policy, PIN validation, native scripts and interactive browser calls. Phone dialing needs a configured Node pilot. Web chat only |

## AI usage log

| Stage | Tool and contribution | Checks and limitations |
| --- | --- | --- |
| Discovery | OpenAI Codex analysed the supplied brief, transcript and data and drafted scope and metrics | Pilot assumptions and the difference between a confirmed intervention and final delivery are documented |
| Implementation | Codex generated the application, local intent model, multilingual copy, UI, adapters, tests, documentation and deployment configuration | The web app uses local similarity matching and explicit rules. No generative model runs on customer messages |
| Evaluation | Codex inspected sample wording, wrote the replay harness and fixed failures including a Tamil slot-parsing error | The supplied 300 conversations are a development set. Extra tests cover ambiguous dates, payment negation, opt-outs and lost responses. Hidden cases are unknown |
| Voice and reminders | Codex implemented the timer jobs, spoken browser menu, consent checks, optional Twilio adapter and verification scripts | Phone verification uses the official SDK with a simulated provider. No real recipient was called |
| Release | Codex deployed the Worker, tested anonymous endpoints, read back five official sandbox outcomes and reviewed the package | A sandbox payment produced a pending link. The author should independently review the source and practise explaining each decision |
| Recovery and measurement | Codex added post-booking disputes, late replies, terminal status reads, privacy checks and regression scenarios | Demo scans are simulated. An operator checks each sandbox shipment on demand. A handoff is an operator record, with no external dispatch integration |

## Run locally

Use Node.js 24 or newer. The core app runs without dependencies. Install the optional Twilio SDK to include all phone tests and run a dedicated phone pilot.

```sh
npm ci --ignore-scripts
npm start
```

Open [localhost:8787](http://127.0.0.1:8787). Copy `.env.example` to `.env` to configure the process. Node generates a local secret under `.data` on first run when none is set. Keep that directory private and persistent. Changing the encryption secret makes stored data unreadable.

| Setting | Purpose |
| --- | --- |
| `ENABLE_EVAL=1` | Enable the two test hooks and sandbox selector. Enabled on the public challenge deployment. Default off locally |
| `TMS_API_KEY` | Run a dedicated desk and poll this tenant’s feed automatically. Leave blank for demo mode |
| `OPS_TOKEN` | Required for a dedicated desk. Enter the token in the operator sign-in dialog |
| `REMINDER_MINUTES` | Default 60. After one interval of silence send a single reminder, then hand off after a second interval |
| `STORAGE_SECRET` | Stable random secret, at least 32 characters. Set through the deployment secret store |
| `DATA_DIR` | SQLite and generated secret directory, default `.data` |

### Eval API

Use the deployed base URL above or a local server with `ENABLE_EVAL=1`. Send JSON with `Content-Type: application/json`. The server uses only the fixed Dellivery sandbox origin. No mock success is substituted when the sandbox fails.

```http
POST /api/eval/conversations
{"awb":"<open AWB>","tms_api_key":"<tenant key>"}

{"conversation_id":"<id>","messages":[{"text":"…"}]}

POST /api/eval/conversations/<id>/messages
{"text":"kal shaam aa jao"}

{"messages":[{"text":"…"}]}
```

Confirm a valid offer in a separate message. A Sunday or out-of-window date requires a new selection. Responses wait for the write and its bounded retries. A failed acknowledgement produces an explicit uncertainty message and review state. The generated conversation ID is a bearer capability. A customer can use `/#chat/<id>`. Do not post the ID publicly.

### Integration and recovery

```mermaid
flowchart LR
  T[TMS open NDRs] -->|paged feed or AWB| A[Orchestrator]
  A <--> C[Web chat]
  A <--> D[(SQLite or D1)]
  A -->|PIN check| T
  D -->|pending action| W[Idempotent writer]
  W -->|confirmed update| T
  D <--> O[Ops desk]
  O -->|takeover| A
```

- `src/tms.mjs` handles cursor pagination, timeouts, 429 with Retry-After, network errors and 5xx responses. Every call consumes a spot in a shared rolling 30-per-minute window per tenant. The Node poller advances up to 40 pages per pass and sleeps for a minute between passes. Stable ingestion identity handles repeats.
- `src/nlu.mjs` uses a local character-trigram nearest-neighbour classifier, keyword overrides and typed field extraction. `src/agent.mjs` controls consent, corrections and policy. `src/copy.mjs` holds four language modes. `src/policy.mjs` supports per-brand tone, actions and language allowlists. The COD Demo policy illustrates restrictions. No external LLM, prompt or message logging is involved.
- `src/store.mjs` uses a short database lease per conversation. It persists the encrypted payload before the first POST. The idempotency key depends on tenant, AWB, NDR and action, surviving retries, parallel confirmations and restarts. Only a successful acknowledgement advances the rescue counter. A permanent rejection goes to review. For a lost response, the worker replays the same body and key. Keep the original secret and database across releases.
- Phone numbers are excluded from stored shipment objects. A tenant-specific contact digest suppresses future outreach, including one reminder and operator messages, after STOP. One acknowledgement is sent. Chat bodies, corrected addresses and tenant keys are encrypted using AES-GCM. Operational summaries retain AWB, brand, city, amount and initials. Avoid body or sensitive header capture in any reverse proxy.
- `src/demo.mjs` uses fictional recipients and a simulated PIN rule for exploration. Real eval requests call `GET /v1/pincodes/{pincode}` before proposing an address, preserve the NDR city and send only the confirmed action. The TMS owns payment links.

### Test and deploy

```sh
npm test
node scripts/pilot.mjs /path/to/unpacked-pilot
node scripts/eval.mjs /path/to/unpacked-pilot
node scripts/eval.mjs /path/to/unpacked-pilot --matrix
node scripts/check-voice.mjs http://127.0.0.1:8787
node scripts/check-live.mjs http://127.0.0.1:8787
node scripts/smoke.mjs http://127.0.0.1:8787
```

The last two commands need eval enabled. The acceptance test creates a fresh anonymous demo queue and tests fifteen synthetic shipments. Allow time for the 30-second no-reply scenario and network latency. CI runs the suite on localhost. For a cookie-free check of the hosted release, run `node scripts/check-live.mjs https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site`.

The offline `--matrix` option repeats the 97 scheduling conversations on each day of a week. It also checks all 209 actionable examples with missing, declined, revoked and repeated consent. These 1,515 variants are reported separately from the sample score.

The [HTTP integration test](tests/http.test.mjs) exercises both eval hooks and all five TMS operations against a local HTTP server with a separate database. It drops a socket after commit. The live application always contacts the official sandbox for eval traffic.

**Official sandbox verification changes test shipments.** Run `node scripts/smoke.mjs https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site` to create a fresh sandbox tenant, request an evening re-attempt and check the shipment timeline after repeated confirmation. If tenant creation is unavailable, supply a disposable tenant via `SMOKE_TMS_KEY` in the environment or a git-ignored `.env`. Only use a base URL you trust with a disposable key. The optional manual workflow runs this single-booking check against the fixed public site. Normal CI runs without secrets or remote writes.

For all five actions, run the command below. It always creates a **fresh** sandbox tenant and changes five separate test shipments. It exercises the two exact evaluation routes, validates each shipment in the official TMS, and checks the desk's receipt. It never prints recipient details or keys. Allow several minutes for retries and rate limiting.

```sh
node scripts/smoke.mjs https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site --all
```

Payment-link acceptance means that payment is pending. A confirmed return authorises an RTO. Neither is a completed financial or physical transaction.

For Docker, build with `docker build -t ndr-rescue .` and run `docker run --rm -p 127.0.0.1:8787:8787 -v rescue-data:/data -e ENABLE_EVAL=1 ndr-rescue`. Put TLS in front for public service. The Node process checks due jobs every five seconds. The published demo uses the same application through `worker.mjs` with D1, `schema.sql`, secret bindings and the files in `public/`. The Worker schedules the short demo reminders after the response. A separate sweep can process due cases while the inbox is closed. For a dedicated Worker configure the scheduled handler with a one-minute cron. A dedicated live feed should use the Node deployment for the full polling loop.

## Rollout limits

This is a web-chat pilot. The public demo uses browser speech. Carrier calls are off by default and WhatsApp transport is outside the pilot. Scripts and colloquialisms outside the local model’s coverage may require an operator. Do not use the challenge endpoints for real customer data. Production still needs operator identity and access policies, expiring customer links, data retention and deletion, service monitoring, abuse controls and courier scan reconciliation. The demo’s metrics describe operational interventions. Only a subsequent delivered scan can establish final recovery.

The pilot pack and credentials are deliberately excluded. SVG icons are from Lucide under the [included licence](public/lucide-LICENSE.txt).
