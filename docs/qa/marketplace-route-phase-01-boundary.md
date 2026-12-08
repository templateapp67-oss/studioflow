# Marketplace Route Phase 01 — release boundary

- Marketplace Partner remains Coming Soon. Existing free, trial and paid subscription terms and checkout are unchanged.
- Private linked account mapping and owner allocation history are preparation only.
- The simulation worker requires test credentials, explicit simulation opt-in and live Route not enabled. It does not issue external transfer requests. A simulation is not a bank settlement.
- The due time is an internal 22:00 Asia/Kolkata marker, not a provider settlement guarantee.
- Before any future live release: verify provider approval, KYC, payment environment provenance, webhook authenticity and delivery, retries with ambiguous outcomes, refund/reversal reconciliation, actual bank settlement, and production migration/deployment. Do not enable live transfers or withdrawals until these gates pass.
- Migration is registered in the reviewed pending ledger; production application remains separately authorized. No new hosted Supabase project is required.
