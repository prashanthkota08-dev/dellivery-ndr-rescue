# 20-minute technical walkthrough rehearsal

Practise with the actual code open. Explain the behaviour in your own words, then demonstrate it. If a change is unfamiliar, trace it before making the contest’s authorship and understanding declaration.

| Time | Show | Question to answer aloud |
| --- | --- | --- |
| 0–2 min | [Discovery](discovery.md) | What makes a shipment recoverable, and which number shows real business impact? |
| 2–5 min | [Public app](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site) | Can a customer correct an invalid PIN without repeating the address? |
| 5–8 min | [Routing](../src/app.mjs), [intent model](../src/nlu.mjs) and [agent](../src/agent.mjs) | Where is an inbound message converted into a proposal? What changes after consent? |
| 8–11 min | [Client](../src/tms.mjs), [storage](../src/store.mjs) and [fault tests](../tests/rescue.test.mjs) | How do a lost receipt, restart and two simultaneous confirmations differ? |
| 11–14 min | [Policies](../src/policy.mjs), [desk](../public/desk.js) and [field tests](../tests/field.test.mjs) | Can a human override STOP? Could declining prepaid accidentally cancel an order? |
| 14–16 min | [Evaluation](evaluation.md) and [replay code](../scripts/eval.mjs) | What did the 300 cases test, and what could they miss? |
| 16–18 min | [Incident role-play](walkthrough.md) | What do you tell Ritu if the courier is already driving to the wrong address? |
| 18–20 min | [System design](../ARCHITECTURE.md) | What would you monitor in week one, and when would you pause rollout? |

## Questions to practise without notes

**What exactly is the AI doing?**

Show `grams`, `nearest`, `intent` and `receive`. The local model compares unique character trigrams with hand-authored phrases using cosine similarity on binary features. The closest score must exceed 0.66. Script detection, priority rules and typed extraction handle common inputs. Explicit state transitions control writes. This is a small intent classifier with authored replies. It has no generative model call. Explain one example the rules handle and one the model could miss.

**How can I see the first write?**

Open a new address chat. Send “House 8, Lake Road, PIN 11001, near Central School”, then “110016”. Inspect the thread before sending “हाँ, सही है”. Point to the difference between a serviceability check, a proposal and a TMS change. In demo mode the PIN rule and receipt are simulated. Only claim remote success after a real shipment read-back.

**What if the connection drops after commit?**

Demonstrate **New chat → Lose the first write response**. Open [the simulated transport](../src/receipts.mjs) and [the end-to-end test](../tests/journey.test.mjs). Point to the successful insert, the thrown exception, the repeated request key and the duplicate insert that changes no rows.

The database lease serialises turns for one case. The encrypted pending record survives restart. The remote idempotency key stays identical across delivery attempts. The TMS must honour the key. Explain why a retry with a new random key is unsafe. If the result remains uncertain, the desk sees a review case and no success claim.

**What was a bug that testing exposed?**

One smoke test expected a switch to prepaid to mean the shipment was now prepaid. Reading the actual shipment showed `PAYMENT_LINK_SENT` and `PREPAID_PENDING`. The customer and the desk now see that payment is pending. The full smoke test checks both fields. This distinction matters because a customer could otherwise believe nothing remains to pay.

A payment negation such as “I don’t want to pay online” matched the broad return rule. Payment refusal is now evaluated separately. A slot correction such as “not tomorrow” clears the proposed date so a later “yes” cannot book it. Run `node --test tests/field.test.mjs`. Explain why all supplied samples passed even before these errors were found.

**Could a single write still be the wrong write?**

Try “send it back” followed by “yes, reschedule it”. The older confirmation grammar accepted the word “yes” and the phrase “reschedule it” for any proposal. The current guard checks whether the named action matches the outstanding offer. It clears conflicting consent. The desk and agent use the same check. Show `accepts` and the first consent tests in [recovery tests](../tests/recovery.test.mjs).

Yes. Imagine a customer reading a morning delivery proposal on a phone. An operator replaces the proposal with a return while the customer types “yes”. The web client keeps the version the customer saw. The server compares it under the case lock and rejects stale consent. The eval contract carries only text and assumes ordered turns. The request key solves a different problem once the customer has consented. It prevents a duplicate effect if a successful write loses its response. Demonstrate both cases with `node --test tests/journey.test.mjs`.

**How do you prevent outreach after STOP?**

The contact key is derived per tenant. STOP is checked before normal decisions and human takeover. Only one acknowledgement is sent. New NDRs for the same contact are suppressed. If no phone is present, only the AWB fallback is available. A production rollout needs reliable contact identity and cross-case coordination for simultaneous requests.

**What does the new dispute workflow actually change?**

Show `challengesReceipt` in the agent, the operator restrictions in `operator` and `deskProposal`, and the summary in `src/store.mjs`. A dispute freezes writes and preserves the accepted receipt. The desk can investigate and record a referral. The original booking remains in the transport system until dispatch corrects it. A repeated “yes” is harmless. A genuine correction needs human attention. The request key alone cannot determine which slot the customer intended.

**What is the difference between an accepted update and a delivered shipment?**

An acknowledgement proves that the TMS accepted an instruction. A later final status from a matching shipment can establish where it ended up. The next-attempt metric also needs an explicit attempt number. Show the checks in `src/receipts.mjs` and the denominator in `public/desk.js`. An incomplete group of manually checked shipments cannot support an estimate of programme impact.

**Why is 100% replay accuracy insufficient?**

The sample wording was inspected during development. Replay uses a fixed Monday, a simulated PIN service and a recording writer. It tests outcome labels and selected fields. Live TMS reliability, real-language fluency and business lift need separate evidence. Use a blind follow-up set and manual review by language.

**What happens while nobody is watching?**

The Node service checks every five seconds. The hosted Worker registers background work for short demo waits. The normal 60-minute deadline is stored in the database for a separate sweep. Show `scripts/check-voice.mjs`. It leaves the inbox closed for 22 seconds and checks the persisted processing time using a read that never runs the timer. Track delay between deadline and recorded processing time.

**Does the public demo call a real phone?**

The browser receives a spoken keypad menu. The optional Node dialler is limited to one consented shipment and a matching recipient. Explain how an ambiguous carrier response could cause two calls, why a durable claim blocks an automatic redial and why choice 1 can only resume chat. Show [voice verification](voice.md).

**How would you prove value?**

Of 300 development conversations, 183 led to provisional interventions. The estimated ₹2.49 uses illustrative message and review rates. Compare mature final returns with a randomised call-desk control. Include all outbound costs and human time, then divide by incremental delivered shipments. A reschedule can still fail.

## Readiness drill

Close this guide. Draw the data flow and identify the files that implement it. Change the local reminder interval, run a fresh case, and explain its history. Demonstrate a failed PIN, a corrected date, takeover and STOP. Run `npm test`, identify which test covers the lost response and explain the assertions. If you cannot explain a section, review it before submission.
