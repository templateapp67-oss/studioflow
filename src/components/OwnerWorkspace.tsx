import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Globe,
  CalendarCheck,
  Wand2,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { SALON_TEMPLATES, type SalonServiceItem, type SalonTemplate } from '../data/templates';

interface BookingItem {
  id: string;
  salonName: string;
  serviceName: string;
  priceInr: number;
  depositInr: number;
  customerName: string;
  customerPhone: string;
  date: string;
  time: string;
  status: string;
}

interface OwnerWorkspaceProps {
  initialTemplate: SalonTemplate;
  onExit: () => void;
  onOpenPublished: (slug: string, customData: PublishedSitePayload) => void;
}

export interface PublishedSitePayload {
  slug: string;
  templateId: string;
  salonName: string;
  city: string;
  tagline: string;
  phone: string;
  services: SalonServiceItem[];
}

export const OwnerWorkspace: React.FC<OwnerWorkspaceProps> = ({
  initialTemplate,
  onExit,
  onOpenPublished,
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState<SalonTemplate>(initialTemplate);
  const [salonName, setSalonName] = useState(initialTemplate.demoBrand);
  const [city, setCity] = useState(initialTemplate.city);
  const [tagline, setTagline] = useState(initialTemplate.heroSubtitle);
  const [phone, setPhone] = useState('+91 98290 11223');
  const [services, setServices] = useState<SalonServiceItem[]>(initialTemplate.services);
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrice, setNewServicePrice] = useState('900');

  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishedSitePayload | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [activeTab, setActiveTab] = useState<'builder' | 'appointments'>('builder');

  useEffect(() => {
    fetch('/api/bookings')
      .then((r) => (r.ok ? r.json() : { bookings: [] }))
      .then((data) => {
        if (Array.isArray(data.bookings)) setBookings(data.bookings);
      })
      .catch(() => {});
  }, [activeTab]);

  const handleTemplateChange = (tplId: string) => {
    const found = SALON_TEMPLATES.find((t) => t.id === tplId);
    if (!found) return;
    setSelectedTemplate(found);
    setSalonName(found.demoBrand);
    setCity(found.city);
    setTagline(found.heroSubtitle);
    setServices(found.services);
    setPublishResult(null);
  };

  const handleGenerateCopy = async () => {
    setIsGenerating(true);
    setAiStatus(null);
    try {
      const res = await fetch('/api/onboarding-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salonName,
          category: selectedTemplate.category,
          city,
        }),
      });
      const data = await res.json();
      if (data.bio) {
        setTagline(data.bio);
        setAiStatus(
          data.source === 'ai'
            ? 'Generated fresh copy with Gemini AI.'
            : 'Generated local preview copy (configure GEMINI_API_KEY for live AI copy).'
        );
      }
    } catch {
      setAiStatus('Could not reach copy endpoint; keeping your current description.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newServiceName.trim()) return;
    setServices((prev) => [
      ...prev,
      {
        name: newServiceName.trim(),
        priceInr: Math.max(50, Number(newServicePrice) || 500),
        durationMin: 45,
        description: 'Custom salon service configured in Owner Workspace.',
      },
    ]);
    setNewServiceName('');
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    const slug =
      salonName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'my-salon';
    const payload: PublishedSitePayload = {
      slug,
      templateId: selectedTemplate.id,
      salonName,
      city,
      tagline,
      phone,
      services,
    };
    try {
      const res = await fetch('/api/storefront', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setPublishResult(payload);
      }
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f6fb]">
      <header className="sticky top-0 z-30 bg-white border-b border-[#e5e7f0] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#dce0ec] text-xs font-semibold text-[#151c27] hover:bg-[#f6f7fb]"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Showcase
          </button>
          <div>
            <div className="text-sm font-bold text-[#151c27]">Owner Workspace</div>
            <div className="text-[11px] text-[#525b6c]">Customize website, services and bookings</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#f2f3f8] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
                activeTab === 'builder' ? 'bg-white text-[#151c27] shadow-xs' : 'text-[#525b6c]'
              }`}
            >
              Website Builder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('appointments')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
                activeTab === 'appointments' ? 'bg-white text-[#151c27] shadow-xs' : 'text-[#525b6c]'
              }`}
            >
              Bookings ({bookings.length})
            </button>
          </div>

          <button
            type="button"
            onClick={handlePublish}
            disabled={isPublishing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#b8004d] hover:bg-[#99003f] text-white text-xs font-bold transition disabled:opacity-60"
          >
            <Globe className="w-3.5 h-3.5" />
            {isPublishing ? 'Publishing...' : 'Publish Website'}
          </button>
        </div>
      </header>

      {publishResult && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-900 text-sm font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              Published! Your salon website is ready at <code className="bg-white px-2 py-0.5 rounded border border-emerald-200">/?site={publishResult.slug}</code>
            </div>
            <button
              type="button"
              onClick={() => onOpenPublished(publishResult.slug, publishResult)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
            >
              View Live Storefront <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'builder' ? (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid lg:grid-cols-12 gap-6">
          {/* Editor Controls */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl bg-white border border-[#e5e7f0] p-5 space-y-4">
              <h2 className="font-bold text-base text-[#151c27] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#b8004d]" /> Salon Identity &amp; Template
              </h2>

              <div>
                <label className="block text-xs font-semibold text-[#525b6c] mb-1">
                  Starting Template (16 available)
                </label>
                <select
                  value={selectedTemplate.id}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[#d6d9e6] px-3 text-sm font-medium bg-white"
                >
                  {SALON_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.id} · {tpl.title} ({tpl.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] mb-1">Salon Name</label>
                  <input
                    type="text"
                    value={salonName}
                    onChange={(e) => setSalonName(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[#d6d9e6] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[#d6d9e6] px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525b6c] mb-1">Booking WhatsApp / Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[#d6d9e6] px-3 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-[#525b6c]">Website Intro Copy</label>
                  <button
                    type="button"
                    onClick={handleGenerateCopy}
                    disabled={isGenerating}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#b8004d] hover:underline disabled:opacity-50"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {isGenerating ? 'Writing...' : 'Generate Copy'}
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full rounded-lg border border-[#d6d9e6] p-3 text-sm"
                />
                {aiStatus && <p className="text-[11px] text-[#525b6c] mt-1">{aiStatus}</p>}
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#e5e7f0] p-5 space-y-4">
              <h2 className="font-bold text-base text-[#151c27]">Services &amp; Pricing (INR)</h2>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {services.map((srv, idx) => (
                  <div
                    key={`${srv.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#eceef5] bg-[#fafbfe] px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#151c27] truncate">{srv.name}</div>
                      <div className="text-xs text-[#525b6c]">₹{srv.priceInr.toLocaleString('en-IN')} · {srv.durationMin} min</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${srv.name}`}
                      className="text-[#8a94a6] hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddService} className="flex gap-2 pt-2 border-t border-[#eceef5]">
                <input
                  type="text"
                  placeholder="New service name"
                  value={newServiceName}
                  onChange={(e) => setNewServiceName(e.target.value)}
                  className="flex-1 h-9 rounded-lg border border-[#d6d9e6] px-3 text-xs"
                />
                <input
                  type="number"
                  placeholder="₹"
                  value={newServicePrice}
                  onChange={(e) => setNewServicePrice(e.target.value)}
                  className="w-20 h-9 rounded-lg border border-[#d6d9e6] px-2 text-xs"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[#15182b] text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
            </div>
          </div>

          {/* Live Website Preview */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-white border border-[#e5e7f0] overflow-hidden shadow-sm">
              <div className="px-4 py-2.5 bg-[#f8f9fc] border-b border-[#e5e7f0] flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="text-[11px] font-medium text-[#525b6c]">
                  {salonName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'salon'}.nexora.in
                </span>
                <span className="text-[11px] font-bold text-[#4c3a7a]">Live Preview</span>
              </div>

              <div
                className="p-6 sm:p-8"
                style={{ backgroundColor: selectedTemplate.accentBg, color: selectedTemplate.accentText }}
              >
                <div className="flex items-center justify-between mb-6 pb-4 border-b border-current/10">
                  <div>
                    <div className="font-bold text-base">{salonName}</div>
                    <div className="text-xs opacity-70">{city} · {phone}</div>
                  </div>
                  <span
                    className="px-3.5 py-1.5 rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: selectedTemplate.accentButton }}
                  >
                    Book Now
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 gap-6 items-center mb-8">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider opacity-65">
                      {selectedTemplate.category}
                    </span>
                    <h3 className="nx-heading text-2xl sm:text-3xl font-bold mt-1 mb-3">
                      {selectedTemplate.heroTitle}
                    </h3>
                    <p className="text-sm opacity-80 leading-relaxed">{tagline}</p>
                  </div>
                  <img
                    src={selectedTemplate.heroImage}
                    alt={salonName}
                    className="w-full h-56 object-cover object-top rounded-2xl shadow-md"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {services.map((s, idx) => (
                    <div
                      key={`${s.name}-${idx}`}
                      className="rounded-xl p-3.5 flex items-center justify-between border border-current/10"
                      style={{ backgroundColor: selectedTemplate.surfaceBg }}
                    >
                      <div>
                        <div className="font-bold text-sm">{s.name}</div>
                        <div className="text-xs opacity-70">{s.durationMin} mins</div>
                      </div>
                      <div className="font-bold text-sm">₹{s.priceInr.toLocaleString('en-IN')}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
          <div className="rounded-2xl bg-white border border-[#e5e7f0] p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-bold text-lg text-[#151c27] flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-[#b8004d]" /> Salon Bookings &amp; Deposits
              </h2>
              <span className="text-xs text-[#525b6c]">Synced with Customer App checkouts</span>
            </div>

            {bookings.length === 0 ? (
              <div className="text-center py-12 text-sm text-[#525b6c]">
                No customer appointments booked yet in this session. Try booking from the Customer App (`/?app=1`) to see live bookings appear here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e5e7f0] text-xs text-[#525b6c] uppercase">
                      <th className="py-2.5 pr-4">Customer</th>
                      <th className="py-2.5 pr-4">Salon &amp; Service</th>
                      <th className="py-2.5 pr-4">Slot</th>
                      <th className="py-2.5 pr-4">Total</th>
                      <th className="py-2.5">25% Deposit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.id} className="border-b border-[#f1f3f8]">
                        <td className="py-3 pr-4">
                          <div className="font-semibold">{b.customerName}</div>
                          <div className="text-xs text-[#525b6c]">{b.customerPhone}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-semibold">{b.serviceName}</div>
                          <div className="text-xs text-[#525b6c]">{b.salonName}</div>
                        </td>
                        <td className="py-3 pr-4 text-xs">{b.date} · {b.time}</td>
                        <td className="py-3 pr-4 font-semibold">₹{b.priceInr.toLocaleString('en-IN')}</td>
                        <td className="py-3 font-bold text-emerald-700">₹{b.depositInr.toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
