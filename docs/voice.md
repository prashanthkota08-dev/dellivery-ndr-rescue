# Silent customers and voice follow-up

## Try it in the public demo

1. Choose **New chat → Scenario → Voice call**. Pick English, Hindi, Hinglish or Tamil. This synthetic scenario assumes the recipient previously agreed to one call. Start the chat and open **Customer chat**.
2. Leave the conversation unanswered. One inbox reminder is due after eight seconds. At sixteen seconds an incoming browser call appears in the customer tab and the case goes to Review. A brief refresh delay is normal. The incoming indicator is visual. Answer to hear the spoken menu. If a matching language voice is missing the browser can use English speech. Translated labels and keypad controls remain available.
3. Press **1** to resume chat, **2** for desk help, or **9** to opt out. None of these keys approves a booking, payment or return. The last option suppresses future contact and calls the opt-out path. Decline and unanswered calls stay with staff. The next delivery change still needs a separate confirmation.
4. Open shipment details to see the reminder source and the call timeline. The browser must be open to hear audio. No microphone, recording, phone number, carrier connection or real customer is involved in this scenario.

## Verify a reminder without opening the inbox

Run `node scripts/check-voice.mjs <base-url>` against a demo instance. The script creates a Hindi case, makes **no requests for 22 seconds**, then reads `GET /api/ops/{id}/delivery` for its own isolated desk. The read-only audit path does not run timers. It reads the encrypted record directly, including actual processing time, effective deadline and source. The test checks one saved reminder, a ringing call, a successful answer, a return to chat and rejection of a repeated choice.

The short hosted scenarios register background work when the conversation is created. The [Worker execution window](https://developers.cloudflare.com/workers/runtime-apis/context/) is limited, so a long wait is represented by a due time in the database. Standard pilot timing is one reminder after 60 minutes and desk review after 120 minutes. Timers use the same case lock as customer replies and operator commands. The Node service checks every five seconds. The Worker can also run its scheduled handler with a cron trigger.

A scheduled public demo sweep can POST an empty JSON object to `/api/jobs/reminders`. It processes at most six due waiting cases, using only server time. It cannot take message content, contact details or deadlines from a caller. It is unavailable on a dedicated phone deployment. GET returns the most recent sweep time in Unix milliseconds. Case reads remain a recovery path if an invocation is delayed. The processing time and the due time can differ. This is an inbox delivery, with no WhatsApp push or phone carrier receipt implied.

### Hosted pilot schedule

The public pilot has an hourly sweep scheduled through 31 January 2027 IST. An hourly sweep can be nearly an hour late even if every run succeeds. The short demo uses its own background tasks. The host's scheduled run and the HTTP endpoint should be monitored independently. For a busy queue use the Node service or a dedicated Worker trigger at a shorter interval.

## Optional phone pilot on Node

The [phone adapter](../telephony.mjs) uses the official Twilio SDK. The public demo, evaluation hooks and imported visitor shipments cannot place phone calls. Self-host the Node service on a stable HTTPS origin to use a real phone. A call may incur provider charges. Only enable a call for a consenting test recipient on a dedicated, authorised feed. Never use numbers from the supplied challenge dataset as live destinations.

- Install with `npm ci --ignore-scripts` on Node 24. Start with `ENABLE_PHONE=0`. Run `npm test` to exercise a test double, including signed provider callbacks. There is no external call in these tests.
- Store credentials outside the repository. Set `STORAGE_SECRET`, `TMS_API_KEY`, `OPS_TOKEN`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `VOICE_ORIGIN` (public HTTPS origin without a trailing slash), `VOICE_FROM` (voice-enabled sender), `VOICE_TO` (consenting +91 recipient) and `VOICE_CONSENT_AWB` (one exact shipment). Confirm outbound permissions and the selected speech voice in the provider account. Keep the origin stable and retain the default signed form callback format.
- Set `ENABLE_PHONE=1` before a new eligible NDR is first polled. Run `npm start`. The tenant key, shipment and digest of the normalised recipient number must all match. Only a silent case that reaches review can trigger the call. A key, number, URL or AWB in a browser request cannot enable a call. Do not import an arbitrary feed to test calling.
- The caller submits one [outbound call](https://www.twilio.com/docs/voice/api/call-resource) with a 25-second answer timeout. The signed answer webhook returns a generic [keypad menu](https://www.twilio.com/docs/voice/twiml/gather). The application [validates provider signatures](https://www.twilio.com/docs/usage/webhooks/webhooks-security) against the configured HTTPS URL, account and call identity before accepting a digit. No address, phone number or payment amount is included in the prompt. The call is never recorded by this application.
- A durable claim is saved before dialing. An ambiguous response is left for staff to verify in the provider console. The system avoids automatic redial. A new message, takeover or STOP suppresses a pending attempt. An active call gets a best-effort hang-up request. A failed termination is flagged in the timeline. Keep the service online through the end of any call. Disable further phone calls by setting `ENABLE_PHONE=0` and restarting the service.

The phone path is intentionally limited to one approved shipment per configuration. Provider answer rates, actual speech availability, call prices and consent management for larger cohorts require a real pilot. The sample cost estimate excludes voice charges.
