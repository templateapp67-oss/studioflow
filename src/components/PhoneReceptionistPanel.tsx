import React, { useMemo, useState } from 'react';
import type { SalonProfile } from '../types';

type Props = {
  profile: SalonProfile;
  publishedSlug?: string | null;
};

type Tab = 'overview' | 'inbound' | 'outbound' | 'history' | 'handover' | 'analytics';
type ScenarioStep = {
  time: string;
  title: string;
  detail: string;
  kind: 'system' | 'customer' | 'agent' | 'warning';
};

const OUTBOUND_WORKFLOWS = [
  {
    id: 'confirmation',
    title: 'Appointment confirmations',
    description: 'Confirm date, time, service and branch after a booking is actually confirmed.',
    guard: 'Transactional call · booking event required',
  },
  {
    id: 'reminder',
    title: 'Appointment reminders',
    description: 'Remind the customer before the appointment and offer a human handover when they need help.',
    guard: 'Transactional call · configured timing required',
  },
  {
    id: 'missed',
    title: 'Missed booking follow-up',
    description: 'Follow up only when the customer asked for a callback or separately consented to a call.',
    guard: 'Callback request / explicit consent required',
  },
  {
    id: 'rebooking',
    title: '45-day rebooking follow-up',
    description: 'Invite eligible customers to book again after 45 days from their last completed visit.',
    guard: 'Marketing call · separate explicit consent required',
  },
  {
    id: 'feedback',
    title: 'Customer feedback',
    description: 'Collect a short rating and route complaints or sensitive issues to staff.',
    guard: 'Call-purpose disclosure and permitted contact required',
  },
] as const;

const PROVIDER_OPTIONS = [
  { value: 'sarvam', label: 'Sarvam Voice Agents' },
  { value: 'custom-sip', label: 'Existing telecom provider / Custom SIP' },
] as const;

function addMinutesLabel(index: number): string {
  return `TEST ${String(index + 1).padStart(2, '0')}`;
}

