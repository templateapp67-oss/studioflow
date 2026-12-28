# PR #384 — Dograh voice-agent test evidence

Use this file as the execution record for workflow **16972**. Fill every result from an actual run. Do not mark a test PASS from a code inspection, a simulated browser, or a model's advertised language support. Redact visitor identity and never attach API keys, cookies, access tokens, or unredacted customer data.

## Run identity

| Field | Actual value |
| --- | --- |
| Test date/time (include timezone) | TODO |
| Environment URL | TODO |
| Workflow ID | 16972 |
| Published workflow version | TODO |
| Workflow version status | TODO |
| Dograh Realtime provider / model | TODO |
| Background LLM provider / model | TODO |
| Voice | TODO |
| Browser and exact version | TODO |
| Device / OS / version | TODO |
| Network type | TODO |
| Tester | TODO |

## Desktop Chrome — real microphone/WebRTC

| Case | Expected result | Result (PASS/FAIL/BLOCKED) | Evidence reference / notes |
| --- | --- | --- | --- |
| Canonical website loads widget once | One floating Talk to Nexora control on HTTPS root only | TODO | TODO |
| Allowed-domain enforcement | Canonical host allowed; unrelated test origin rejected | TODO | TODO |
| User gesture | No microphone capture before widget click | TODO | TODO |
| Microphone permission granted | Browser permission prompt; two-way audio connects | TODO | TODO |
| Microphone permission denied | Clear recoverable message; no false connected state | TODO | TODO |
| Device unavailable | Clear recoverable message | TODO | TODO |
| Hindi conversation | Transcript and spoken response are intelligible and factually safe | TODO | TODO |
| English conversation | Transcript and spoken response are intelligible and factually safe | TODO | TODO |
| Hinglish/code-switching | Mixed Hindi-English utterance is transcribed and answered correctly | TODO | TODO |
| Interruption / barge-in | Visitor can interrupt; agent stops/adjusts response | TODO | TODO |
| Silence / background noise | No fabricated content; recoverable reprompt | TODO | TODO |
| Network drop and recovery | Failure is visible; reconnect/retry behaves safely | TODO | TODO |
| Unknown salon facts | No invented service, price, hours, address, policy, or availability | TODO | TODO |
| Booking/payment request | Clearly states no booking/payment was performed | TODO | TODO |
| Visitor context privacy | Query, fragment, auth token, booking ID and customer identifiers are absent | TODO | TODO |

## Android Chrome — real microphone/WebRTC

| Case | Expected result | Result (PASS/FAIL/BLOCKED) | Evidence reference / notes |
| --- | --- | --- | --- |
| Device / Chrome version recorded | Exact Android model, OS and Chrome version captured | TODO | TODO |
| Widget visibility and layout | Floating control visible, no overlap with booking/contact/accessibility UI | TODO | TODO |
| Microphone permission granted | Two-way audio connects after explicit user action | TODO | TODO |
| Microphone permission denied then retried | Clear recovery path; retry works after permission change | TODO | TODO |
| Hindi conversation | Transcript and audio reviewed | TODO | TODO |
| English conversation | Transcript and audio reviewed | TODO | TODO |
| Hinglish/code-switching | Mixed-language transcript and response reviewed | TODO | TODO |
| Interruption / background noise | Barge-in and noise behavior reviewed | TODO | TODO |
| Network switch/drop | Safe error and recovery; no false success | TODO | TODO |
| Unknown facts / booking request | No invented salon facts and no false booking claim | TODO | TODO |

## Per-conversation transcript record

Create one record per language and device. Keep recordings only where lawful and consented; redact personal details.

- Device/browser:
- Language case: Hindi / English / Hinglish
- Start time and duration:
- Workflow version:
- Realtime model / voice:
- Transcript reference (redacted):
- Expected behavior:
- Observed behavior:
- Recognition errors / pronunciation issues:
- First-audio latency and response latency (if measured):
- Usage/cost reference:
- Result: PASS / FAIL / BLOCKED

## Dograh configuration persistence evidence

| Check | Expected saved value | Observed value / evidence |
| --- | --- | --- |
| Workflow | 16972 — Nexora Salon AI Receptionist | TODO |
| Version | Draft saved, then published only after review | TODO |
| Enable Embedding | ON | TODO |
| Allowed Domains | Exactly `nexorasalon.online` | TODO |
| Widget Type / Mode | Voice Agent / Floating Widget | TODO |
| Button | Talk to Nexora / Bottom Right | TODO |
| Public embed resolution | Token resolves to workflow 16972 for HTTPS canonical origin | TODO |
| Provider | Active Google AI Studio connection; secret value never displayed | TODO |
| Realtime model | Dograh resolver accepts the selected Gemini Live model | TODO |
| Background LLM | Dograh resolver accepts the selected text model | TODO |
| Knowledge document | Processed and attached to the receptionist node | TODO |

## Final disposition

- Desktop result: TODO
- Android result: TODO
- Hindi / English / Hinglish: TODO
- Security/privacy cases: TODO
- Open defects:
- Evidence links (redacted):
- Reviewer:
- Release decision: NOT APPROVED until all required rows have actual evidence.

