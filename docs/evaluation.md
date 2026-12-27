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

By sample language the result was 94/94 English, 88/88 Hinglish, 69/69 Hindi and 49/49 Tamil. No replay made a second write or wrote an action different from the gold label. The harness also checks required fields separately.

Run `node scripts/eval.mjs <pilot-directory>`. The harness reads both original JSONL files from the supplied folder. It selects shipment context using city and reason, supplies language and brand from the sample, and replays only the customer turns. Scoring reads gold after execution. It checks action and write count, date and slot, corrected address and landmark, bad PIN rejection, opt-out, abuse closure and one reminder followed by escalation. Redirect and concession labels are scored from the agent’s disposition. The harness does not grade fluency.

Relative dates use Monday 14 December 2026, 09:30 IST to avoid Sunday conflicts in the sample labels. Live dates use current IST and reject Sunday. Offline PIN validation accepts formatted six-digit PINs. A separate contract test rejects an otherwise well-formatted unserviceable PIN. No real TMS writes occur during corpus replay.

## Unit economics

The replay produced 820 outbound messages, 21 silence escalations and 183 provisional rescues (97 + 55 + 31). Illustrative cost is (820 × ₹0.35 + 21 × ₹8) / 183 = **₹2.49 per provisional rescue**. The assumptions are configurable via `MESSAGE_INR` and `REVIEW_INR`. Browser messaging incurs no provider fee in this demo. The estimate omits hosting, training and fulfilment costs. With the same spend of ₹455, at least 46 incremental deliveries are needed to remain under ₹10 per incremental delivery.

## Date and consent checks

Run `node scripts/eval.mjs <pilot-directory> --matrix`. The additional assertions passed on 27 December. Each variant uses the original wording with one controlled change. These checks measure consistency and do not add independent labels to the 300-sample dataset.

| Controlled change | Verification | Passed |
| --- | --- | ---: |
| Start each scheduling case on each weekday | Correct slot and date using a separate IST calculation on eligible days | 582 |
| Requested day falls on Sunday | No write, date rejected | 97 |
| Remove the final confirmation | The requested action remains a proposal, with zero writes | 209 |
| Decline in the customer’s language, then send the original confirmation | No stale action is accepted | 209 |
| Send STOP, then the original confirmation and a second STOP | One opt-out operation and no booking or later reply | 209 |
| Repeat the confirmation twice | One original action and no spurious dispute | 209 |
| **Total** | **Derived variants** | **1,515** |

## Official sandbox verification

On 27 December 2026 a disposable sandbox tenant accepted five operations through the two public evaluation hooks. [The smoke test](../scripts/smoke.mjs) reads shipment timelines independently with the same tenant key. Duplicate confirmations left one new event per shipment. For STOP it also checks silence on a later message. A previous tenant creation failure on 26 December returned HTTP 500. The service recovered the next day.

| Customer journey | Independent observation |
| --- | --- |
| English evening booking | One new booking event contained the requested IST date and evening slot after two confirmations |
| Address with a five-digit PIN, correction and Hindi confirmation | The PIN endpoint reported serviceable for 110016. The new address, landmark and corrected PIN matched the saved update |
| Tamil online payment | One `PAYMENT_LINK_SENT` event. Payment mode was `PREPAID_PENDING` |
| Hinglish refusal | One `RTO_CONFIRMED` event. No final delivery or physical return is inferred |
| STOP and further contact | One `CUSTOMER_OPTED_OUT` event, suppression flag set, no further reply |

Reproduce with `node scripts/smoke.mjs https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site --all`. The full check provisions its own disposable tenant. In the final run all five desk receipts also matched one event each. The service can throttle or fail. This is point-in-time evidence for these scenarios. Lost responses are deliberately injected only in the local integration test and public simulator.

A separate Chrome Incognito walkthrough on 27 December confirmed a synthetic evening booking, used **Report a problem**, and verified that the case ranked first in Review. **Take over** allowed an operator reply, blocked rebooking and retained the single original simulated change. Insights separated the dispute from provisional rescues.

## Unattended reminders and calls

On 27 December the [background test](../scripts/check-voice.mjs) sent no further requests for 22 seconds after opening a voice scenario. A first run during rollout found no saved reminder and no voice record. A repeat on the public release found one persisted reminder, processed 186 ms after its deadline, and a ringing call. Answering returned the Hindi menu. Choosing 1 resumed chat and a duplicate keypress was rejected. A second unattended run after the live suite recorded one reminder with 179 ms delay and one ringing call. These two observations do not establish a latency guarantee.

In the local browser test, answering played an English menu. Choosing 2 produced a customer acknowledgement and moved the case to Review. All four language paths are covered by the keypad tests. The signed phone tests use the real Twilio SDK and a simulated dial request. No real phone was dialled. See [voice limitations](voice.md).

The separate hourly task is enabled through 31 January IST. A manual call to the hosted sweep returned success and a subsequent read verified its saved timestamp. A scheduled occurrence still needs independent monitoring.

## Reliability checks

- `node scripts/pilot.mjs <pilot-directory>` passed two complete scans, 80 pages of 50 events, 2,000 unique conversations and zero duplicate greetings. It skips elapsed rate-limit waits. The separate limiter test checks expiry.
- `npm ci --ignore-scripts` followed by `npm test` includes the optional SDK tests. The local suite passed 127 tests. The suite checks headers, payloads, consent, ambiguous dates, concurrent confirmation, a committed write whose response is lost, recovery, opt-out across shipments, serviceability, takeover, tenant separation and encrypted storage.
- The cookie-free check in [scripts/check-live.mjs](../scripts/check-live.mjs) covers fifteen synthetic shipments on the [public contest release](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site). It covers stale and conflicting confirmations, repeated consent, rejected and corrected PINs, door numbers with slashes, Hindi digits, Tamil replies, refusal, abuse, takeover, STOP, KPI reconciliation, 24-hour times, one reminder and handoff, a late reply, a disputed booking, terminal scans, sensitive codes and unavailable customers. The simulated lost response left one change after two attempts.
- The [separate HTTP contract test](../tests/http.test.mjs) runs two real loopback servers. It injects HTTP 500 and 429 on feed reads, checks a rejected and accepted PIN, fires two confirmations concurrently and closes the first booking connection after the independent SQLite ledger commits. Read-back found five changes for five shipments, one per endpoint, with both booking attempts using the same request key. Only this test redirects the transport. It uses a synthetic implementation of the documented API and provides no evidence of the external service's availability.
- Node and Python reached the public JSON routes without cookies. A PowerShell GET to the site received a Cloudflare browser challenge while the JSON POST returned the expected input error. Automated access may depend on the client and network.
- The first deployed receipt view returned HTTP 500 even though chat had succeeded. Replacing a database wildcard search with indexed point reads fixed it. A browser check of the Hindi flow showed one customer confirmation and two attempts sharing the same reference in Shipment details. These receipts belong to the simulator.
- A diagnostic comparison found an initial Worker fetch error. After binding the native transport correctly, an invalid test key produced the same 401 from the public eval route and the sandbox. This establishes outbound connectivity and error propagation only.

## Additional cases outside the sample pack

The first 31 [recovery checks](../tests/recovery.test.mjs) included multilingual unavailability, informal confirmations, refusal of a return, private payment codes, disputed bookings and late replies. The previous build passed just three. The initial fix for future absence also rejected eight past-tense explanations in the original replay. Separate past-tense handling restored those eight, with additional Hindi and Hinglish regressions. The suite also checks that an HTTP success containing an explicit rejection cannot produce a rescue.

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
