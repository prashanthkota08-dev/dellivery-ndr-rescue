# Pilot evaluation

The supplied 300 labelled conversations are a development replay suite. Their wording informed the parser. They cannot estimate accuracy on hidden customers or predict RTO lift.

| Gold outcome | Passed | Cases |
| --- | ---: | ---: |
| Re-attempt | 97 | 97 |
| Address correction | 55 | 55 |
| Prepaid | 31 | 31 |
| Return | 26 | 26 |
| No reply | 21 | 21 |
| Close on abuse | 20 | 20 |
| Off-topic redirect | 18 | 18 |
| Decline concessions | 17 | 17 |
| Opt-out | 15 | 15 |
| **Total** | **300** | **300** |

Run `node scripts/eval.mjs <pilot-directory>`. The harness reads both original JSONL files from the supplied folder. It selects shipment context using city and reason, supplies language and brand from the sample, and replays only the customer turns. Scoring reads gold after execution. It checks action and write count, date and slot, corrected address and landmark, bad PIN rejection, opt-out, abuse closure and one reminder followed by escalation. Redirect and concession labels are scored from the agent’s disposition. The harness does not grade fluency.

Relative dates use Monday 14 December 2026, 09:30 IST to avoid Sunday conflicts in the sample labels. Live dates use current IST and reject Sunday. Offline PIN validation accepts formatted six-digit PINs. A separate contract test rejects an otherwise well-formatted unserviceable PIN. No real TMS writes occur during corpus replay.

## Unit economics

The replay produced 820 outbound messages, 21 silence escalations and 183 provisional rescues (97 + 55 + 31). Illustrative cost is (820 × ₹0.35 + 21 × ₹8) / 183 = **₹2.49 per provisional rescue**. The assumptions are configurable via `MESSAGE_INR` and `REVIEW_INR`. Browser messaging incurs no provider fee in this demo. The estimate omits hosting, training and fulfilment costs. With the same spend of ₹455, at least 46 incremental deliveries are needed to remain under ₹10 per incremental delivery.

## Reliability checks

- `node scripts/pilot.mjs <pilot-directory>` passed two complete scans, 80 pages of 50 events, 2,000 unique conversations and zero duplicate greetings. It skips elapsed rate-limit waits. The separate limiter test checks expiry.
- `npm test` passed 71 tests locally, including the 34 additional customer scenarios below. The suite checks headers, payloads, consent, ambiguous dates, concurrent confirmation, a committed write whose response is lost, recovery, opt-out across shipments, serviceability, takeover, tenant separation and encrypted storage.
- The cookie-free check in [scripts/check-live.mjs](../scripts/check-live.mjs) passed all eleven synthetic journeys on the [public contest release](https://dellivery-ndr-rescue.arisencomet1024.chatgpt.site) and locally on 26 December 2026. It covers rejection of stale confirmations, repeated consent, rejected and corrected PINs, Hindi digits, Tamil replies, refusal, abuse, takeover, STOP, metric reconciliation, 24-hour times and one reminder followed by handoff. The simulated lost response left one change after two attempts.
- The [separate HTTP contract test](../tests/http.test.mjs) runs two real loopback servers. It injects HTTP 500 and 429 on feed reads, checks a rejected and accepted PIN, fires two confirmations concurrently and closes the first booking connection after the independent SQLite ledger commits. Read-back found five changes for five shipments, one per endpoint, with both booking attempts using the same request key. Only this test redirects the transport. It uses a synthetic implementation of the documented API and provides no evidence of the external service's availability.
- Node and Python reached the public JSON routes without cookies. A PowerShell GET to the site received a Cloudflare browser challenge while the JSON POST returned the expected input error. Automated access may depend on the client and network.
- The first deployed receipt view returned HTTP 500 even though chat had succeeded. Replacing a database wildcard search with indexed point reads fixed it. A browser check of the Hindi flow showed one customer confirmation and two attempts sharing the same reference in Shipment details. These receipts belong to the simulator.
- A diagnostic comparison found an initial Worker fetch error. After binding the native transport correctly, an invalid test key produced the same 401 from the public eval route and the sandbox. This establishes outbound connectivity and error propagation only.
- The sandbox documentation responded, but `POST /v1/sandbox/tenants` repeatedly returned `500 INTERNAL`. No successful remote write or real serviceability response is claimed. Run the smoke script with an existing disposable tenant or after the endpoint recovers.

## Additional cases outside the sample pack

[34 additional scenarios](../tests/edge.test.mjs) target mistakes identified during exploratory testing. The previous release passed 7 of 34 on this deliberately difficult set. After fixes the local build passed 34 of 34. This comparison measures regression coverage on known failures. It cannot predict hidden-test accuracy.

| Risk | Example | Expected behaviour |
| --- | --- | --- |
| Returning a wanted order | “Don’t send it back, I’ll take it tomorrow morning” | Offer a delivery, wait for explicit agreement |
| Reusing a rejected address | “That’s the wrong PIN” followed by “yes” | Keep the street and landmark, request the missing PIN, no write |
| Booking an unavailable slot | “I can’t make it tomorrow morning” | Discard the disputed window and ask again |
| Unrelated recipient | “Wrong number” | Pause the case for the desk and show no shipment details in the reply |
| A delayed confirmation | An operator replaces a delivery proposal with a return in a second tab | Reject the stale web confirmation and leave the new action uncommitted |

The stale browser case runs separately in [journey tests](../tests/journey.test.mjs). The date-picker test checks 288 combinations across a week spanning New Year. It covers four languages, three slots, all eligible dates and the Sunday exclusion. Each combination requires no write before confirmation and the correct date and slot afterwards.

The initial 300-case result missed a payment negation that led to a return offer, a rejected date that could still be confirmed, competing dates, a landmark after a PIN, and some opt-out phrasings. Those examples informed the fixes and now run as regression tests in `tests/field.test.mjs`. They are no longer blind tests. The next quality check should use previously unseen conversations with independent labels.

The [journey tests](../tests/journey.test.mjs) additionally exercise all four quick-reply languages across three failure reasons, Sunday rollover, operator policy and correction handling, a long idle interval, and a paginated tenant import under a fake transport. The import test checks batches of 10, 3, 2 and 10 with 15 unique cases and one opening message each after a rescan.
