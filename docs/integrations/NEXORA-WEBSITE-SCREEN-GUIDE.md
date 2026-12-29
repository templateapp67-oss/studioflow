# NEXORA Builder — Khushi

## One interaction, no guide panel

On signed-in website creation/editing screens and scoped owner preview, the original
NEXORA character is a single movable 56 × 56 control. Drag it to move; tapping it
starts the call and grants scoped Builder-view sharing together. The accessible
name and hover/focus hint explain microphone and approved screen context before
activation. The browser's microphone permission remains mandatory. A second tap
ends the call and sharing. No message panel, language/vision settings, separate
Share button, typed question form, forced reload or automatic welcome on page load.
The character changes appearance while listening, thinking and speaking. Only
a short, recoverable status is shown for an actual error.

After microphone permission succeeds, Khushi welcomes the user and listens.
The current approved Builder field context and visible approved design are
captured freshly for each spoken question. The authenticated Gemini conversation
endpoint receives a bounded safe map, approved field metadata, up to four
sanitized dialogue turns and, on allowed design stages, a bounded JPEG. It
can answer about the current section, empty/filled fields, layout and actual
approved logo/photos/template artwork, highlight a known control, and explain
the next step. Moving to another eligible step cancels obsolete responses
and resumes the active call; leaving the Builder or a restricted stage stops it.
No edit, navigation, booking, payment or publish is performed by the agent.

## Screen and provider boundary

The approved Builder region is rendered from live DOM geometry, catalog labels,
computed colors and actual approved visible media. It is a redacted visual
reconstruction, not a full browser screenshot. Raw form values, passwords,
OTPs, payment/contact/private areas, other websites/tabs, iframe contents and
desktop are excluded. External images not safely readable are omitted.
No screen or microphone data is captured before the deliberate click.
No transcript or captured image is persisted by the app. A stop aborts
in-flight local work; already submitted provider requests cannot be recalled.
The existing authenticated endpoint, size and stage validation and rate limits
remain unchanged. If a visual frame cannot be produced, the response is not
marked as vision. If live AI is unavailable, the character reports it rather
than pretending to have a live conversation.

Builder hardware speech input and synthesis remain browser-dependent. Hindi
(Hinglish) uses a known Indian female device voice where installed; the original
public Dograh provider and voice are not modified, and no claim is made that
Dograh receives this Builder vision or that its voice is used by this separate
first-party voice path. No browser permission is bypassed. The existing exact
first-party voice route remains supported; the character never reloads a
document to change permission policy.

## QA

Run node scripts/verify-website-screen-guide.mjs. The exact-commit desktop/mobile
browser fixture verifies one draggable character, no automatic audio, one-click
welcome, empty/filled field metadata, spoken questions and replies, actual
approved image pixel inclusion, private pixel exclusion, and stopping sharing.
The provider and microphone are simulated in CI. Before merging, verify the
actual configured provider, real microphone and acoustic voice on an authenticated
preview. Public homepage and Dograh configuration are out of scope.
