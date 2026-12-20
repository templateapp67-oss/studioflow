# Independent E2E Audit — 2026-12-17

## Snapshot status and scope

The original independent audit snapshot recorded **317 migration sources, 299 applied-history versions, and 18 pending**. Those figures describe the earlier snapshot only; they are not a fresh production query or a current reconciliation.

The current checked-in ledgers record **326 migration sources, 302 applied-history versions, and 24 pending** (16 restored-history entries plus 8 supplemental entries). Within the current pending set, **9 are owner-review holds** and **15 are approved-pending-apply**. These are repository records, not fresh live confirmation. See `docs/audits/2026-12-17-pending-migration-release-plan.md` for the current staging-first gates, reconciled ledger counts, and owner actions.

This audit reviews repository code, checked-in ledgers, verification scripts, and the available earlier read-only evidence. It does not establish that every currently pending migration is absent from production, prove live production schema parity, or authorize a deployment. The original snapshot's live query and findings below are retained only as historical evidence and are labeled accordingly.

## Historical verification evidence — original snapshot only

At the time of the original audit, the read-only production query reported **299 applied versions through `20261218135528`**. It also identified `20261218131716`, `20261218134235`, and `20261218135528` without executable local migration sources. That query belongs to the original 317/299/18 snapshot; it has **not** been rerun to reconcile all 24 entries in the current checked-in pending set.

The original verification counted **18 pending entries**, comprising 10 restored-history entries and 8 supplemental entries in that snapshot. These historical counts must not be interpreted as the current pending inventory. Four reported drafts, `20261217110000` through `20261217140000`, remain classified for owner review in the current plan. The current plan also holds `20261218135529` and `20261218135545` through `20261218135548` for review; `20261218135541` through `20261218135544` remain pending. These classifications are planning gates, not apply authorization.

The history verifier checks repository source files against the checked-in ledger and its explicit four-file legacy pre-hotfix allowlist. The WhatsApp release-plan verifier validates the checked-in release metadata and owner-gated classification. Passing these offline checks does not establish live production history, schema parity, staging replay, or authorization to apply any migration.

## Ordering and release risks

The release plan records that `20261217120000` logically depends on `20261218135529` even though its timestamp sorts earlier. Do not infer safe execution order from filenames alone. The current owner-approved staging plan must be followed, and any migration-history or dependency discrepancy must be resolved before a release decision.

The repository's production `apply_and_deploy` flow applies every unapplied migration, while strict parity checks run after database push. This audit does not authorize that flow. No production, Auth, or Edge changes were made as part of this planning work.

Other release gates recorded in the plan include verification of the WhatsApp worker token and approved Meta template before reminder deployment. Ziya `loyalty_rewards` remains quarantined. An offline inventory cross-referenced 32 RPCs and eight relations; this is source inventory only, not live schema verification.

## Recommended next steps

1. **Migration owner:** confirm the intended production history from an authorized, read-only production query. Reconcile all 24 checked-in pending entries against that result; do not reuse the earlier 299-version query as current evidence.
2. **Migration owners:** resolve the nine owner-review holds, including the reported `.17110000`–`.17140000` drafts, `.18135529`, and `.18135545`–`.18135548`. Confirm source availability for production-only versions and document the ordering dependency involving `.17120000` and `.18135529`.
3. **Release owner:** identify and authorize a separate non-production staging target. Replay the approved migration order there, inspect the result, and run live schema parity before considering production. No authorized staging target was identified during this audit.
4. **WhatsApp owner:** verify the worker token and approved Meta-template configuration before enabling reminders. Keep `loyalty_rewards` quarantined until its owner and release gates are resolved.
5. **Release approvers:** review the staging evidence, the migration-history reconciliation, and the owner decisions before making any deployment decision. This audit and its offline checks do not approve deployment.

## Current status

**Release remains blocked.** The checked-in ledger is useful for planning but is not a fresh production reconciliation; the full current pending set has not been rechecked against production; and no authorized staging target was found. No migration was applied and no production, Auth, or Edge change was made.
