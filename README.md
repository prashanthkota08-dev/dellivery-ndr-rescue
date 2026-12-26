# Dellivery NDR Rescue

[Open the public demo](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site) · [Discovery](docs/discovery.md) · [Demo script and incident response](docs/walkthrough.md) · [Evaluation](docs/evaluation.md)

This pilot handles failed COD deliveries through a WhatsApp-style web chat. The public desk shows synthetic shipments isolated by browser. **New chat** starts a scenario. **Customer chat** opens the other side. Use **Take over** to pause the agent. The **Demo data** control connects to an existing sandbox tenant. Enter the key alone to inspect its eval conversations, or include an open AWB to start a new one. Use test data only.

## Run locally

Use Node.js 24 or newer. No npm packages, external model credentials or browser extensions are required.

```sh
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
node scripts/smoke.mjs http://127.0.0.1:8787
```

The last command needs eval enabled. It creates an isolated sandbox tenant unless `SMOKE_TMS_KEY` is set and **changes one test shipment**. Use a disposable tenant. If tenant creation is unavailable, the other suites still work.

For Docker, build with `docker build -t ndr-rescue .` and run `docker run --rm -p 127.0.0.1:8787:8787 -v rescue-data:/data -e ENABLE_EVAL=1 ndr-rescue`. Put TLS in front for public service. The Node process checks due jobs every five seconds. The published demo uses the same application through `worker.mjs` with D1, `schema.sql`, secret bindings and the files in `public/`. The Sites wrapper serves those files and executes due jobs on API traffic. For unattended service use the Node process or register the Worker scheduled handler with a one-minute cron. A dedicated live feed should use the Node deployment for the full polling loop.

## Rollout limits

This is a web-chat pilot. It does not send WhatsApp messages or place voice calls. Scripts and colloquialisms outside the local model’s coverage may require an operator. Do not use the challenge endpoints for real customer data. Production still needs operator identity and access policies, expiring customer links, data retention and deletion, service monitoring, abuse controls and courier scan reconciliation. The demo’s metrics describe operational interventions. Only a subsequent delivered scan can establish final recovery.

The pilot pack and credentials are deliberately excluded. SVG icons are from Lucide under the [included licence](public/lucide-LICENSE.txt).
