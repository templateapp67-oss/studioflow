# Phase 00 PR inventory

Snapshot on 10 December 2026 (IST). GitHub's opening search found #307 and #298. A subsequent refresh found #307 closed and merged by a separate GitHub action while this audit was running. #298 was the only open PR at the refreshed snapshot, and its branch had merged current main. The 9 December baseline `043c2d4aa5b62782969a4214b69aaa7cbd4fb642` is historical audit evidence with no release attestation.

| Snapshot | PR | Head | Merge base with snapshot main | Ahead / behind | Changed paths |
| --- | --- | --- | --- | --- | --- |
| Opening main [27761bf3](https://github.com/templateapp67-oss/studioflow/commit/27761bf3c41788550d6de9fa1ea3979941ba9c01) | [#307 stabilization draft](https://github.com/templateapp67-oss/studioflow/pull/307) | `6eca3946e377d07e923e9c6078ca7756f6749742` | `27761bf3c41788550d6de9fa1ea3979941ba9c01` | 1 / 0 | 1 |
| Opening main [27761bf3](https://github.com/templateapp67-oss/studioflow/commit/27761bf3c41788550d6de9fa1ea3979941ba9c01) | [#298 slot-pass history](https://github.com/templateapp67-oss/studioflow/pull/298) | `868df08d14c2fb6b6f30454d87c202f3f41cce04` | `76dae24ec9426b2829019f29de09b63ccd9e6e52` | 3 / 324 | 7 |
| Refreshed main [700082cd](https://github.com/templateapp67-oss/studioflow/commit/700082cddba0471a1d71f5b28ab85b9563ed2495) | [#298 slot-pass history draft](https://github.com/templateapp67-oss/studioflow/pull/298) | `8959c7e6bd4424b6aa2fc0b1f7abddbd5571c266` | `700082cddba0471a1d71f5b28ab85b9563ed2495` | 4 / 0 | 7 |

The #298 branch is `fix/phase02-slot-pass-history-retention`. The stabilization branch remains `chore/nexora-platform-stabilization`. [#307's merge](https://github.com/templateapp67-oss/studioflow/commit/700082cddba0471a1d71f5b28ab85b9563ed2495) added only its Phase 02 evidence file to main.

## Changed paths and dependencies

**#307** continued the dedicated stabilization branch after [#301](https://github.com/templateapp67-oss/studioflow/pull/301) and [#306](https://github.com/templateapp67-oss/studioflow/pull/306) merged. Its audited head added `docs/qa/nexora-stabilization/02-fix-evidence.md`. The application source and migration tree at that head match pinned main. The Phase 00 update continues on the same branch through a single draft PR.

**#298** depends on the booking-reference, receipt and migration contracts in main. Its original implementation predates the revisioned slot-pass lifecycle merged through [#302](https://github.com/templateapp67-oss/studioflow/pull/302). Any remaining requirements must be reconciled with that lifecycle. There is no dependency on #307 application code. The PR changes these paths:

- `docs/integrations/release-pending-migrations.json`
- `docs/integrations/restored-supabase-history.json`
- `docs/qa/nexora-phase-02-supabase-verification.sql`
- `docs/qa/nexora-phase02-reconciliation.md`
- `scripts/fixtures/booking-slot-pass-phase02.mjs`
- `scripts/verify-sql-migrations.mjs`
- `supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql`

| Audited head | PASS | FAIL or SKIPPED |
| --- | --- | --- |
| #307 | [CI](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142469), [security](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142450), [dependencies](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142448), [Render Bun](https://github.com/templateapp67-oss/studioflow/actions/runs/48527145378), [Supabase offline validation](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142280), [Render build and regression](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142472/job/149084751990) and [Render browser and health](https://github.com/templateapp67-oss/studioflow/actions/runs/48527142472/job/149087768985) | Hosted Supabase CLI and dry-run SKIPPED. |
| #298 opening head | [Security](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049723), [dependencies](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049760), [Render Bun](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049693) | [CI](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049733), [offline Supabase migration validation](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049681) and [Render build and regression](https://github.com/templateapp67-oss/studioflow/actions/runs/48229049779) FAIL. Hosted preview and browser follow-up jobs SKIPPED. |
| #298 refreshed head | [Security](https://github.com/templateapp67-oss/studioflow/actions/runs/48529949997), [dependencies](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950372), [Render Bun](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950182) | [Supabase Preview](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950290/job/149094458217), [Supabase Free Plan](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950227/job/149094458153) and [Windows release-mode contract](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950227/job/149094458708) FAIL on the malformed ledger. Supabase Preview skipped the subsequent offline SQL, RLS and hosted steps. [PostgreSQL concurrency](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950227/job/149094458523) PASS. [App CI](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950227/job/149094458744) failed at the required local regression/browser step. [Render build and regression](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950284/job/149094459334) FAIL at `npm test`, so the [browser and health job](https://github.com/templateapp67-oss/studioflow/actions/runs/48529950284/job/149097566051) SKIPPED. |

Historical PRs [#139 manual attendance](https://github.com/templateapp67-oss/studioflow/pull/139), [#169 auth hardening](https://github.com/templateapp67-oss/studioflow/pull/169), [#274 TEST-only voice](https://github.com/templateapp67-oss/studioflow/pull/274) and [#302 booking lifecycle](https://github.com/templateapp67-oss/studioflow/pull/302) are closed and merged. Their applicable code is included in the current main comparison.
