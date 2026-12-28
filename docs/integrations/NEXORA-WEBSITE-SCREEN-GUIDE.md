# NEXORA Website Screen Guide

## User-visible workflow
In the signed-in owner website creation wizard and website editor, choose **Guide me**. The panel automatically follows the current application-owned step (11 onboarding steps, 18 editor steps and preview/publish). It shows instructions in Hindi or English; **Listen** reads them aloud and the optional voice switch announces the next step and answers. Ask a question about the current workflow. If the configured Gemini service is reachable, it classifies the question into an allowlisted guide topic and intent; otherwise the same local guidance works without AI credentials. The app shows which source was used.

Khushi introduces herself, mentions all four public enquiry roles, and explains the current-step website guide. The public Dograh assistant handles role enquiries separately. The guide gives the approved farewell only for a standalone ending request, not a follow-up question. Voice playback remains opt-in.

This is functional screen-state awareness, not pixel/screenshot vision or desktop screen sharing. It integrates into the first-party owner workspace rather than injecting the public Dograh widget into a signed-in session. Every edit, click, save, payment and publish remains a user action. Template-specific customizer overlays and account/business-tool screens intentionally do not expose the guide.

## Privacy boundary
- Only an explicit website step enum and coarse screen status are used. No DOM scanning, screenshot API, display/desktop capture, browser tab access, URL scraping, form value extraction, password/payment access or automatic actions.
- Only a manually submitted question and step enum reach the authenticated same-origin guide endpoint. The request is size-limited, per-user rate-limited, obvious credentials/links/contact patterns rejected, unrecognised fields stripped, and replies restricted to known enum choices. Do not enter secrets or private customer details.
- Browser-native synthesis reads the curated answer. Optional browser speech recognition is available only when the browser and existing microphone permission policy permit it; the visitor must click, review the transcription and send it themselves. If denied, text input and spoken output still work. Existing private-route microphone-deny policy is not loosened.
- Closing the guide, leaving the editing surface, changing the step or hiding the tab cancels ongoing requests, speech and microphone sessions. No guide transcript or screenshots are persisted by the app.

## QA
Run `node scripts/verify-website-screen-guide.mjs` for the step coverage, scope, closed enums and privacy boundary. The existing AI endpoint hardening suite must verify unauthenticated access is denied. Full TypeScript/build/browser and live configured Gemini testing are release checks. Manual owner QA: open the guide and traverse all setup steps; compare the current screen label to the actual step; ask for help in Hindi/English; confirm a new step cancels stale answers; hide the tab and verify voice stops; confirm password/payments/CRM screens never expose the guide. Test offline fallback and browser microphone denial. No production publish or provider change is implied by passing offline checks.
