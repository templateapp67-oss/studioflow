import React, { useEffect, useState } from 'react';
import type { DaySchedule, SalonBranch, SalonProfile, Stylist } from '../types';
import { CATEGORY_TEMPLATES } from '../categoryTemplates';
import { supabase } from '../lib/supabase';

const DAYS: DaySchedule['day'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
const starterProfiles = Object.values(CATEGORY_TEMPLATES).flatMap(template => template.stylists);
function isDemoProfile(person: Stylist): boolean {
  if (typeof person.isTemplateSeed === 'boolean') return person.isTemplateSeed;
  // Older workspace snapshots do not have the seed flag. The exact starter
  // identity distinguishes them from an owner-created professional with the same name.
  return starterProfiles.some(seed => seed.id === person.id && seed.name === person.name && seed.role === person.role);
}

type Location = Pick<SalonBranch, 'id' | 'name' | 'isActive'>;
interface Props {
  ownerId?: string;
  profile: SalonProfile;
  setProfile: React.Dispatch<React.SetStateAction<SalonProfile>>;
  branches?: SalonBranch[];
  stylists: Stylist[];
  setStylists: React.Dispatch<React.SetStateAction<Stylist[]>>;
  onLocationSetup?: () => void;
}

export const BranchStaffScheduleEditor: React.FC<Props> = ({ ownerId, profile, setProfile, branches, stylists, setStylists, onLocationSetup }) => {
  const [lookup, setLookup] = useState<{ ownerId: string; rows: Location[]; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [branchId, setBranchId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [blockScope, setBlockScope] = useState<'salon' | 'branch' | 'staff'>('staff');
  const [blockKind, setBlockKind] = useState<'holiday' | 'closure' | 'blocked_slot'>('blocked_slot');
  const [blockBranchId, setBlockBranchId] = useState('');
  const [blockStaffId, setBlockStaffId] = useState('');
  const [blockStartDate, setBlockStartDate] = useState('');
  const [blockEndDate, setBlockEndDate] = useState('');
  const [blockFromTime, setBlockFromTime] = useState('');
  const [blockToTime, setBlockToTime] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [blockError, setBlockError] = useState('');
  const needsLookup = Boolean(ownerId && !branches?.length);
  useEffect(() => {
    if (!ownerId || !needsLookup) return;
    let current = true;
    const read = async () => {
      try {
        const { data, error } = await supabase.from('branches').select('id,name,is_active')
          .eq('site_id', ownerId).eq('is_active', true).order('created_at').order('id');
        if (error || !Array.isArray(data)) throw new Error('Location lookup failed');
        if (current) setLookup({ ownerId, rows: data.map(row => ({ id: row.id, name: row.name, isActive: row.is_active })) });
      } catch {
        if (current) setLookup({ ownerId, rows: [], failed: true });
      }
    };
    void read();
    return () => { current = false; };
  }, [ownerId, needsLookup, attempt]);

  const lookupReady = !needsLookup || lookup?.ownerId === ownerId;
  const activeBranches = (needsLookup ? (lookupReady ? lookup?.rows : []) : branches)?.filter(branch => branch.isActive) || [];
  const branch = activeBranches.find(item => item.id === branchId) || activeBranches[0];
  const staff = stylists.filter(item => !isDemoProfile(item));
  const stylist = staff.find(item => item.id === staffId) || staff[0];
  const save = (schedule: DaySchedule[]) => {
    if (!branch || !stylist) return;
    setStylists(current => current.map(person => {
      if (person.id !== stylist.id || isDemoProfile(person)) return person;
      const otherLocations = (person.branchSchedules || []).filter(item => item.branchId !== branch.id);
      return { ...person, branchSchedules: [...otherLocations, { branchId: branch.id, schedule }] };
    }));
  };
  const bookingBlocks = profile.bookingBlocks || [];
  const blockTimesEntered = Boolean(blockFromTime.trim() || blockToTime.trim());
  const blockFormValid = /^\d{4}-\d{2}-\d{2}$/.test(blockStartDate)
    && /^\d{4}-\d{2}-\d{2}$/.test(blockEndDate)
    && blockEndDate >= blockStartDate
    && (!blockTimesEntered || (clock.test(blockFromTime) && clock.test(blockToTime) && blockFromTime < blockToTime))
    && (blockScope !== 'branch' || Boolean(blockBranchId))
    && (blockScope !== 'staff' || Boolean(blockStaffId));
  const addBookingBlock = (event: React.FormEvent) => {
    event.preventDefault();
    setBlockError('');
    if (!blockFormValid) {
      setBlockError('Choose a valid date range, target and (when used) a valid start/end time.');
      return;
    }
    const entry = {
      id: crypto.randomUUID(),
      scope: blockScope,
      kind: blockKind,
      ...(blockScope === 'branch' ? { branchId: blockBranchId } : {}),
      ...(blockScope === 'staff' ? { staffId: blockStaffId, ...(blockBranchId ? { branchId: blockBranchId } : {}) } : {}),
      startDate: blockStartDate,
      endDate: blockEndDate,
      ...(blockTimesEntered ? { fromTime: blockFromTime, toTime: blockToTime } : {}),
      reason: blockReason.trim(),
    };
    setProfile(current => ({ ...current, bookingBlocks: [...(current.bookingBlocks || []), entry] }));
    setBlockStartDate(''); setBlockEndDate(''); setBlockFromTime(''); setBlockToTime(''); setBlockReason('');
  };
  const removeBookingBlock = (id: string) => setProfile(current => ({
    ...current,
    bookingBlocks: (current.bookingBlocks || []).filter(item => item.id !== id),
  }));
  return <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-3 sm:p-5" aria-label="Staff branch schedules">
    <h3 className="text-lg font-bold">Staff availability by location</h3>
    <p className="mt-1 text-sm text-gray-600">Set confirmed working days and hours in IST for each specialist and location. Assign services in the team editor. Publish the website after adding a new specialist so customers can book them.</p>
    {!lookupReady ? <p role="status">Loading booking locations…</p>
      : needsLookup && lookup?.failed ? <p role="status">Booking locations could not be verified. <button type="button" onClick={() => { setLookup(undefined); setAttempt(value => value + 1); }}>Retry locations</button></p>
      : !branch ? <p role="status">No active booking location. {onLocationSetup && <button type="button" className="underline" onClick={onLocationSetup}>Open location setup</button>}</p>
      : !stylist ? <p role="status">Add a real specialist in the team editor first. Template demo profiles cannot take live shifts.</p>
      : <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold">Location<select value={branch.id} onChange={event => setBranchId(event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm">{activeBranches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-xs font-bold">Specialist<select value={stylist.id} onChange={event => setStaffId(event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm">{staff.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
        <ScheduleForm key={JSON.stringify([ownerId, branch.id, stylist.id, stylist.branchSchedules, stylist.schedule])}
          schedule={stylist.branchSchedules?.find(item => item.branchId === branch.id)?.schedule
            ?? (activeBranches.length === 1 && !Array.isArray(stylist.branchSchedules) ? stylist.schedule : undefined)}
          onSave={save}/>
      </>}
    <section className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/40 p-3 sm:p-5" aria-label="Date-specific holidays and booking blocks">
      <h3 className="text-lg font-bold">Holidays, closures & blocked slots</h3>
      <p className="mt-1 text-sm text-slate-600">Add a full-day block or a time window. These blocks are checked by the same server-side availability and booking guard used by the website, Customer App, owner and receptionist.</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={addBookingBlock}>
        <label className="text-xs font-bold">Apply to
          <select value={blockScope} onChange={event => setBlockScope(event.target.value as typeof blockScope)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm">
            <option value="staff">One specialist</option><option value="branch">One location</option><option value="salon">Entire salon</option>
          </select>
        </label>
        <label className="text-xs font-bold">Block type
          <select value={blockKind} onChange={event => setBlockKind(event.target.value as typeof blockKind)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm">
            <option value="blocked_slot">Blocked time / unavailable</option><option value="holiday">Holiday</option><option value="closure">Salon / location closure</option>
          </select>
        </label>
        {blockScope === 'branch' && <label className="text-xs font-bold">Location
          <select value={blockBranchId} onChange={event => setBlockBranchId(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm">
            <option value="">Select location</option>{activeBranches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {blockScope === 'staff' && <label className="text-xs font-bold">Specialist
          <select value={blockStaffId} onChange={event => setBlockStaffId(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm">
            <option value="">Select specialist</option>{staff.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {blockScope === 'staff' && <label className="text-xs font-bold">Limit to location (optional)
          <select value={blockBranchId} onChange={event => setBlockBranchId(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm">
            <option value="">All locations</option>{activeBranches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <label className="text-xs font-bold">From date
          <input type="date" required value={blockStartDate} onChange={event => setBlockStartDate(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"/>
        </label>
        <label className="text-xs font-bold">To date
          <input type="date" required min={blockStartDate || undefined} value={blockEndDate} onChange={event => setBlockEndDate(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"/>
        </label>
        <label className="text-xs font-bold">Start time (optional; leave both blank for a full-day block)
          <input type="time" value={blockFromTime} onChange={event => setBlockFromTime(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"/>
        </label>
        <label className="text-xs font-bold">End time
          <input type="time" value={blockToTime} onChange={event => setBlockToTime(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"/>
        </label>
        <label className="text-xs font-bold sm:col-span-2">Reason (optional)
          <input maxLength={160} value={blockReason} onChange={event => setBlockReason(event.target.value)} placeholder="Holiday, personal leave, maintenance…" className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"/>
        </label>
        {blockError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{blockError}</p>}
        <div className="sm:col-span-2"><button type="submit" disabled={!blockFormValid} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Add availability block</button></div>
      </form>
      {bookingBlocks.length > 0 ? <ul className="mt-4 space-y-2">{bookingBlocks.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 text-sm">
        <span><strong>{item.kind.replaceAll('_', ' ')}</strong> · {item.startDate}{item.endDate !== item.startDate ? ` to ${item.endDate}` : ''}{item.fromTime && item.toTime ? ` · ${item.fromTime}–${item.toTime}` : ' · Full day'}{item.reason ? ` · ${item.reason}` : ''}</span>
        <button type="button" className="text-xs font-semibold text-rose-700 underline" onClick={() => removeBookingBlock(item.id)}>Remove</button>
      </li>)}</ul> : <p className="mt-3 text-xs text-slate-500">No date-specific blocks have been added.</p>}
    </section>
  </section>;
};

function ScheduleForm({ schedule, onSave }: { schedule?: DaySchedule[]; onSave: (days: DaySchedule[]) => void }) {
  const [days, setDays] = useState(() => DAYS.map(day => schedule?.find(item => item.day === day)
    ?? { day, enabled: false, fromTime: '', toTime: '', breaks: [] }));
  const [changed, setChanged] = useState(false);
  const invalid = days.some(day => {
    if (!day.enabled) return false;
    if (!clock.test(day.fromTime) || !clock.test(day.toTime) || day.fromTime >= day.toTime) return true;
    const breaks = day.breaks || [];
    return breaks.some((item, index) => {
      if (!clock.test(item.fromTime) || !clock.test(item.toTime)
        || item.fromTime >= item.toTime || item.fromTime < day.fromTime || item.toTime > day.toTime) return true;
      return breaks.some((other, otherIndex) => otherIndex !== index
        && item.fromTime < other.toTime && item.toTime > other.fromTime);
    });
  });
  const updateDay = (day: DaySchedule['day'], update: Partial<DaySchedule>) => {
    setDays(current => current.map(row => row.day === day ? { ...row, ...update } : row));
    setChanged(true);
  };
  return <form className="mt-4" onSubmit={event => {
    event.preventDefault();
    if (changed && !invalid) onSave(days);
  }}>
    {!schedule?.length && <p role="status" className="mb-3 text-sm text-amber-800">No schedule is saved in the workspace for this specialist and location. Enter the verified week. Saving replaces the schedule for this specialist at this location.</p>}
    <div className="space-y-3">{days.map(row => <div key={row.day} className="rounded-lg border border-slate-100 p-2">
      <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 text-sm">
        <label className="col-span-2 flex items-center gap-2 sm:col-span-1"><input type="checkbox" checked={row.enabled} onChange={event => updateDay(row.day, { enabled: event.target.checked })}/>{row.day}</label>
        <input type="time" aria-label={`${row.day} start`} disabled={!row.enabled} value={row.fromTime} onChange={event => updateDay(row.day, { fromTime: event.target.value })} className="min-w-0 rounded border p-1.5 disabled:bg-gray-100"/>
        <input type="time" aria-label={`${row.day} end`} disabled={!row.enabled} value={row.toTime} onChange={event => updateDay(row.day, { toTime: event.target.value })} className="min-w-0 rounded border p-1.5 disabled:bg-gray-100"/>
      </div>
      {row.enabled && <div className="ml-2 mt-2 space-y-2 border-l-2 border-amber-200 pl-3">
        <p className="text-xs font-semibold text-slate-600">Staff breaks · these times will not be bookable</p>
        {(row.breaks || []).map((item, index) => <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
          <input type="time" aria-label={`${row.day} break ${index + 1} start`} value={item.fromTime} onChange={event => updateDay(row.day, { breaks: (row.breaks || []).map((current, i) => i === index ? { ...current, fromTime: event.target.value } : current) })} className="min-w-0 rounded border p-1.5"/>
          <input type="time" aria-label={`${row.day} break ${index + 1} end`} value={item.toTime} onChange={event => updateDay(row.day, { breaks: (row.breaks || []).map((current, i) => i === index ? { ...current, toTime: event.target.value } : current) })} className="min-w-0 rounded border p-1.5"/>
          <button type="button" aria-label={`Remove ${row.day} break ${index + 1}`} className="rounded border px-2 py-1 text-xs" onClick={() => updateDay(row.day, { breaks: (row.breaks || []).filter((_, i) => i !== index) })}>Remove</button>
        </div>)}
        <button type="button" className="text-xs font-semibold underline" onClick={() => updateDay(row.day, { breaks: [...(row.breaks || []), { fromTime: '', toTime: '' }] })}>+ Add break</button>
      </div>}
    </div>)}</div>
    {invalid && <p role="status" className="mt-2 text-sm text-amber-800">Enter valid working hours and ensure each break is inside the shift and does not overlap another break.</p>}
    <button className="mt-4 rounded-lg border px-4 py-2 font-semibold disabled:opacity-50" type="submit" disabled={!changed || invalid}>Save weekly schedule</button>
  </form>;
}
