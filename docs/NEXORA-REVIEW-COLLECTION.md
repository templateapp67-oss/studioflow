# NEXORA review collection — internal, not enabled

The public Reviews page intentionally contains no reviews, ratings or counts.
Before enabling review-request email, obtain owner approval of the sender,
consent/opt-out policy, review submission and moderation process, storage and
retention rules. No email is sent by this change.

Proposed workflow:
1. Select an active paid salon with at least 30 complete days of paid use; exclude trial, Free Forever, cancelled, refunded and unpaid accounts.
2. Require a verified owner email and consent under approved policy; respect suppression/unsubscribe. Create an idempotent invitation per salon.
3. Send a secure, expiring review link tied to the eligible salon; validate identity and authorization server-side.
4. Moderate genuine reviews without selecting based on sentiment. Obtain explicit permission to publish salon name, city, plan and text; retain consent and handle withdrawal.
5. Publish the first ten qualifying, consented reviews without fabricated ratings, identities or totals. Only after ten verified reviews may the owner approve accurate trust wording. Never synthesize reviews.
