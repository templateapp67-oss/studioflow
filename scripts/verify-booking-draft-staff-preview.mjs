import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const source = readFileSync('src/components/BookingModal.tsx', 'utf8');
assert.match(source, /const draftPreviewStylists=React\.useMemo/, 'Draft preview must derive staff from the owner-provided roster.');
assert.match(source, /previewDraftSpecialists\(draftRoster,bookingServiceIds,profile\.businessType,selectedBranchId,services\)/, 'Draft preview must use the provenance-aware staff selector with its full catalogue.');
assert.match(source, /if\(isDraft\)[\s\S]*?published:false/, 'Owner drafts must show local staff without making a live specialist RPC call.');
assert.match(source, /specialistCheck!\.published[\s\S]*?draftPreviewStylists/, 'Unpublished sites must use draft-only staff for display.');
assert.match(source, /const canContinueToDateSlot=Boolean\(bookingServiceIds\.length&&specialistsReady&&specialistCheck!\.published&&eligibleStylists\.length\)/, 'A selected service and published staff are required to continue.');
assert.match(source, /!specialistCheck\?\.published/, 'Date slots and booking submission must require a published salon.');
assert.match(source, /Preview team from the salon dashboard/, 'The owner must see why draft staff are shown.');
assert.match(source, /View Profile|View full profile/, 'Staff details must remain behind an explicit profile action.');
assert.ok(source.includes('previewStylist.specializedTreatments'), 'Expanded profiles must include the editable treatment details.');
assert.ok(source.includes('previewStylist.education'), 'Expanded profiles must include the editable education details.');
assert.ok(source.includes('previewStylist.experienceYears'), 'Expanded profiles must include experience details.');
assert.match(source, /const isDraft = React\.useContext\(OwnerDraftBookingPreview\)/, 'Only the owner preview context enables the offline draft mode.');
const appSource = readFileSync('src/App.tsx', 'utf8');
assert.match(appSource, /entry\.stylists\.map\(s=>\(\{\.\.\.s,isTemplateSeed:true\}\)\)/, 'New workspaces must mark the template starter roster as demo staff.');
assert.match(appSource, /MENS_STAFF\.filter\([\s\S]*?map\(s=>\(\{\.\.\.s,isTemplateSeed:true\}\)\)/, 'Template 15 starter staff must be marked as demo staff.');
assert.match(appSource, /currentView==='preview'&&!clientPreview&&<OwnerDraftBookingPreview.Provider value=\{!published\}/,
  'The owner publish screen propagates publication state.');
assert.match(appSource, /currentView==='preview'&&clientPreview&&<OwnerDraftBookingPreview.Provider value>/,
  'Device preview uses the draft booking flow even when the owner already has a live website.');
const teamSource = readFileSync('src/components/TeamManagement.tsx', 'utf8');
assert.match(teamSource, /isTemplateSeed:false/, 'Owner edits must turn a sample profile into an owner-managed profile.');
const helperSource = readFileSync('src/lib/bookingSelection.ts', 'utf8');
assert.match(helperSource, /isTemplateSeed !== true/, 'Draft staff selector must exclude untouched template seed rows.');
assert.doesNotMatch(source, /commissionRate|accessRole/, 'Private staff permissions and commission must never appear in customer profiles.');

const bundle = await build({
  entryPoints: ['src/lib/bookingSelection.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64');
const { previewDraftSpecialists, localEligibleSpecialists } = await import(moduleUrl);

const team = [
  { id: 'all-services', name: 'Asha', businessType: 'hair_salon', status: 'Available', assignedServices: [] },
  { id: 'template-seed', name: 'Sample Stylist', businessType: 'hair_salon', status: 'Available', isTemplateSeed: true, assignedServices: [] },
  { id: 'owner-edited-seed', name: 'Owner Updated Stylist', businessType: 'hair_salon', status: 'Available', isTemplateSeed: false, assignedServices: ['cut', 'colour'] },
  { id: 'assigned-both', name: 'Meera', businessType: 'hair_salon', status: 'Available', assignedServices: ['cut', 'colour'] },
  { id: 'missing-service', name: 'Riya', businessType: 'hair_salon', status: 'Available', assignedServices: ['cut'] },
  { id: 'inactive', name: 'Nina', businessType: 'hair_salon', status: 'Inactive', assignedServices: [] },
  { id: 'busy', name: 'Tara', businessType: 'hair_salon', status: 'Busy', assignedServices: [] },
  { id: 'wrong-template', name: 'Dev', businessType: 'barber', status: 'Available', assignedServices: [] },
  { id: 'wrong-branch', name: 'Ira', businessType: 'hair_salon', status: 'Available', assignedServices: [], branchSchedules: [{ branchId: 'branch-b' }] },
];
const eligible = previewDraftSpecialists(team, ['cut', 'colour'], 'hair_salon', 'branch-a');
assert.deepEqual(eligible.map(staff => staff.id), ['all-services', 'owner-edited-seed', 'assigned-both'], 'Draft preview must exclude untouched template seeds while including owner-edited staff and respecting availability, services, branch and template');
assert.deepEqual(previewDraftSpecialists([], ['cut'], 'hair_salon'), [], 'An empty owner team must not fall back to demo/template staff');
assert.deepEqual(previewDraftSpecialists(team, [], 'hair_salon'), [], 'No service selection must not show an arbitrary roster');
assert.equal(team.length, 9, 'Preview filtering must not mutate the owner roster');

const catalogue = [{id:'cut'}, {id:'colour'}, {id:'old',status:'archived'}, {id:'inactive',isActive:false}];
const recoverable = [
  {id:'stale-only',name:'Stale',status:'Available',assignedServices:['missing','old','inactive']},
  {id:'mixed',name:'Mixed',status:'Available',assignedServices:['missing','cut']},
  {id:'all',name:'All',status:'Available',assignedServices:[]},
];
assert.deepEqual(localEligibleSpecialists(recoverable,['colour'],'',catalogue).map(st=>st.id),['stale-only','all'], 'Stale-only IDs recover; a mixed active mapping remains restrictive');
assert.deepEqual(localEligibleSpecialists(recoverable,['cut','colour'],'',catalogue).map(st=>st.id),['stale-only','all'], 'A bundle requires every service in a valid restriction');
assert.deepEqual(localEligibleSpecialists(recoverable,['cut'],'',catalogue).map(st=>st.id),['stale-only','mixed','all']);
assert.deepEqual(localEligibleSpecialists(recoverable,['colour']).map(st=>st.id),['all'], 'Without the full catalogue do not guess whether IDs are stale');

console.log('Booking draft staff preview and stale-only recovery verification passed.');
