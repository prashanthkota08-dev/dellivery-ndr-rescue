# Five-minute walkthrough

## Show the decision before showing the code

1. Open the [desk](https://dellivery-ndr-rescue-desk.almondmarshmallow16.chatgpt.site). Each browser gets a synthetic queue. Select **New chat → Address issue** and open **Customer chat**. Send “Flat 8, Lake Road, near Central School, PIN 11001”. The five-digit PIN is rejected. Send “110016” and then “Haan sahi hai”. The agent retains the address, switches language, asks for consent and records one outcome. Return to the inbox and inspect the timeline.
2. Start **Not reachable → Lose the first write response**. Ask for “Sunday morning”. Show the constraint. Tap a valid date and time, then change the slot before confirming. Check the matching references beside **No receipt** and **HTTP 200**. Explain why the simulator counted one stored change after two requests. State which part is simulated.
3. Start **No reply**. Show the reminder at 15 seconds and handoff at 30 seconds. Select **Review → Take over → Propose fix**. Decline the first suggestion in customer chat. Show that a later yes cannot revive it. Propose again, then type STOP. Only the opt-out acknowledgement should appear. Show that the desk can no longer send.
4. Open **Insights**. Explain why a return can be resolved, why a request to re-attempt is provisional and why final scans matter. The 20 demo shipments are synthetic and change as the desk is used.
5. For integration, use **Demo data** to open the sandbox connection. Enter a disposable tenant key and an open AWB. The key alone shows the tenant’s existing desk and enables **Open AWB → Import up to 10 open NDRs**. After a confirmed change use **Check TMS record**. Cross-check the original shipment timeline for that NDR. The interface never needs a real customer’s number.

## If Ritu asks about a wrong reschedule

Show the incident live. In a booked chat, select **Report a problem**. Open **Review**, confirm the original slot and inspect the write references. Take over, ask the customer which slot they intended, and show that a second proposal is disabled. Log the handoff only after the simulated dispatch conversation. The handoff records what the operator did and does not cancel the original run.

> “The booking was wrong. I’m taking this shipment out of automation and checking the customer’s exact words, the proposed date in IST, what they confirmed, and what the courier sees. I’ll ask dispatch to hold the incorrect run and protect the courier from a duplicate-attempt penalty. I won’t send another booking while the first is uncertain. I’ll give you the affected count and next update within 30 minutes.”

Then check the NDR, confirmation, request identity and shipment history. Distinguish a language or date error from a lost response. The sandbox exposes no undo endpoint. Use the authorised dispatch process to correct an existing booking and reconfirm with the customer only if contact is allowed. Pause the affected automation, look for other matching cases and add the incident as a replay test. Restore traffic after manual review of the corrected cohort.

## Decisions to defend

- **Polling.** A complete sweep is 40 pages. At 30 calls per minute, reserve capacity for customer writes, resume the cursor on errors and rescan from page one for a changing list. Track the age of the oldest uncontacted NDR.
- **Small local model.** The narrow task benefits from multilingual similarity matching, explicit extraction and bounded responses. Ambiguous time, missing house number or unsupported policy should cost one more turn. Review novel phrasing before extending coverage.
- **Voice as a separate opt-in.** Try **New chat → Voice call**. Open Customer chat and stay silent for 16 seconds. Answer, press 2 and show the desk referral. The public demo uses a browser call. A dedicated phone test requires prior consent and a configured Twilio account. Include carrier charges when costing a rollout.
- **No automatic rerouting.** A changed address or payment mode is a single TMS action. It does not imply a second booking. Validate downstream courier behaviour before combining actions.

## Week one

Use a separate demo booking to show **Simulate final scan → Returned to origin**. The accepted count stays fixed. Rescue credit falls. Compare **Final delivery outcomes** and **Dispatch follow-up** in Insights. Explain why a final scan for one checked shipment cannot establish an overall reduction in RTO.

Start with a matched control and a small treatment group. Reconcile every write with the courier timeline on day one. Daily, report time-to-first-contact, replies, proposals, confirmations, accepted writes, oldest pending age, handoffs, opt-outs, language mismatch and cost per provisional rescue. Sample refusals and every uncertain write. Investigate 429s, 5xx bursts and missing scans. Freeze affected flows on duplicate bookings or post-STOP contact. Report mature RTO, re-attempt success and cost per incremental delivery once the observation window closes.
