# Khushi — original Dograh voice with live Builder context

Existing public Dograh workflow 16972 uses Gemini Live / Kore. Do not change the voice, model, embedding domain list, or public reception workflow while configuring the Builder tool.

The new isolated www Builder character starts/stops the existing Dograh widget on a real click. The iframe never gets form values, images, customer details or Supabase session tokens; it receives a short-lived random read capability. The signed-in parent continuously replaces approved redacted Builder context. The Worker durable object expires pixels after 18 seconds without a heartbeat, tombstones stopped sessions, enforces owner-bound writes and bounded reads. Tool responses expose only catalog labels/status and optional server-generated design advice. This is a scoped design render, not desktop/tab capture.

Provider configuration must be a draft until an isolated deployed preview proves the tool works for the current realtime model:
- HTTP API tool: POST https://nexorasalon.online/api/khushi-live-view/read (use the actual isolated preview HTTPS host for preview).
- JSON parameters `session` (the exact initial_context.builder_session for the current call; never ask caller or disclose it) and `question` (latest screen guidance question, without private details). Tool name: get_live_builder_view.
- Only invoke when initial_context.booking_checkout_scope is builder_live. On every current-screen, design, field or next-step request invoke the tool, never reuse earlier results; answer using exact section/field labels. If unavailable, say no current safe view. If designSeen is false, never claim pixel recognition. Public and tenant scope remain read-only and retain their existing booking rules. No tool can edit/publish/pay.
- Update conflicting builder screen statements on the workflow's draft nodes only for builder_live; public scope still cannot see Builder screens. Attach tool to every conversational node that handles builder help. Keep v8 settings intact until reviewed.
- Enable Worker runtime variable KHUSHI_DOGRAH_LIVE_ENABLED=1 only after the tool is attached and verified; otherwise the canonical Builder displays a disabled character, never substitutes browser speech. The old isolated localhost fixture is not an acceptance test of Dograh.
- Before any merge: run verified preview with original provider, actual microphone, moving between Business details, template and logo/gallery, next step, stop/expiry, private-stage exclusion, and homepage inside NEXORA. No claim of live provider success from fixture tests.

The Worker binding requires one new SQLite-backed Durable Object migration. No production database migration or provider keys are added. Current code is fail-closed until the provider tool and preview are verified. 
