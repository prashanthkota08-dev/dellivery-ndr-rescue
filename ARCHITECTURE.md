# NDR Rescue architecture

A failed delivery is one case per tenant, air waybill (AWB) and NDR ID. A customer’s words can produce a proposal. Only confirmation of the current proposal can produce a booking, address change, payment switch or return. STOP is immediate.

## Request and data flow

```mermaid
flowchart TD
  Feed["Node poller · open NDRs, 50 per page"] --> Ingest
  Eval["POST /api/eval/conversations"] -->|Read requested AWB| Ingest
  Demo["Isolated demo desk"] -->|Synthetic events| Ingest
  Ingest["Deduplicate and check opt-out"] --> Agent
  Customer["Web chat or eval message"] --> Agent
  Agent["Language, intent, fields, policy and consent"] -->|Check PIN| Client
  Agent -->|Persist state and pending write| DB[("SQLite or D1")]
  DB -->|Retry due or confirmed now| Writer["Write the saved action"]
  Writer -->|Stable Idempotency-Key| Client["TMS client · 30 calls per minute per key"]
  Client -->|Sandbox only| TMS["Dellivery TMS"]
  TMS -->|Response| Writer
  Writer -->|Receipt or uncertainty| DB
  DB -->|Summary and timeline| Desk["Ops console"]
  Desk -->|Take over, propose or resume| Agent
  Timer["Due job check"] -->|One reminder, handoff, retry| Agent
  Timer -->|Consented, no response| Voice["Browser IVR or dedicated Node dialler"]
  Voice -->|Chat, staff or STOP| Agent
  Agent -->|Reply| Customer
```

**Runtime boundaries.** The published Worker uses D1. The local Node process and Docker image use SQLite. Both call `createApp` in [src/app.mjs](src/app.mjs). The web interface uses JSON endpoints and refreshes visible conversations every 4.5 seconds. The public demo uses isolated synthetic data. Eval creation always looks up the AWB at the fixed sandbox origin with the supplied key. The second hook awaits the write and local save before returning the new agent replies.

## Data model

See [schema.sql](schema.sql) and [src/store.mjs](src/store.mjs).

| Record | Fields | Why |
| --- | --- | --- |
| `cases` | `id` primary key, `scope`, `contact`, `updated`, `due` | Derive a stable case ID, isolate tenants, suppress contact across shipments and find due work |
| `cases.summary` | AWB, initials for sandbox recipients, brand, city, reason, state, action, timestamps, counts | List and calculate operational measures without decrypting every chat |
| `cases.body` | AES-GCM ciphertext with random IV and case ID as associated data | Holds transcript, state, draft, proposal, pending payload, outcome, timeline and tenant key |
| `kv` | `cursor:`, `import:`, `lock:`, `rate:`, `stop:` and `seed:` keys | Resume a sweep or a ten-record desk import, serialise a turn, enforce a rolling minute, persist contact suppression and initialise a demo once |
| `kv` demo receipts | `effect:` plus case and request key, action, payload digest and time | Count stored effects separately from client attempts. Only the simulator uses these records |

An evaluation tenant is scoped by a digest of the API key. A demo scope uses a random browser identifier. The contact identifier incorporates tenant and phone, with AWB as a fallback if no phone exists. The phone is not copied from the NDR to the chat object. Keep `STORAGE_SECRET` stable and separate from the database in production. Authenticated operators may need corrected addresses in the transcript. No third-party model receives the conversation.

## One turn, including failure

1. Acquire the conversation lease and reload current state. Recheck the contact suppression flag. STOP takes priority over takeover, closure and normal requests. Acknowledge once and enqueue the opt-out endpoint.
2. Detect the script and intent, check brand policy, and extract a date, slot or address. Convert relative dates in IST. Ask again on Sundays, ambiguous days, unsupported slots, missing house number or landmark. Require six digits and positive serviceability before proposing an address.
3. Read the details back. A correction invalidates the old proposal. On a clear confirmation, revalidate the date, save the exact pending operation and call the TMS. See [src/agent.mjs](src/agent.mjs).
4. Use a stable digest of tenant, AWB, NDR ID and action for every retry. Database leases handle competing turns. TMS idempotency handles the gap between remote commit and recording the result. A local lock alone cannot close that gap.
5. On success, record the result, send the receipt and update metrics. On network loss, 429 or 5xx, retry with backoff and jitter. If attempts run out, keep the pending operation for replay and show uncertainty. A permanent rejection requires review. Never generate a new booking to resolve an unknown response.

### Failure drill

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as Agent
  participant D as Database
  participant T as TMS
  C->>A: Confirm proposed slot
  A->>D: Save pending action and timeline
  A->>T: POST reattempt with key K
  T--xA: Booking committed, response lost
  A->>T: Same body, same key K
  T-->>A: Deduplicated receipt
  A->>D: Resolve and clear pending action
  A-->>C: Booking confirmed
