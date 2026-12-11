import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Workspace recovery contract audit.
 *
 * This protects the architecture boundary: IndexedDB/localStorage are only
 * user-scoped recovery copies; authenticated Supabase RPC + RLS + revision
 * merging remain authoritative for cloud state. The checks deliberately avoid
 * replacing the live persistence layer with a second database.
 */
const read = (path) => readFileSync(path, 'utf8');
const persistence = read('src/lib/workspacePersistence.ts');
const app = read('src/App.tsx');
const wizard = read('src/components/OnboardingWizard.tsx');
const dashboard = read('src/components/SaaSDashboard.tsx');

for (const token of [
  "openDB(DATABASE_NAME, DATABASE_VERSION",
  "createObjectStore(DRAFT_STORE)",
  "ownerId: string",
  "storageKey: string",
  "saveWorkspaceRecovery(",
  "readWorkspaceRecovery(",
  "clearWorkspaceRecovery(",
  "recoveryKey(ownerId, storageKey)",
]) {
  assert.ok(persistence.includes(token), `IndexedDB recovery contract includes ${token}`);
}
assert.ok(persistence.includes("value.ownerId !== ownerId"), 'a recovery record cannot be read across owners');
assert.ok(persistence.includes("value.storageKey !== storageKey"), 'a recovery record is scoped to its workspace key');

assert.match(app, /studioflow_draft_\$\{session\.user\.id\}/, 'local draft cache is partitioned by authenticated user');
assert.ok(app.includes("saveWorkspaceRecovery(session.user.id,cacheKey,value)"), 'autosave writes an owner-scoped IndexedDB copy');
assert.ok(app.includes("readWorkspaceRecovery(session.user.id,recoveryKey)"), 'offline account bootstrap restores IndexedDB recovery');
assert.ok(app.includes("await clearWorkspaceRecovery(session.user.id,cacheKey)"), 'successful cloud save clears stale device recovery');
assert.ok(app.includes("p_revision:revision.current"), 'cloud saves retain the existing revision precondition');
assert.ok(app.includes('revisionConflict(error)'), 'revision conflicts are still recognized');
assert.ok(app.includes('mergeWorkspace('), 'local/server conflicts continue through the existing three-way merge');
assert.ok(app.includes("setTimeout(save,800)"), 'cloud autosave remains debounced');
assert.ok(app.includes("addEventListener('pagehide',saveLocal)"), 'pagehide triggers an immediate local recovery write');
assert.ok(app.includes("addEventListener('focusout',onFocusOut)"), 'leaving a form field triggers local recovery and a sync attempt');
assert.ok(app.includes("addEventListener('online',save)"), 'queued edits retry when connectivity returns');
assert.ok(app.includes('Offline – Saved on this device'), 'offline status is explicit');
assert.ok(app.includes('Sync failed – Retry'), 'sync failures are not presented as saved');

assert.ok(app.includes("const safeViews:AppView[]=['owner','landing','wizard','preview','dashboard']"), 'restored navigation is restricted to approved workspace views');
assert.ok(app.includes('explicitEntry?requestedEntryView:restoredView'), 'explicit safe URL entry remains authoritative over stale saved navigation');
assert.ok(app.includes("stepStorageKey={`${cacheKey}_wizard_step`}"), 'wizard step storage key is owner-scoped');
assert.ok(app.includes('onTabChange={setDashboardTab}'), 'dashboard tab changes update the persisted workspace route');
assert.ok(app.includes('draftStorageKey={marketingDraftKey}'), 'campaign draft storage is owner-scoped');

assert.ok(wizard.includes('stepStorageKey?: string'), 'wizard accepts a persisted step key');
assert.ok(wizard.includes('creationSteps.some(step => step.id === stored)'), 'wizard restores only known step identifiers');
assert.ok(wizard.includes('localStorage.setItem(stepStorageKey, String(step))'), 'wizard writes step changes');

assert.ok(dashboard.includes('onTabChange?:(tab:string)=>void'), 'dashboard reports tab changes');
assert.ok(dashboard.includes('draftStorageKey?:string'), 'dashboard campaign storage is scoped by its parent');
assert.ok(dashboard.includes('localStorage.getItem(draftStorageKey)'), 'dashboard restores campaign text');
assert.ok(dashboard.includes('localStorage.setItem(draftStorageKey,marketingSms)'), 'dashboard saves campaign edits');

console.log('PASS: owner-scoped IndexedDB/local recovery, revision merge, safe route restore, builder step and dashboard drafts');
