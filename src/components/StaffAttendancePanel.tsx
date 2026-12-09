import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { SalonProfile, Stylist } from '../types';

type Props = { profile: SalonProfile; stylists: Stylist[] };
type Tab = 'today' | 'reports' | 'shifts' | 'leave' | 'history';
type RosterRow = { staff_key: string; staff_code: string | null; staff_name: string; staff_role: string; active: boolean };
type ShiftRow = { id: string; staff_key: string; weekday: number; shift_start: string; shift_end: string; break_minutes: number; is_weekly_off: boolean };
type AttendanceRow = {
  id: string; staff_key: string; attendance_date: string; status: string; check_in: string | null;
  check_out: string | null; active_break_started_at: string | null; break_minutes: number; worked_minutes: number; expected_minutes: number;
  late_minutes: number; overtime_minutes: number; method: string; notes: string;
};
type LeaveRow = {
  id: string; staff_key: string; start_date: string; end_date: string; leave_type: string;
  reason: string; status: string; created_at: string;
};
type SettingsRow = {
  owner_id: string; timezone: string; grace_minutes: number; overtime_after_minutes: number;
  default_shift_start: string; default_shift_end: string; default_break_minutes: number;
};
type AuditEventRow = { id: string; staff_key: string; attendance_id: string | null; event_type: string; method: string; occurred_at: string; actor_id: string | null; notes: string; metadata: Record<string, unknown> };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATUS_LABEL: Record<string, string> = {
  present: 'Present', late: 'Late', half_day: 'Half day', absent: 'Absent',
  on_leave: 'On leave', holiday: 'Holiday', weekly_off: 'Weekly off',
};

function indiaDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '00';
  return get('year') + '-' + get('month') + '-' + get('day');
}

function localDateTimeValue(value = new Date()) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function monthStart(month: string) { return month + '-01'; }
function daysAgoDate(days: number) {
  const today = indiaDate();
  const [year, month, day] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}
function monthEnd(month: string) {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10);
}
function timeLabel(value?: string | null) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(parsed);
}
function hoursLabel(minutes?: number) {
  const value = Math.max(0, Number(minutes) || 0);
  return Math.floor(value / 60) + 'h ' + (value % 60).toString().padStart(2, '0') + 'm';
}