```

The automated fault test models a server that records the first write and drops its response. It checks one remote effect and one success message after concurrent confirmations. Remote deduplication depends on the sandbox honouring its published header contract.

In the public drill, [the simulated transport](src/receipts.mjs) commits its own receipt before throwing. The regular TMS client retries. The simulator checks the payload digest on a matching key. Only a demo scope without credentials can select this path. The real tenant view reads the shipment independently. Matching timeline events can include older NDRs, so counts alone cannot prove exactly one effect for a particular request.

The desk can pause automation and send a structured proposal. The same slot, brand and PIN checks apply. A free-text operator reply withdraws a pending desk question. A non-affirmative customer reply also withdraws it. Confirmation uses the shared durable writer. STOP overrides both paths. Customer buttons send ordinary text to the same handler used by typed messages.

**Two different protections apply to one change.** Every web proposal gets a random version. Quick replies carry the displayed version and typing captures the version at the first keystroke. Under the case lease, an affirmative reply to an outdated proposal receives HTTP 409 and a prompt to reread the new details. STOP stays available. The prescribed eval API remains text-only, so it relies on one customer turn at a time and applies consent to the current proposal. Once confirmed, the separate TMS idempotency key stays stable across retries.

The web chat asks for an updated customer view in the POST response. This saves a second GET after each turn. It uses the same allowlist as the customer GET route. The web desk refreshes its list and selected case concurrently and checks the current selection before rendering. The eval response stays limited to the required fields. The two-turn payment flow records a link as pending until a later TMS read verifies prepaid mode.

[Slot extraction](src/schedule.mjs) recognises ISO and Indian day-first dates, English month names, relative days and clock times. The pilot maps 06:00–11:59 to morning, 12:00–16:59 to afternoon and 17:00–21:59 to evening. These are interpretation assumptions. Only the named window appears in the confirmation and write. The TMS contract supplies no exact-time guarantee or same-day hub cut-off. Conflicting times and invalid dates require a new answer.

The web inbox queues the localised reminder text and both deadlines on ingestion. A reply, suppression or takeover removes the queued text. The list projects due reminders and handoffs from stored timestamps, including the outbound count. Opening the case or processing a due job materialises them once under the case lease. A late reply gets one acknowledgement and stays with the desk. The timeline shows effective deadlines. Short demos register background tasks as soon as a case is created. Durable sweeps pick up waiting cases. A separate audit read reports actual processing time and source without running a timer.

The [voice module](src/voice.mjs) runs only after silence and desk referral. The synthetic profile rings in the customer browser. A [Node-only adapter](telephony.mjs) uses one approved AWB and recipient. A persistent claim is inserted before submitting to the carrier. A crash can lose one call but cannot trigger an automatic redial. Signed callbacks verify the configured origin, account, opaque reference and provider call ID. The menu routes to chat, staff or opt-out. No key authorises a shipment change. See [timing and pilot limits](docs/voice.md).

## After a booking

The encrypted case keeps the accepted payload, original confirmation time and receipt even when a customer reports a problem. A dispute opens a priority review. The server blocks proposals and automation restart. An operator may reply and record a dispatch handoff. The summary excludes disputed outcomes from resolved and rescued totals while preserving the acceptance count. This stops a duplicate without implying the original booking was cancelled. STOP takes precedence throughout.

An operator can refresh the sandbox shipment independently with **Check TMS record**. The receipt adapter requires a matching AWB and allowlisted terminal status before recording a final observation. The observation time is when the desk checked. Repeated reads of the same result are idempotent. A conflicting terminal result returns HTTP 409 for investigation. Only an explicitly numbered next attempt is eligible for next-attempt delivery metrics. The simulator has a separate demo-only scan command. Summary rows contain outcome, source, observation time and next-attempt evidence, never a raw TMS response.

RTO among checked final scans is a diagnostic. Selection bias and incomplete follow-up prevent using this subset alone to estimate lift. Production needs an automated sweep of the entire treatment and control cohorts, joined by shipment and attempt.

## Trade-offs and limits

| Choice | Benefit | Constraint |
| --- | --- | --- |
| Poll and persist the next page | Recovers from dropped webhooks | 2,000 records need 40 reads. A shifting feed can skip rows until the next sweep. Writes share the quota |
| Local character-trigram similarity, deterministic fields and templates | Predictable confirmation, inspectable decisions, no external AI billing or prompt leakage | New slang, code-switching and compound requests can confuse it. Fresh paraphrases belong in regression tests |
| Shared state machine across runtimes | Test the same decisions locally and on the deployed link | Short waits fit the hosted background window. Longer waits depend on sweep cadence and capacity. Use Node or a Worker cron for a dedicated feed |
| One encrypted case document | Simple recovery and ordered per-case history | Full-document rewrites and summary scans suit pilot volumes. Production should separate append-only events, page the inbox and set retention limits |
| Open synthetic demo, tenant-scoped sandbox desk | Evaluators can try both sides without a login | Customer links are bearer capabilities. Production needs expiry, operator identity, abuse limits and audited access |
| Count confirmed interventions immediately | Provides a leading operations metric | Only a later delivered scan and a control cohort can establish incremental RTO reduction |
