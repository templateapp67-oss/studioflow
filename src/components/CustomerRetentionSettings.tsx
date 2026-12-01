import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type RetentionSettings = {
  revisit_enabled: boolean;
  birthday_enabled: boolean;
  revisit_message: string;
  birthday_message: string;
  birthday_offer: string;
};

export function CustomerRetentionSettings() {
  const [settings, setSettings] = useState<RetentionSettings | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    void supabase.rpc('studioflow_owner_retention_settings').then(({ data, error }) => {
      if (!active) return;
      if (error || !data) setError('Could not load customer retention settings.');
      else setSettings(data);
    });
    return () => { active = false; };
  }, [attempt]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving) return;
    if (!settings.revisit_message.trim() || !settings.birthday_message.trim()) {
      setError('Enter a message for each automation.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data, error } = await supabase.rpc('studioflow_owner_retention_settings', { p_settings: settings });
      if (error || !data) throw new Error('Could not save customer retention settings.');
      setSettings(data);
      setNotice('Customer retention settings saved.');
    } catch {
      setError('Could not save customer retention settings. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="workspace-card space-y-4" aria-label="Customer retention">
    <h2>Customer retention</h2>
    <p className="muted">Automatic WhatsApp messages use your connected salon sender and an approved marketing template. Customers must opt in to reminders and share their birthday before receiving birthday wishes.</p>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {settings ? <form className="space-y-4" onSubmit={save}>
      <fieldset disabled={saving} className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={settings.revisit_enabled}
              onChange={event => setSettings({ ...settings, revisit_enabled: event.target.checked })} />
            Auto 45-Day Re-visit Reminder
          </label>
          <label className="block text-sm">Re-visit message
            <textarea className="workspace-input mt-1 w-full" rows={4} maxLength={650} required value={settings.revisit_message}
              onChange={event => setSettings({ ...settings, revisit_message: event.target.value })} />
          </label>
        </div>
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={settings.birthday_enabled}
              onChange={event => setSettings({ ...settings, birthday_enabled: event.target.checked })} />
            Auto Birthday Wishes
          </label>
          <label className="block text-sm">Birthday message
            <textarea className="workspace-input mt-1 w-full" rows={4} maxLength={650} required value={settings.birthday_message}
              onChange={event => setSettings({ ...settings, birthday_message: event.target.value })} />
          </label>
          <label className="block text-sm">Birthday offer code (optional)
            <input className="workspace-input mt-1 w-full" maxLength={40} value={settings.birthday_offer}
              onChange={event => setSettings({ ...settings, birthday_offer: event.target.value })} />
          </label>
        </div>
      </fieldset>
      <p className="text-xs text-slate-600 break-words">
        Placeholders: <code>{'{{customer_name}}'}</code>, <code>{'{{salon_name}}'}</code>, <code>{'{{booking_link}}'}</code>, <code>{'{{offer_code}}'}</code>.
        Accepted messages appear in the customer’s CRM activity.
      </p>
      <button className="primary-action" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save automation settings'}</button>
    </form> : error ? <button className="secondary-action" type="button" onClick={() => setAttempt(attempt + 1)}>Retry</button> :
      <p role="status">Loading customer retention settings…</p>}
  </section>;
}
