import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

type BookingLifecycleActionsProps = {
  bookingId: string;
  status: string;
  onUpdated?: () => void | Promise<void>;
};

export function BookingLifecycleActions({
  bookingId,
  status,
  onUpdated,
}: BookingLifecycleActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const nextStatus = status === 'confirmed'
    ? 'in_progress'
    : status === 'in_progress'
      ? 'completed'
      : null;

  if (!nextStatus) return null;

  const label = nextStatus === 'in_progress' ? 'Start service' : 'Complete service';

  async function updateStatus() {
    if (busy || !nextStatus) return;
    setBusy(true);
    setError('');
    try {
      const { error: updateError } = await supabase.rpc('studioflow_update_booking', {
        p_id: bookingId,
        p_status: nextStatus,
      });
      if (updateError) throw updateError;
      await onUpdated?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Booking status could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void updateStatus()}
        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? 'Saving…' : label}
      </button>
      {error ? <p role="alert" className="max-w-56 text-xs text-rose-700">{error}</p> : null}
    </div>
  );
}