function liveWorkedMinutes(row: AttendanceRow) {
  if (!row.check_in) return Number(row.worked_minutes || 0);
  const start = new Date(row.check_in).getTime();
  const end = row.check_out ? new Date(row.check_out).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return Number(row.worked_minutes || 0);
  const activeBreak = row.active_break_started_at
    ? Math.max(0, Math.floor((Date.now() - new Date(row.active_break_started_at).getTime()) / 60_000))
    : 0;
  return Math.max(0, Math.floor((end - start) / 60_000) - Number(row.break_minutes || 0) - activeBreak);
}
function csvValue(value: unknown) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function StaffAttendancePanel({ profile, stylists }: Props) {
  const [tab, setTab] = useState<Tab>('today');
  const [month, setMonth] = useState(() => indiaDate().slice(0, 7));
  const [registerDate, setRegisterDate] = useState(() => indiaDate());
  const [selectedStaff, setSelectedStaff] = useState('');
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [todayRecords, setTodayRecords] = useState<AttendanceRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [settings, setSettings] = useState<SettingsRow | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [captureLocation, setCaptureLocation] = useState(false);
  const [staffCodes, setStaffCodes] = useState<Record<string, string>>({});
  const [deactivateCandidate, setDeactivateCandidate] = useState<string | null>(null);
  const [resolveCheckoutAt, setResolveCheckoutAt] = useState(() => localDateTimeValue());
  const [resolveNotes, setResolveNotes] = useState('Missed check-out corrected by salon owner');
  const [shiftDay, setShiftDay] = useState('1');
  const [shiftStart, setShiftStart] = useState('10:00');
  const [shiftEnd, setShiftEnd] = useState('19:00');
  const [shiftBreak, setShiftBreak] = useState(60);
  const [weeklyOff, setWeeklyOff] = useState(false);
  const [leaveStart, setLeaveStart] = useState(indiaDate());
  const [leaveEnd, setLeaveEnd] = useState(indiaDate());
  const [leaveType, setLeaveType] = useState('casual');
  const [leaveReason, setLeaveReason] = useState('');
  const [defaultStart, setDefaultStart] = useState('10:00');
  const [defaultEnd, setDefaultEnd] = useState('19:00');
  const [defaultBreak, setDefaultBreak] = useState(60);
  const [graceMinutes, setGraceMinutes] = useState(10);
  const [overtimeAfter, setOvertimeAfter] = useState(0);

  const invoke = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    const { data, error: invokeError } = await supabase.functions.invoke('staff-attendance', {
      body: { action, ...payload },
    });
    if (invokeError) throw new Error((data && (data as any).error) || invokeError.message || 'Attendance request failed.');
    if (data && typeof data === 'object' && 'error' in data && (data as any).error) {
      throw new Error(String((data as any).error));
    }
    return data as any;
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error('Please sign in to your salon owner account.');
      const ownerId = authData.user.id;
      const [rosterResult, shiftResult, recordResult, todayRecordResult, leaveResult, settingsResult, auditResult] = await Promise.all([
        supabase.from('salon_staff_attendance_profiles').select('staff_key,staff_code,staff_name,staff_role,active').eq('owner_id', ownerId).order('staff_name'),
        supabase.from('salon_staff_attendance_shifts').select('id,staff_key,weekday,shift_start,shift_end,break_minutes,is_weekly_off').eq('owner_id', ownerId),
        supabase.from('salon_staff_attendance_records').select('id,staff_key,attendance_date,status,check_in,check_out,active_break_started_at,break_minutes,worked_minutes,expected_minutes,late_minutes,overtime_minutes,method,notes').eq('owner_id', ownerId).gte('attendance_date', monthStart(month)).lte('attendance_date', monthEnd(month)).order('attendance_date', { ascending: false }),
        supabase.from('salon_staff_attendance_records').select('id,staff_key,attendance_date,status,check_in,check_out,active_break_started_at,break_minutes,worked_minutes,expected_minutes,late_minutes,overtime_minutes,method,notes').eq('owner_id', ownerId).eq('attendance_date', registerDate),
        supabase.from('salon_staff_leave_requests').select('id,staff_key,start_date,end_date,leave_type,reason,status,created_at').eq('owner_id', ownerId).gte('end_date', monthStart(month)).lte('start_date', monthEnd(month)).order('created_at', { ascending: false }),
        supabase.from('salon_staff_attendance_settings').select('*').eq('owner_id', ownerId).maybeSingle(),
        supabase.from('salon_staff_attendance_events').select('id,staff_key,attendance_id,event_type,method,occurred_at,actor_id,notes,metadata').eq('owner_id', ownerId).order('occurred_at', { ascending: false }).limit(250),
      ]);
      const firstError = [rosterResult.error, shiftResult.error, recordResult.error, todayRecordResult.error, leaveResult.error, settingsResult.error, auditResult.error].find(Boolean);
      if (firstError) throw new Error(firstError.message);
      setRoster((rosterResult.data || []) as RosterRow[]);
      setShifts((shiftResult.data || []) as ShiftRow[]);
      setRecords((recordResult.data || []) as AttendanceRow[]);
      setTodayRecords((todayRecordResult.data || []) as AttendanceRow[]);
      setLeaves((leaveResult.data || []) as LeaveRow[]);
      setSettings((settingsResult.data || null) as SettingsRow | null);
      setAuditEvents((auditResult.data || []) as AuditEventRow[]);
      if (settingsResult.data) {
        setDefaultStart(settingsResult.data.default_shift_start?.slice(0, 5) || '10:00');
        setDefaultEnd(settingsResult.data.default_shift_end?.slice(0, 5) || '19:00');
        setDefaultBreak(Number(settingsResult.data.default_break_minutes ?? 60));
        setGraceMinutes(Number(settingsResult.data.grace_minutes ?? 10));
        setOvertimeAfter(Number(settingsResult.data.overtime_after_minutes ?? 0));
      }
      setSelectedStaff((current) => current && (rosterResult.data || []).some((row: any) => row.staff_key === current && row.active)
        ? current : (rosterResult.data || []).find((row: any) => row.active)?.staff_key || '');
      setStaffCodes((current) => {
        const next = { ...current };
        for (const row of (rosterResult.data || []) as RosterRow[]) next[row.staff_key] = row.staff_code || '';
        return next;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance data could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [month, registerDate]);

  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  // The live owner workspace is the source of truth for current staff profiles.
  // Sync creates/updates records but never deletes historic attendance rows.
  useEffect(() => {
    let mounted = true;
    const syncRoster = async () => {
      const current = (stylists || []).filter((staff) => staff?.id && staff?.name?.trim())
        .map((staff) => ({ id: String(staff.id), name: staff.name.trim(), role: staff.role || 'Staff' }));
      // An empty list may mean the owner workspace is still hydrating; require an explicit action to deactivate everyone.
      if (!current.length) return;
      const { error: syncError } = await supabase.rpc('salon_staff_attendance_sync_roster', { p_roster: current });
      if (syncError && mounted) setError(syncError.message || 'Staff roster could not be synced.');
      if (mounted) await loadRef.current(true);
    };
    void syncRoster();
    return () => { mounted = false; };
  }, [stylists]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const matchingShift = shifts.find((shift) => shift.staff_key === selectedStaff && String(shift.weekday) === shiftDay);
    if (matchingShift) {
      setShiftStart(matchingShift.shift_start.slice(0, 5));
      setShiftEnd(matchingShift.shift_end.slice(0, 5));
      setShiftBreak(matchingShift.break_minutes);
      setWeeklyOff(matchingShift.is_weekly_off);
    } else {
      setShiftStart(defaultStart);
      setShiftEnd(defaultEnd);
      setShiftBreak(defaultBreak);
      setWeeklyOff(false);
    }
  }, [selectedStaff, shiftDay, shifts, defaultStart, defaultEnd, defaultBreak]);

  const today = registerDate;
  const isCurrentDay = registerDate === indiaDate();
  const todayRows = todayRecords;
  const todayMap = useMemo(() => new Map(todayRows.map((row) => [row.staff_key, row])), [todayRows]);
  const activeRoster = roster.filter((row) => row.active);
  const inactiveRoster = roster.filter((row) => !row.active);
  const presentCount = todayRows.filter((row) => ['present','late','half_day'].includes(row.status)).length;
  const lateCount = todayRows.filter((row) => row.status === 'late').length;
  const absentCount = todayRows.filter((row) => ['absent','on_leave'].includes(row.status)).length;
  const overtimeCount = todayRows.filter((row) => row.overtime_minutes > 0).length;

  const withLocation = async () => {
    if (!captureLocation || !navigator.geolocation) return {};
    return await new Promise<Record<string, number>>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: position.coords.accuracy,
        }),
        () => resolve({}),
        { enableHighAccuracy: true, timeout: 4000, maximumAge: 60_000 },
      );
    });
  };

  const punch = async (staffKey: string, punchAction: 'check_in' | 'check_out' | 'break_start' | 'break_end') => {
    setBusy(true); setError(''); setNotice('');
    try {
      const location = await withLocation();
      await invoke('manualPunch', { staffKey, punchAction, ...location });
      setNotice((roster.find((row) => row.staff_key === staffKey)?.staff_name || 'Staff') + ' — ' + punchAction.replaceAll('_', ' ') + ' saved.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance could not be saved.');
    } finally { setBusy(false); }
  };

  const deactivateEmptyRoster = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: syncError } = await supabase.rpc('salon_staff_attendance_sync_roster', { p_roster: [] });
      if (syncError) throw syncError;
      setNotice('All staff profiles were deactivated in the attendance roster. Historical attendance records are kept.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance roster could not be updated.');
    } finally { setBusy(false); }
  };

  const markStatus = async (staffKey: string, status: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await invoke('manualStatus', { staffKey, attendanceDate: registerDate, status, notes: 'Marked by salon owner' });
      setNotice('Attendance status updated.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance status could not be updated.');
    } finally { setBusy(false); }
  };

  const deactivateStaff = async (staffKey: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await invoke('deactivateStaff', { staffKey });
      setDeactivateCandidate(null);
      setNotice((result?.staffName || 'Staff member') + ' deactivated. Their attendance history is retained.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Staff profile could not be deactivated.');
    } finally { setBusy(false); }
  };

  const reactivateStaff = async (staffKey: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await invoke('reactivateStaff', { staffKey });
      setNotice((result?.staffName || 'Staff member') + ' reactivated.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Staff profile could not be reactivated.');
    } finally { setBusy(false); }
  };

  const resolveOpenShift = async (staffKey: string) => {
    if (resolveNotes.trim().length < 3) {
      setError('Enter a short reason for the missed check-out correction.');
      return;
    }
    const parsedCheckout = new Date(resolveCheckoutAt);
    if (!resolveCheckoutAt || Number.isNaN(parsedCheckout.getTime())) {
      setError('Choose a valid check-out date and time.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await invoke('resolveOpenShift', {
        staffKey,
        attendanceDate: registerDate,
        checkOutAt: parsedCheckout.toISOString(),
        notes: resolveNotes.trim(),
      });
      setNotice((result?.staffName || 'Staff member') + ' — old open shift closed. The correction is recorded in activity history.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The unfinished shift could not be resolved.');
    } finally { setBusy(false); }
  };

  const saveStaffCode = async (staffKey: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error('Please sign in again.');
      const code = (staffCodes[staffKey] || '').trim().toUpperCase();
      const { error: updateError } = await supabase.from('salon_staff_attendance_profiles')
        .update({ staff_code: code || null, updated_at: new Date().toISOString() })
        .eq('owner_id', authData.user.id).eq('staff_key', staffKey);
      if (updateError) throw updateError;
      setNotice('Employee code saved.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Employee code could not be saved.');
    } finally { setBusy(false); }
  };

  const saveShift = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStaff) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error('Please sign in again.');
      const { error: saveError } = await supabase.from('salon_staff_attendance_shifts').upsert({
        owner_id: authData.user.id,
        staff_key: selectedStaff,
        weekday: Number(shiftDay),
        shift_start: shiftStart,
        shift_end: shiftEnd,
        break_minutes: Number(shiftBreak),
        is_weekly_off: weeklyOff,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id,staff_key,weekday' });
      if (saveError) throw saveError;
      setNotice('Shift saved for ' + WEEKDAYS[Number(shiftDay)] + '.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Shift could not be saved.');
    } finally { setBusy(false); }
  };

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error('Please sign in again.');
      const { error: saveError } = await supabase.from('salon_staff_attendance_settings').upsert({
        owner_id: authData.user.id,
        timezone: settings?.timezone || 'Asia/Kolkata',
        grace_minutes: Number(graceMinutes),
        overtime_after_minutes: Number(overtimeAfter),
        default_shift_start: defaultStart,
        default_shift_end: defaultEnd,
        default_break_minutes: Number(defaultBreak),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'owner_id' });
      if (saveError) throw saveError;
      setNotice('Attendance settings saved.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance settings could not be saved.');
    } finally { setBusy(false); }
  };

  const createLeave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStaff || leaveEnd < leaveStart) { setError('Choose a valid leave date range.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error('Please sign in again.');
      const { error: insertError } = await supabase.from('salon_staff_leave_requests').insert({
        owner_id: authData.user.id, staff_key: selectedStaff, start_date: leaveStart,
        end_date: leaveEnd, leave_type: leaveType, reason: leaveReason.trim(), status: 'pending',
      });
      if (insertError) throw insertError;
      setLeaveReason('');
      setNotice('Leave request added. Approve or reject it from the list below.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Leave request could not be saved.');
    } finally { setBusy(false); }
  };

  const reviewLeave = async (leave: LeaveRow, status: 'approved' | 'rejected') => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error('Please sign in again.');
      const { error: updateError } = await supabase.from('salon_staff_leave_requests')
        .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: authData.user.id, updated_at: new Date().toISOString() })
        .eq('owner_id', authData.user.id).eq('id', leave.id);
      if (updateError) throw updateError;
      setNotice('Leave ' + status + '.');
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Leave decision could not be saved.');
    } finally { setBusy(false); }
  };

  const exportCsv = () => {
    const rows = records.map((row) => [
      roster.find((staff) => staff.staff_key === row.staff_key)?.staff_name || row.staff_key,
      row.attendance_date, STATUS_LABEL[row.status] || row.status, row.check_in, row.check_out,
      row.break_minutes, row.worked_minutes, row.late_minutes, row.overtime_minutes, row.method, row.notes,
    ]);
    const columns = ['Staff','Date','Status','Check in','Check out','Break minutes','Worked minutes','Late minutes','Overtime minutes','Source','Notes'];
    const csv = '\ufeff' + [columns, ...rows].map((line) => line.map(csvValue).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = 'nexora-attendance-' + month + '.csv'; link.click();
    URL.revokeObjectURL(url);
  };

  const weekShifts = shifts.filter((shift) => shift.staff_key === selectedStaff).sort((a,b) => a.weekday-b.weekday);
  const monthlyWorked = records.reduce((sum, row) => sum + Number(row.worked_minutes || 0), 0);
  const monthlyOvertime = records.reduce((sum, row) => sum + Number(row.overtime_minutes || 0), 0);

  return (
    <div className="space-y-5">
      <section className="workspace-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Staff operations</p>
            <h2 className="text-2xl font-bold text-slate-900">Staff Attendance</h2>
            <p className="muted mt-1">Manual attendance, shifts, breaks, leave, and monthly reports for {profile.businessName || 'your salon'}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="secondary-action" onClick={() => void load(true)} disabled={loading || busy}>Refresh</button>
            <button type="button" className="secondary-action" onClick={exportCsv} disabled={!records.length}>Export CSV</button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 mt-5">
          {[
            ['Active staff', activeRoster.length],
            ['Present · selected date', presentCount],
            ['Late · selected date', lateCount],
            ['Absent / leave', absentCount],
            ['Overtime entries', overtimeCount],
          ].map(([label,value]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-extrabold text-slate-900">{value}</p></div>)}
        </div>
        <div className="flex flex-wrap gap-2 mt-4 border-t border-slate-100 pt-4">
          {([
            ['today','Today'],['reports','Reports'],['shifts','Shifts & settings'],['leave','Leave'],['history','Activity history'],
          ] as Array<[Tab,string]>).map(([id,label]) => <button key={id} type="button" className={tab===id?'primary-action':'secondary-action'} onClick={() => setTab(id)}>{label}</button>)}
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? <section className="workspace-card py-12 text-center text-sm text-slate-500">Loading attendance register…</section> : (
        <>
          {tab === 'today' && (
            <section className="workspace-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="font-bold text-slate-900">Daily attendance register</h3><p className="muted text-xs">{today} · {activeRoster.length} active staff records synced from Team & Specialists</p></div>
                <label className="text-xs font-semibold">Register date<input className="workspace-input mt-1" type="date" value={registerDate} min={daysAgoDate(90)} max={indiaDate()} onChange={(event) => setRegisterDate(event.target.value)}/></label>
                <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={captureLocation} onChange={(event) => setCaptureLocation(event.target.checked)}/> Capture location when available</label>
              </div>
              {(!stylists || stylists.length === 0) && activeRoster.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong className="block">The Team & Specialists list is empty.</strong>
                  <p className="mt-1">Attendance profiles are kept while the owner workspace loads or until you explicitly deactivate them. Historical attendance will not be deleted.</p>
                  <button type="button" className="secondary-action mt-2" disabled={busy} onClick={() => void deactivateEmptyRoster()}>Deactivate all attendance profiles</button>
                </div>
              )}
              {inactiveRoster.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div><strong className="text-sm text-slate-900">Inactive staff</strong><p className="muted text-xs">History is retained. Reactivate a staff profile to allow new attendance punches.</p></div>
                  <div className="flex flex-wrap gap-2">{inactiveRoster.map((staff) => (
                    <div key={staff.staff_key} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                      <span className="text-xs font-semibold">{staff.staff_name}</span>
                      <button type="button" className="text-xs text-emerald-700 underline font-semibold" onClick={() => void reactivateStaff(staff.staff_key)} disabled={busy}>Reactivate</button>
                    </div>
                  ))}</div>
                </div>
              )}
              {activeRoster.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                  <strong className="block text-slate-900">No staff profiles found</strong>
                  <p className="muted mt-1 text-sm">Add staff in Team & specialists. Their profiles will appear here automatically.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-2 pr-3">Staff member</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">In / Out</th><th className="py-2 pr-3">Hours</th><th className="py-2">Manual actions</th></tr></thead>
                    <tbody>{activeRoster.map((staff) => {
                      const row = todayMap.get(staff.staff_key);
                      const activeBreak = Boolean(row && row.check_in && !row.check_out && row.status !== 'absent' && row.status !== 'on_leave');
                      return <tr key={staff.staff_key} className="border-b border-slate-100 align-top">
                        <td className="py-3 pr-3"><strong className="block text-slate-900">{staff.staff_name}</strong><span className="text-slate-500">{staff.staff_role}</span>
                          <div className="flex items-center gap-1 mt-1"><input className="workspace-input max-w-28 py-1 text-[11px]" placeholder="Employee code" value={staffCodes[staff.staff_key] || ''} onChange={(event) => setStaffCodes((old) => ({...old,[staff.staff_key]:event.target.value}))}/><button type="button" className="text-violet-700 underline" onClick={() => void saveStaffCode(staff.staff_key)} disabled={busy}>Save code</button></div>
                          {deactivateCandidate === staff.staff_key
                            ? <div className="flex items-center gap-2 mt-2"><button type="button" className="text-rose-700 underline font-semibold" onClick={() => void deactivateStaff(staff.staff_key)} disabled={busy}>Confirm deactivate</button><button type="button" className="text-slate-500 underline" onClick={() => setDeactivateCandidate(null)} disabled={busy}>Cancel</button></div>
                            : <button type="button" className="mt-2 text-rose-700 underline text-[11px]" onClick={() => setDeactivateCandidate(staff.staff_key)} disabled={busy}>Deactivate staff</button>}
                        </td>
                        <td className="py-3 pr-3"><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (row?.status==='late'?'bg-amber-100 text-amber-800':row?.status==='present'?'bg-emerald-100 text-emerald-800':row?.status==='absent'||row?.status==='on_leave'?'bg-rose-100 text-rose-800':'bg-slate-100 text-slate-600')}>{row ? (STATUS_LABEL[row.status] || row.status) : 'Not marked'}</span><small className="block mt-1 text-slate-400">{row?.method || '—'}</small></td>
                        <td className="py-3 pr-3 whitespace-nowrap">{timeLabel(row?.check_in)} / {timeLabel(row?.check_out)}</td>
                        <td className="py-3 pr-3 whitespace-nowrap">{row ? hoursLabel(liveWorkedMinutes(row)) : '—'}<small className="block text-slate-400">{row?.late_minutes ? row.late_minutes + ' min delay' : ''}{row?.overtime_minutes ? ' · ' + hoursLabel(row.overtime_minutes) + ' OT' : ''}</small></td>
                        <td className="py-3"><div className="flex flex-wrap gap-1.5 min-w-[210px]">
                          {isCurrentDay && !row?.check_in && !['absent','on_leave','holiday','weekly_off'].includes(row?.status || '') && <button type="button" className="primary-action" disabled={busy} onClick={() => void punch(staff.staff_key,'check_in')}>Check in</button>}
                          {isCurrentDay && activeBreak && !row?.active_break_started_at && <button type="button" className="secondary-action" disabled={busy} onClick={() => void punch(staff.staff_key,'break_start')}>Break start</button>}
                          {isCurrentDay && row?.active_break_started_at && <button type="button" className="secondary-action" disabled={busy} onClick={() => void punch(staff.staff_key,'break_end')}>Break end</button>}
                          {isCurrentDay && row?.check_in && !row?.check_out && <button type="button" className="primary-action" disabled={busy} onClick={() => void punch(staff.staff_key,'check_out')}>Check out</button>}
                          {!row?.check_in && <select className="workspace-input max-w-36 py-1" defaultValue="" onChange={(event) => { if (event.target.value) void markStatus(staff.staff_key,event.target.value); event.target.value=''; }} disabled={busy}><option value="">Set manual status…</option><option value="present">Present</option><option value="half_day">Half day</option><option value="absent">Absent</option><option value="on_leave">On leave</option><option value="holiday">Holiday</option><option value="weekly_off">Weekly off</option></select>}
                          {!isCurrentDay && row?.check_in && !row?.check_out && (
                            <div className="min-w-[240px] rounded-lg border border-amber-200 bg-amber-50 p-2 space-y-2">
                              <strong className="block text-[11px] text-amber-900">Unfinished past shift</strong>
                              <label className="block text-[11px] font-semibold text-amber-900">Actual check-out time
                                <input className="workspace-input mt-1 w-full py-1" type="datetime-local" value={resolveCheckoutAt} onChange={(event) => setResolveCheckoutAt(event.target.value)}/>
                              </label>
                              <label className="block text-[11px] font-semibold text-amber-900">Reason
                                <input className="workspace-input mt-1 w-full py-1" maxLength={1000} value={resolveNotes} onChange={(event) => setResolveNotes(event.target.value)}/>
                              </label>
                              <button type="button" className="secondary-action" disabled={busy} onClick={() => void resolveOpenShift(staff.staff_key)}>Close old shift</button>
                              <small className="block text-amber-800">Allowed up to 48 hours after check-in. Actual time and reason are saved to the audit log.</small>
                            </div>
                          )}
                          {!isCurrentDay && !row?.check_in && <small className="text-slate-500">Past date: manual status only</small>}
                        </div></td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
              )}
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Manual check-in/out and break actions are recorded with a timestamp and audit event.
              </div>
            </section>
          )}

          {tab === 'history' && (
            <section className="workspace-card space-y-4">
              <div><h3 className="font-bold text-slate-900">Attendance activity history</h3><p className="muted text-xs">Recent manual and leave actions. Entries are audit records and are not editable here.</p></div>
              {auditEvents.length === 0 ? <p className="muted text-sm">No attendance activity has been recorded yet.</p> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-xs">
                  <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-2 pr-3">Date / time</th><th className="py-2 pr-3">Staff</th><th className="py-2 pr-3">Action</th><th className="py-2 pr-3">Source</th><th className="py-2">Notes</th></tr></thead>
                  <tbody>{auditEvents.map((event) => <tr key={event.id} className="border-b border-slate-100"><td className="py-2 pr-3 whitespace-nowrap">{event.occurred_at ? new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(event.occurred_at)) : '—'}</td><td className="py-2 pr-3">{roster.find((staff)=>staff.staff_key===event.staff_key)?.staff_name || event.staff_key}</td><td className="py-2 pr-3">{event.event_type.replaceAll('_',' ')}</td><td className="py-2 pr-3">{event.method}</td><td className="py-2">{event.notes || '—'}</td></tr>)}</tbody>
                </table></div>
              )}
            </section>
          )}

          {tab === 'reports' && (
            <section className="workspace-card space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><h3 className="font-bold text-slate-900">Monthly attendance report</h3><p className="muted text-xs">Work time, overtime, status and attendance source.</p></div>
                <label className="text-xs font-semibold">Month<input className="workspace-input mt-1" type="month" value={month} onChange={(event) => setMonth(event.target.value)}/></label>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Attendance entries</small><strong className="block text-xl">{records.length}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Present</small><strong className="block text-xl">{records.filter((row) => ['present','late'].includes(row.status)).length}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Late</small><strong className="block text-xl">{records.filter((row) => row.status === 'late').length}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Half days</small><strong className="block text-xl">{records.filter((row) => row.status === 'half_day').length}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Absent / leave</small><strong className="block text-xl">{records.filter((row) => ['absent','on_leave'].includes(row.status)).length}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Total work time</small><strong className="block text-xl">{hoursLabel(monthlyWorked)}</strong></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><small className="text-slate-500">Overtime</small><strong className="block text-xl">{hoursLabel(monthlyOvertime)}</strong></div>
              </div>
              <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Staff</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">In / Out</th><th className="py-2 pr-3">Worked</th><th className="py-2 pr-3">Late minutes</th><th className="py-2 pr-3">Overtime</th><th className="py-2">Source</th></tr></thead><tbody>{records.map((row) => <tr key={row.id} className="border-b border-slate-100"><td className="py-2 pr-3">{row.attendance_date}</td><td className="py-2 pr-3">{roster.find((staff) => staff.staff_key===row.staff_key)?.staff_name || row.staff_key}</td><td className="py-2 pr-3">{STATUS_LABEL[row.status] || row.status}</td><td className="py-2 pr-3 whitespace-nowrap">{timeLabel(row.check_in)} / {timeLabel(row.check_out)}</td><td className="py-2 pr-3">{hoursLabel(row.worked_minutes)}</td><td className="py-2 pr-3">{row.late_minutes || 0}</td><td className="py-2 pr-3">{hoursLabel(row.overtime_minutes)}</td><td className="py-2">{row.method}</td></tr>)}</tbody></table></div>
            </section>
          )}

          {tab === 'shifts' && (
            <div className="space-y-4">
              <section className="workspace-card space-y-3">
                <h3 className="font-bold text-slate-900">Default attendance rules</h3>
                <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" onSubmit={saveSettings}>
                  <label className="text-xs font-semibold">Default shift start<input className="workspace-input mt-1" type="time" value={defaultStart} onChange={(event) => setDefaultStart(event.target.value)}/></label>
                  <label className="text-xs font-semibold">Default shift end<input className="workspace-input mt-1" type="time" value={defaultEnd} onChange={(event) => setDefaultEnd(event.target.value)}/></label>
                  <label className="text-xs font-semibold">Default break (minutes)<input className="workspace-input mt-1" type="number" min="0" max="240" value={defaultBreak} onChange={(event) => setDefaultBreak(Number(event.target.value))}/></label>
                  <label className="text-xs font-semibold">Late grace (minutes)<input className="workspace-input mt-1" type="number" min="0" max="180" value={graceMinutes} onChange={(event) => setGraceMinutes(Number(event.target.value))}/></label>
                  <label className="text-xs font-semibold">Overtime starts after (minutes)<input className="workspace-input mt-1" type="number" min="0" max="600" value={overtimeAfter} onChange={(event) => setOvertimeAfter(Number(event.target.value))}/></label>
                  <div className="flex items-end"><button type="submit" className="primary-action" disabled={busy}>Save attendance rules</button></div>
                </form>
              </section>
              <section className="workspace-card space-y-3">
                <h3 className="font-bold text-slate-900">Staff weekly shifts</h3>
                <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" onSubmit={saveShift}>
                  <label className="text-xs font-semibold">Staff<select className="workspace-input mt-1" value={selectedStaff} onChange={(event) => setSelectedStaff(event.target.value)}>{roster.map((staff) => <option key={staff.staff_key} value={staff.staff_key}>{staff.staff_name}</option>)}</select></label>
                  <label className="text-xs font-semibold">Day<select className="workspace-input mt-1" value={shiftDay} onChange={(event) => {setShiftDay(event.target.value);const match=shifts.find((item)=>item.staff_key===selectedStaff&&String(item.weekday)===event.target.value);if(match){setShiftStart(match.shift_start.slice(0,5));setShiftEnd(match.shift_end.slice(0,5));setShiftBreak(match.break_minutes);setWeeklyOff(match.is_weekly_off);}else{setWeeklyOff(false);}}}>{WEEKDAYS.map((day,index)=><option key={day} value={index}>{day}</option>)}</select></label>
                  <label className="text-xs font-semibold">Start<input className="workspace-input mt-1" type="time" value={shiftStart} onChange={(event) => setShiftStart(event.target.value)}/></label>
                  <label className="text-xs font-semibold">End<input className="workspace-input mt-1" type="time" value={shiftEnd} onChange={(event) => setShiftEnd(event.target.value)}/></label>
                  <label className="text-xs font-semibold">Break minutes<input className="workspace-input mt-1" type="number" min="0" max="240" value={shiftBreak} onChange={(event) => setShiftBreak(Number(event.target.value))}/></label>
                  <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={weeklyOff} onChange={(event) => setWeeklyOff(event.target.checked)}/> Weekly off</label>
                  <div className="sm:col-span-2 lg:col-span-3"><button className="primary-action" type="submit" disabled={busy || !selectedStaff}>Save selected day shift</button></div>
                </form>
                <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-2 pr-3">Day</th><th className="py-2 pr-3">Staff</th><th className="py-2 pr-3">Shift</th><th className="py-2 pr-3">Break</th><th className="py-2">Type</th></tr></thead><tbody>{weekShifts.map((shift) => <tr key={shift.id} className="border-b border-slate-100"><td className="py-2 pr-3">{WEEKDAYS[shift.weekday]}</td><td className="py-2 pr-3">{roster.find((staff)=>staff.staff_key===shift.staff_key)?.staff_name}</td><td className="py-2 pr-3">{shift.shift_start.slice(0,5)}–{shift.shift_end.slice(0,5)}</td><td className="py-2 pr-3">{shift.break_minutes} min</td><td className="py-2">{shift.is_weekly_off?'Weekly off':'Working day'}</td></tr>)}</tbody></table></div>
              </section>
            </div>
          )}

          {tab === 'leave' && (
            <section className="workspace-card space-y-4">
              <h3 className="font-bold text-slate-900">Staff leave register</h3>
              <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" onSubmit={createLeave}>
                <label className="text-xs font-semibold">Staff<select className="workspace-input mt-1" value={selectedStaff} onChange={(event) => setSelectedStaff(event.target.value)}>{roster.map((staff)=><option key={staff.staff_key} value={staff.staff_key}>{staff.staff_name}</option>)}</select></label>
                <label className="text-xs font-semibold">Leave type<select className="workspace-input mt-1" value={leaveType} onChange={(event)=>setLeaveType(event.target.value)}><option value="casual">Casual</option><option value="sick">Sick</option><option value="paid">Paid</option><option value="unpaid">Unpaid</option><option value="emergency">Emergency</option><option value="other">Other</option></select></label>
                <label className="text-xs font-semibold">From<input className="workspace-input mt-1" type="date" value={leaveStart} onChange={(event)=>setLeaveStart(event.target.value)}/></label>
                <label className="text-xs font-semibold">To<input className="workspace-input mt-1" type="date" value={leaveEnd} min={leaveStart} onChange={(event)=>setLeaveEnd(event.target.value)}/></label>
                <label className="text-xs font-semibold lg:col-span-2">Reason<input className="workspace-input mt-1" maxLength={1000} value={leaveReason} onChange={(event)=>setLeaveReason(event.target.value)} placeholder="Optional note"/></label>
                <div className="flex items-end"><button className="primary-action" type="submit" disabled={busy || !selectedStaff}>Add leave request</button></div>
              </form>
              <div className="space-y-2">{leaves.length===0?<p className="muted text-sm">No leave records in this month.</p>:leaves.map((leave)=> <div key={leave.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div><strong className="block text-sm">{roster.find((staff)=>staff.staff_key===leave.staff_key)?.staff_name || leave.staff_key}</strong><span className="text-xs text-slate-500">{leave.start_date} – {leave.end_date} · {leave.leave_type} · {leave.reason}</span></div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold">{leave.status}</span>{leave.status==='pending'&&<><button type="button" className="primary-action" disabled={busy} onClick={()=>void reviewLeave(leave,'approved')}>Approve</button><button type="button" className="secondary-action" disabled={busy} onClick={()=>void reviewLeave(leave,'rejected')}>Reject</button></>}</div></div>)}</div>
            </section>
          )}

        </>
      )}
    </div>
  );
}
