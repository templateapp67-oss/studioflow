# Single Nexora public assistant

The production Dograh voice embed remains unchanged. Its native Floating Widget is the only public voice call button. The first-party UI adapter removes the duplicate custom launcher, hides the marketing booking card, and provides concise microphone/connection status when a call fails. Verified salon storefronts retain their existing secure booking link; no real appointment or payment is performed in the voice call. Signed-in Builder keeps the separate consent-based visual guide. No browser screen is shared on marketing pages.

The route-scoped microphone and CSP policy now matches the public marketing paths. Private, authenticated and preview routes remain denied. Browser permission remains under user control. The remote Dograh workflow scope prompts require a reviewed configure/publish of the existing workflow after merging. No credentials or remote settings are changed by this patch.

Verify with the Dograh loader and agent-config regressions, security policy regression, full CI, then check the live marketing homepage and pricing page: exactly one voice button, no booking card on page load, working retry, and no screen-share control outside the Builder. Test allow and deny microphone permission separately.
