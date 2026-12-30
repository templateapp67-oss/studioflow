# Khushi — original Dograh voice with live Builder context

Existing public Dograh workflow 16972 uses Gemini Live / Kore. Do not change the voice, model, embedding domain list, or public reception workflow while configuring the Builder tool.

The new isolated www Builder character uses dedicated workflow 17203, with the same Gemini Live / Kore voice, and starts/stops the headless Dograh widget on a real click. The iframe never gets form values, images, customer details or Supabase session tokens; it receives a short-lived random read capability. The signed-in parent continuously replaces approved redacted Builder context. The Worker durable object expires pixels after 18 seconds without a heartbeat, tombstones stopped sessions, enforces owner-bound writes and bounded reads. Tool responses expose only catalog labels/status and optional server-generated design advice. Booking and payment steps expose stage identification and generic safe advice only, so the call can continue. This is a scoped design render, not desktop/tab capture.

Builder workflow 17203 v2 draft now has the separate headless embed and tool attached to Greeting and Website Builder Guidance. Public workflow 16972 is unchanged. Provider configuration remains a draft pending acceptance; the following contract must be verified with a real call:
- HTTP API tool: POST https://nexorasalon.online/api/khushi-live-view/read (use the actual isolated preview HTTPS host for preview).
- JSON parameters `session` (the exact initial_context.builder_session for the current call; never ask caller or disclose it) and `question` (latest screen guidance question, without private details). Tool name: get_live_builder_view.
- Only invoke when initial_context.booking_checkout_scope is builder_live. On every current-screen, design, field or next-step request invoke the tool, never reuse earlier results; answer using exact section/field labels. If unavailable, say no current safe view. If designSeen is false, never claim pixel recognition. Public and tenant scope remain read-only and retain their existing booking rules. No tool can edit/publish/pay.
- Update conflicting builder screen statements on the workflow's draft nodes only for builder_live; public scope still cannot see Builder screens. Attach tool to every conversational node that handles builder help. Keep v8 settings intact until reviewed.
- Enable Worker runtime variable KHUSHI_DOGRAH_LIVE_ENABLED=1 only after the tool is attached and verified; otherwise the canonical Builder displays a disabled character, never substitutes browser speech. The old isolated localhost fixture is not an acceptance test of Dograh.
- Before any merge: run verified preview with original provider, actual microphone, moving between Business details, template and logo/gallery, next step, stop/expiry, private-stage stage-only guidance (no DOM, field, or image capture), and homepage inside NEXORA. No claim of live provider success from fixture tests.

The Worker binding requires one new SQLite-backed Durable Object migration. No production database migration or provider keys are added. Current code is fail-closed until the provider tool and preview are verified. 

Builder visual inference defaults to `gemini-3.1-flash-lite` (the separate image model, not the Dograh voice model). Optional server-only `GEMINI_KHUSHI_VISION_MODEL` overrides the primary. On timeout, unavailable or empty/unsafe response, one distinct `GEMINI_TEXT_MODEL` (default `gemini-3.8-flash`) fallback is attempted within the bounded tool deadline. Authorization failures are not retried. The read handler still rechecks the view revision and never claims pixel recognition without safe model output. Deterministic tests verify the combined response/fallback, not a live provider call.



## Verified preview and release conditions

- Isolated HTTPS QA of commit `1b05df6867e13cc5f1903e19b35c4f53647827bf`: real Dograh Run #902373 (69 seconds) correctly spoke the red artwork color, current Business section and next City field using live Gemini vision. Synthetic microphone speech was supplied to Chromium; physical microphone and every step as spoken dialogue were not tested. The temporary QA copy used the same Kore voice with a QA-only turn analyzer adjustment. Original workflow 17203 is still a draft; 16972 remains unchanged.
- The production feature stays disabled pending explicit release approval. Verify approved Builder agent/tool publication, server-side Gemini key, scoped Worker binding and activation variable on the intended target before enabling. Do not deploy from this audit.
- Session audit: expiry rejects late writes even before the durable-object alarm runs; authenticated close has a separate bounded write budget and remains allowed with the feature kill switch off. Sign-out requests revocation with the previous token before clearing it; expiry remains the fallback if the network or authentication rejects revocation. Dragged character stays in the viewport on resize. Initial stage-only writes are not duplicated.


## Release wiring prepared (not deployed)

The reviewed PR now explicitly carries `KHUSHI_DOGRAH_LIVE_ENABLED=1` in `wrangler.jsonc`, so the existing protected Cloudflare deployment will not accidentally ship a permanently disabled character. This changes only the pending branch, not production. Publish the dedicated Builder workflow 17203 with the reviewed current-screen tool and verify its endpoint plus the existing server-side Gemini configuration before merging. Do not merge this revision until these prerequisites and physical-microphone acceptance have been satisfied. Public workflow 16972 is unaffected.


## Field completion and next-step guidance

The safe read response provides named visible empty/filled fields, optional-photo and optional-email flags, a specifically requested field, and the next visible eligible field or exact editor footer action. The public owner profile/photo upload and explicitly marked public salon contact fields are recognized from closed catalog IDs and presence bits, not from the entered contact values. Brand image upload controls report saved-image presence rather than the hidden file chooser's temporary value. Blank/status and next-field questions do not wait for Gemini image inference; design/color questions still use the approved image frame. A missing field in the response may be below the fold; it is not evidence that the field does not exist or that the whole step is complete. User action remains required for every edit and for publishing.

## Completion before Continue

Onboarding uses whole-step workspace validation, independent of scroll position, to disable Continue and prevent its handler from advancing when required content is blank, invalid or a tracked image upload is unfinished. The owner editor's sequential Next button checks the core content requirements for the current editing step; back and direct editing navigation remain available. The public profile photo is now required in onboarding, as are the logo and a gallery image on the branding step. Explicitly optional email and social links remain optional; payment setup remains restricted. Private booking/payment stages never send per-field completion data. The live voice read includes only allowlisted missing-field IDs and a busy flag, not actual values, and refuses to recommend navigation until the whole-step status confirms readiness. No AI action automatically changes a step, publishes, or pays.
