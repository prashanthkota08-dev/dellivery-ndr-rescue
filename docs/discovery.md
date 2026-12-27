# Dellivery NDR Rescue · Discovery note

**Decision for the pilot**
Start with first failed COD attempts for a small set of willing brands. Give the desk a safety queue and measure final courier outcomes. A customer saying yes is useful evidence of intent. Only a later delivery scan proves the parcel was saved.

## Who needs what

| User | Current problem | What changes |
| --- | --- | --- |
| Customer | Misses calls, may prefer another script, worries about payment links | Recognisable brand, short prompts, explicit confirmation and an immediate exit |
| Fatima’s 40-person desk in Gurugram | Spreadsheet calls reach about 35%. The courier may already have marked a return | Prioritise silence, disputed requests and uncertain writes. Take over with history |
| Courier and Karan’s TMS team | A duplicate booking can put one parcel on a run twice and penalise the courier | One stable key per NDR action, validation before writing and visible acknowledgement |
| Ritu and brand owners | Roughly 18% of COD first attempts fail. Each RTO costs ₹150–200 | See interventions, final delivery lift and cost per additional delivery |

## From failed attempt to decision

Today, a driver records a failure. The desk copies cases into a spreadsheet, calls manually and tries to change the shipment before return cut-off. No reliable webhook or precise cut-off was established on the call.

Poll the open feed and deduplicate by tenant, AWB and NDR ID. Start chat within 30 minutes of the failure. Use the recorded language, adapt to the reply and never guess a missing field. For an unreachable customer or deferred delivery, collect a day and one slot. For an address, collect house number, street, landmark and a serviceable six-digit PIN. For COD, offer prepaid via the TMS. For refusal, verify that return is really wanted. Read back the proposed change and act on clear confirmation.

One reminder after 60 minutes of silence, then queue for review at 120 minutes. These timings are pilot assumptions. Stop immediately on opt-out, end abuse politely, and withhold any claim of success while the transport response is uncertain.

If a customer disputes a confirmed booking, show the original slot and receipt to the desk, stop further automated changes, and record the dispatch handoff. A pending payment link needs follow-up. Neither case proves final delivery.

## How we decide after four weeks

| Measure | Definition and goal |
| --- | --- |
| RTO rate | Final returns / mature eligible shipments. Confirm the cohort behind Ritu’s 31% baseline before comparing with the target below 24% |
| Re-attempt success | Delivered on the next completed attempt / completed re-attempts, target above 70%. Track pending and never-attempted separately |
| Contact speed and response | Share with first outreach within 30 minutes, target 100% of eligible, unsuppressed NDRs. Track unique replies / contacted separately from the 35% phone reach estimate |
| Resolution time | Median first outreach to acknowledged TMS outcome under two hours. Track open age and p90 alongside it |
| Cost and safety | Count all message and review costs. Investigate above ₹10 per rescue. Zero duplicate bookings, post-STOP follow-ups and unsupported promises |

Randomly hold out a share of eligible shipments for the existing call workflow within brand, reason and region. Keep crossover cases in their assigned group. Compare equal follow-up windows and show counts and uncertainty. A seven-point improvement on 1,000 comparable shipments would avoid 70 returns or ₹10,500–14,000 gross freight, before intervention costs.

## Boundaries and risks

The five-day build uses web chat, four language modes and the test TMS. One prior-consent browser call is optional after silence. A carrier trial needs a separate approved recipient. Scope excludes real WhatsApp delivery, collecting payment details, changing cities, pricing concessions and compensating couriers. Re-attempts run today through +3 IST, excluding Sundays. Production needs confirmed hub cut-offs, a retention policy, operator identity, channel consent, and access to final scans. Review language errors by script and route ambiguous data to people. Pause a cohort on a duplicate booking or contact after STOP.