export default function PhoneReceptionistPanel({ profile, publishedSlug }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const [provider, setProvider] = useState<'sarvam' | 'custom-sip'>('sarvam');
  const [carrier, setCarrier] = useState('existing-provider');
  const [salonNumber, setSalonNumber] = useState(profile.phone || '');
  const [handoverNumber, setHandoverNumber] = useState('');
  const [openingHours, setOpeningHours] = useState(profile.workingHoursMonFri || '10:00 AM – 8:00 PM');
  const [previewWorkflow, setPreviewWorkflow] = useState<string | null>(null);
  const [scenario, setScenario] = useState<ScenarioStep[]>([]);
  const [scenarioMode, setScenarioMode] = useState<'idle' | 'running' | 'handover'>('idle');
  const [notice, setNotice] = useState('');

  const selectedWorkflow = useMemo(
    () => OUTBOUND_WORKFLOWS.find((workflow) => workflow.id === previewWorkflow) || null,
    [previewWorkflow],
  );

  const runInboundSimulation = () => {
    setScenarioMode('running');
    setTab('inbound');
    setScenario([
      { time: addMinutesLabel(0), title: 'Synthetic call received', detail: 'fixture_phone_call_001 · No PSTN call was placed.', kind: 'system' },
      { time: addMinutesLabel(1), title: 'AI receptionist answered', detail: 'Greeting and salon identity disclosure shown in the simulation.', kind: 'agent' },
      { time: addMinutesLabel(2), title: 'Customer intent captured', detail: 'Sample intent: haircut appointment for a preferred date.', kind: 'customer' },
      { time: addMinutesLabel(3), title: 'Salon information lookup', detail: 'Sample service catalogue and indicative availability response; no live database query.', kind: 'agent' },
      { time: addMinutesLabel(4), title: 'Booking confirmation gate', detail: 'The assistant asks the customer to confirm details. Simulation stops before writing any appointment.', kind: 'warning' },
    ]);
    setNotice('Mock call flow completed. No real call, appointment, payment or customer contact was created.');
  };

  const previewHandover = () => {
    setScenarioMode('handover');
    setTab('handover');
    setScenario((current) => [
      ...current,
      { time: addMinutesLabel(current.length), title: 'Human handover requested', detail: 'Simulation marks the call for staff. It does not dial or transfer a real call.', kind: 'warning' },
      { time: addMinutesLabel(current.length + 1), title: 'Staff queue preview', detail: handoverNumber.trim() ? `Configured draft destination: ${handoverNumber.trim()}` : 'Add a staff handover number in the setup form before a provider can be configured.', kind: 'system' },
    ]);
    setNotice('Human handover preview only. No number was dialled.');
  };

  const copySetupChecklist = async () => {
    const checklist = [
      'NEXORA SalonOS — Phone Receptionist TEST setup',
      `Salon: ${profile.businessName || 'Salon name to confirm'}`,
      `Published slug: ${publishedSlug || profile.subdomain || 'Not published'}`,
      `Provider: ${provider === 'sarvam' ? 'Sarvam Voice Agents' : 'Existing telecom provider / Custom SIP'}`,
      `Telephony carrier: ${carrier}`,
      `Salon number: ${salonNumber || 'Owner to confirm'}`,
      `Human handover number: ${handoverNumber || 'Owner to confirm'}`,
      `Operating hours: ${openingHours || 'Owner to confirm'}`,
      'Required before live: provider ownership and routing verified; TEST call and fallback tested; staff handover verified; recording/transcript privacy settings approved; customer contact consent and telecom compliance reviewed.',
      'Current state: TEST design only. No live calling, forwarding, number purchase, campaign or booking is enabled.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(checklist);
      setNotice('Setup checklist copied. It is a draft only; no provider connection was created.');
    } catch {
      setNotice('Clipboard access is unavailable in this browser. Select and copy the fields manually.');
    }
  };

  const openSarvamConsole = () => {
    window.open('https://indus.sarvam.ai/samvaad', '_blank', 'noopener,noreferrer');
  };

  return (
    <section className="space-y-5" aria-label="Phone Receptionist workspace">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-700">Separate phone system</p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">AI Phone Receptionist</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              Handles normal salon phone calls through a connected telephony provider. This is separate from the website microphone assistant.
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-900">Not connected</span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">Design / TEST preview</span>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Salon</p>
            <p className="mt-1 truncate text-sm font-bold text-slate-900">{profile.businessName || 'Salon name not set'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Website slug</p>
            <p className="mt-1 truncate text-sm font-bold text-slate-900">{publishedSlug || profile.subdomain || 'Not published'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Phone line</p>
            <p className="mt-1 truncate text-sm font-bold text-slate-900">{salonNumber || 'Number needs confirmation'}</p>
          </div>
        </div>
      </header>

      <nav className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2" aria-label="Phone Receptionist sections">
        {([
          ['overview', 'Overview'],
          ['inbound', 'Incoming calls'],
          ['outbound', 'Outbound calls'],
          ['history', 'Call history'],
          ['handover', 'Human handover'],
          ['analytics', 'Analytics'],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" onClick={() => setTab(value)} aria-current={tab === value ? 'page' : undefined}
            className={`min-h-11 shrink-0 rounded-xl px-3 py-2 text-xs font-bold transition-colors ${tab === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {label}
          </button>
        ))}
      </nav>

      {notice && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950" role="status">{notice}</div>
      )}

      {tab === 'overview' && (
        <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Connection setup</p>
            <h3 className="mt-1 text-lg font-bold text-slate-950">Route the salon number to the AI agent</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">Your existing phone number can only reach the AI when its carrier/provider forwards or routes inbound calls to the agent. The browser widget cannot answer PSTN calls.</p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-bold text-slate-700">Voice agent platform
                <select value={provider} onChange={(event) => setProvider(event.target.value as 'sarvam' | 'custom-sip')} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium">
                  {PROVIDER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="block text-xs font-bold text-slate-700">Telephony / SIP provider
                <select value={carrier} onChange={(event) => setCarrier(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium">
                  <option value="existing-provider">I already have a provider (confirm below)</option>
                  <option value="exotel">Exotel</option>
                  <option value="smartflo">Tata Tele Smartflo</option>
                  <option value="plivo">Plivo</option>
                  <option value="custom-sip">Custom SIP trunk</option>
                  <option value="not-decided">Not decided yet</option>
                </select>
              </label>
              <label className="block text-xs font-bold text-slate-700">Existing salon phone number
                <input value={salonNumber} onChange={(event) => setSalonNumber(event.target.value)} placeholder="+91..." autoComplete="tel" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium" />
              </label>
              <label className="block text-xs font-bold text-slate-700">Salon operating hours
                <input value={openingHours} onChange={(event) => setOpeningHours(event.target.value)} placeholder="e.g. 10 AM – 8 PM" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium" />
              </label>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copySetupChecklist()} className="min-h-11 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white">Copy setup checklist</button>
              {provider === 'sarvam' && <button type="button" onClick={openSarvamConsole} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-800">Open Sarvam console ↗</button>}
            </div>
          </section>

          <section className="space-y-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-900">Safety gate</p>
              <h3 className="mt-1 text-lg font-bold text-amber-950">Live calling is disabled</h3>
              <p className="mt-2 text-sm leading-6 text-amber-950">No calls are answered or dialled, no phone number is forwarded, no booking is written, and no recording/transcript is collected from this screen.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-bold text-slate-950">Capabilities planned</h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                <li>✓ Incoming service, price and availability questions</li>
                <li>✓ Booking lookup and controlled appointment changes</li>
                <li>✓ Staff handover when AI cannot resolve a request</li>
                <li>✓ Confirmation and reminder workflows</li>
                <li>✓ Consent-gated follow-ups and 45-day rebooking</li>
                <li>✓ Call outcomes, failures and performance reporting</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-bold text-slate-950">Try a safe simulation</h3>
              <p className="mt-1 text-sm text-slate-600">Runs a local mock flow only. It does not use a phone line or create a test booking in your database.</p>
              <button type="button" onClick={runInboundSimulation} className="mt-3 min-h-11 rounded-xl border border-violet-300 bg-violet-50 px-4 py-2 text-xs font-bold text-violet-900">Run mock incoming call</button>
            </div>
          </section>
        </div>
      )}

      {tab === 'inbound' && (
        <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Incoming calls</p>
            <h3 className="mt-1 text-lg font-bold">Call handling policy</h3>
            <ol className="mt-4 space-y-3 text-sm text-slate-700">
              {[
                ['Answer and disclose', 'Greet the caller, identify the salon and disclose that they are speaking with an AI receptionist.'],
                ['Understand the request', 'Collect only the minimum information needed: customer name, requested service, branch and preferred date/time.'],
                ['Explain the catalogue', 'Read current published services and prices from the salon source of truth; never guess a price.'],
                ['Check availability', 'Query current salon availability without claiming a slot is held until the booking system confirms it.'],
                ['Booking / changes', 'Confirm details aloud before creating, looking up or changing an appointment.'],
                ['Human fallback', 'Transfer or request a callback when identity, payment, complaint or booking state cannot be safely resolved.'],
              ].map(([title, description], index) => <li key={title} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{index + 1}</span><div><strong className="block">{title}</strong><span className="text-slate-600">{description}</span></div></li>)}
            </ol>
            <button type="button" onClick={runInboundSimulation} className="mt-5 min-h-11 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white">Run mock inbound scenario</button>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="text-lg font-bold">TEST event timeline</h3><p className="text-xs text-slate-500">Synthetic simulation · not a call record</p></div>
              {scenarioMode !== 'idle' && <span className="rounded-full bg-violet-100 px-2.5 py-1 text-[10px] font-bold uppercase text-violet-900">Mock only</span>}
            </div>
            {scenario.length ? <ol className="mt-4 space-y-3">{scenario.map((step, index) => <li key={index} className="flex gap-3"><span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-violet-600" /><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{step.title}</strong><span className="text-[10px] text-slate-400">{step.time}</span></div><p className="mt-0.5 text-xs leading-5 text-slate-600">{step.detail}</p></div></li>)}</ol> : <div className="mt-6 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">No simulation run yet. Real calls will not appear until telephony is connected and the feature is approved.</div>}
          </section>
        </div>
      )}

      {tab === 'outbound' && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><strong>Outbound dialling is locked.</strong> Each campaign needs a verified caller ID, allowed calling window, purpose-specific customer consent, opt-out handling and provider approval. The 45-day rebooking and feedback workflows are marketing calls—not automatic just because a customer booked once.</div>
          <div className="grid gap-3 lg:grid-cols-2">
            {OUTBOUND_WORKFLOWS.map((workflow) => (
              <article key={workflow.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3"><h3 className="font-bold text-slate-950">{workflow.title}</h3><span className="rounded-full border border-slate-300 px-2 py-1 text-[10px] font-bold uppercase text-slate-600">Draft only</span></div>
                <p className="mt-2 text-sm leading-6 text-slate-600">{workflow.description}</p>
                <p className="mt-3 text-xs font-semibold text-amber-800">{workflow.guard}</p>
                <button type="button" onClick={() => setPreviewWorkflow(previewWorkflow === workflow.id ? null : workflow.id)} className="mt-4 min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-800">{previewWorkflow === workflow.id ? 'Hide workflow preview' : 'Preview workflow'}</button>
              </article>
            ))}
          </div>
          {selectedWorkflow && <div className="rounded-2xl border border-violet-200 bg-violet-50 p-5" role="status"><p className="text-xs font-bold uppercase text-violet-800">Workflow preview · no call is scheduled</p><h3 className="mt-1 font-bold text-violet-950">{selectedWorkflow.title}</h3><p className="mt-2 text-sm text-violet-950">Eligibility → consent and opt-out check → permitted calling window → provider queue → result and failure logging → human escalation when required. This is a design preview; no outbound campaign has been created.</p></div>}
        </section>
      )}

      {tab === 'history' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-lg font-bold text-slate-950">Call history & records</h3>
          <p className="mt-1 text-sm text-slate-600">Connected calls, missed calls, failed calls and transferred calls will appear here after a provider is connected.</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {['Incoming calls', 'Outgoing calls', 'Failed / missed'].map((label) => <div key={label} className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-extrabold text-slate-950">—</p><p className="text-[11px] text-slate-500">No connected data</p></div>)}
          </div>
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-8 text-center"><p className="font-semibold text-slate-800">No real call records yet</p><p className="mt-1 text-xs text-slate-500">No sample rows are mixed into production call history.</p></div>
        </section>
      )}

      {tab === 'handover' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-lg font-bold text-slate-950">Human handover destination</h3>
            <p className="mt-1 text-sm text-slate-600">Use a staffed phone or supported SIP destination. Keep a fallback if the staff member does not answer.</p>
            <label className="mt-4 block text-xs font-bold text-slate-700">Staff / reception handover number
              <input value={handoverNumber} onChange={(event) => setHandoverNumber(event.target.value)} placeholder="+91..." autoComplete="tel" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium" />
            </label>
            <button type="button" onClick={previewHandover} className="mt-4 min-h-11 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white">Preview handover route</button>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="font-bold text-slate-950">Escalation rules</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-700">
              <li>• Customer explicitly asks for a person.</li>
              <li>• Booking lookup is ambiguous or appointment state conflicts.</li>
              <li>• Complaint, refund, payment dispute or sensitive request.</li>
              <li>• Low speech confidence, language mismatch or repeated misunderstanding.</li>
              <li>• No free slot or provider/API failure.</li>
            </ul>
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">A real transfer requires a supported carrier route and an answered destination. The preview above does not dial.</p>
          </section>
        </div>
      )}

      {tab === 'analytics' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-lg font-bold text-slate-950">AI receptionist analytics</h3>
          <p className="mt-1 text-sm text-slate-600">Metrics will use provider call events and StudioFlow booking outcomes—not estimated or placeholder numbers.</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {['Answered calls', 'Booking conversion', 'Human transfers', 'Failed calls'].map((label) => <div key={label} className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-2xl font-extrabold text-slate-950">—</p><p className="text-[11px] text-slate-500">Awaiting verified data</p></div>)}
          </div>
          <div className="mt-5 rounded-xl border border-slate-200 p-4"><p className="font-semibold text-slate-900">Transcripts and recordings</p><p className="mt-1 text-sm text-slate-600">Off by default. Before enabling, disclose recording/transcription to the caller, define retention and access rules, and confirm the required customer consent and provider settings.</p></div>
        </section>
      )}

      <footer className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600">
        <strong className="text-slate-900">Important:</strong> Current page is a product setup and TEST simulation only. It does not answer or dial telephone calls, connect SIP, forward a number, create/reschedule appointments, access customer records, start campaigns, record audio or transcribe callers.
      </footer>
    </section>
  );
}
