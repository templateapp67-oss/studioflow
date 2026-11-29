# NEXORA Phase 04 database architecture

Migration `20261129094002` adds the private `studioflow_commercial` schema. It creates no plan, pricing, consent, booking or payment records. Existing callers continue to use their current pricing, owner, booking and payment tables.

| Record | Contract |
| --- | --- |
| Plan versions | Immutable plan and entitlement version per billing period. The optional catalogue reference links to the existing public pricing presentation. Each accepted term pins the applicable feature grants and limits. |
| Policy versions | Immutable rules with an approval reference. Use a new version for any change. The Phase 03 register controls which business rules can be activated. |
| Workspace terms | The canonical tenant key is `studioflow_accounts.user_id`. Each term pins a plan and policy version. The latest effective term supersedes prior ones. At expiry, earlier entitlements stay inactive. Legacy workspaces with no term still use the existing application path. |
| Booking snapshots | One immutable quotation per canonical `studioflow_bookings.id`, with verified workspace mapping, pinned policy, payment method and integer-paise totals and allocations. The optional term must belong to the same workspace. App code should write the snapshot once the payment method is final, in the same transaction as the applicable reservation or order preparation. |
| Payment and earnings | Keep booking capture, attempts and refunds in the existing order and refund tables. Record subscription captures and refunds separately with provider deduplication and cumulative refund limits. Post booking earnings only from verified captures that match the frozen split. Reversals reference processed refunds and are bounded by the original allocation and the amount refunded. An earnings entry records an allocation or reversal for reconciliation. Settlement and bank credit require their later workflows. |
| Consent and audit | Append the authenticated actor ID, policy version and named purpose where relevant. Record withdrawals as new events. Keep consent records distinct from access and finance audit events. |

Eight new tables enable RLS. Only the server service role has schema access and direct insert/read privileges. The schema is private and accessed through trusted database connections. Any future Data API function must verify the caller's workspace before returning or writing records. Do not expose the schema to browser roles.

Writers must verify provider evidence, use stable provider references or request keys and compare any prior row before treating a retry as successful. Keep paid-term activation and its verified payment record in the same transaction. Use read committed isolation for refund and earning reversal transactions. The locking guards serialize cumulative checks. Restrict actor and evidence fields to identifiers and omit raw payment secrets and personal data. The retention and account-deletion procedure must account for restricted history references before enablement.

## Verify and release

- `node scripts/verify-commercial-foundation.mjs` exercises migration replay and empty-state rollback, tenant and grant isolation, immutable snapshots, expiry, payment/refund constraints, earnings, consent and audit.
- `node scripts/verify-postgres-booking-concurrency.mjs` exercises booking concurrency and concurrent subscription refunds using a disposable loopback PostgreSQL server.
- Rehearse the migration on the isolated hosted staging project before release. Compare the resulting grants and tenant bindings with the repository checks. Existing contracts must still resolve through their current paths.
- The [rollback SQL](../supabase/rollback/20261129094002_studioflow_commercial_foundation_rollback.sql) removes the empty schema after taking locks and checking for records. Once writers have created history, preserve the records and use a reviewed forward migration.

The [Phase 03 decision register](NEXORA-PHASE-03-DECISION-REGISTER.md) governs activation. This migration contains no production policy defaults or new runtime checkout and settlement writers.
