import React, { useState } from 'react';
import { ArrowLeft, MapPin, Star, Calendar, CheckCircle2, Sparkles } from 'lucide-react';
import { SALON_TEMPLATES, type SalonServiceItem, type SalonTemplate } from '../data/templates';
import { ThemeToggle } from './ThemeToggle';

interface CustomerPortalProps {
  onBack: () => void;
  onPreviewTemplate: (tpl: SalonTemplate) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  onBack,
  onPreviewTemplate,
  isDark,
  onToggleTheme,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [bookingTarget, setBookingTarget] = useState<{
    salon: SalonTemplate;
    service: SalonServiceItem;
  } | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [date, setDate] = useState('2026-12-06');
  const [time, setTime] = useState('11:30 AM');
  const [depositInfo, setDepositInfo] = useState<{ depositInr: number; balanceAtVenueInr: number } | null>(null);
  const [confirmedBookingId, setConfirmedBookingId] = useState<string | null>(null);

  const categories = ['All', ...Array.from(new Set(SALON_TEMPLATES.map((t) => t.category)))];

  const filtered =
    selectedCategory === 'All'
      ? SALON_TEMPLATES
      : SALON_TEMPLATES.filter((t) => t.category === selectedCategory);

  const openBooking = async (salon: SalonTemplate, service: SalonServiceItem) => {
    setBookingTarget({ salon, service });
    setConfirmedBookingId(null);
    try {
      const res = await fetch(`/api/booking-deposit?totalInr=${service.priceInr}`);
      if (res.ok) {
        const data = await res.json();
        setDepositInfo({
          depositInr: data.depositInr,
          balanceAtVenueInr: data.balanceAtVenueInr,
        });
      }
    } catch {
      const dep = Math.round(service.priceInr * 0.25);
      setDepositInfo({ depositInr: dep, balanceAtVenueInr: service.priceInr - dep });
    }
  };

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingTarget) return;
    const res = await fetch('/api/booking-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salonSlug: bookingTarget.salon.slug,
        salonName: bookingTarget.salon.demoBrand,
        serviceName: bookingTarget.service.name,
        priceInr: bookingTarget.service.priceInr,
        customerName,
        customerPhone,
        date,
        time,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setConfirmedBookingId(data.booking?.id || 'confirmed');
    }
  };

  return (
    <div className="min-h-screen bg-[#f9f9ff] dark:bg-[#0c0f1a] text-[#151c27] dark:text-slate-100 transition-colors duration-300">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0f1320]/90 backdrop-blur-md border-b border-[#e5e7f0] dark:border-white/10 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 transition-colors duration-300">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#dce0ec] dark:border-white/15 text-xs font-semibold text-[#151c27] dark:text-slate-200 hover:bg-[#f6f7fb] dark:hover:bg-white/5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> NEXORA Home
          </button>
          <div>
            <div className="font-bold text-sm text-[#151c27] dark:text-white">NEXORA Customer App</div>
            <div className="text-[11px] text-[#525b6c] dark:text-slate-400">Discover salons &amp; book appointments</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 sm:gap-3">
          <ThemeToggle isDark={isDark} onToggle={onToggleTheme} />
          <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-[#fff1f1] dark:bg-[#b8004d]/20 text-[#b8004d] dark:text-[#ff6da6]">
            <Sparkles className="w-3 h-3" /> 16 Salon Showcases
          </span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="mb-6">
          <h1 className="nx-heading text-2xl sm:text-3xl font-bold text-[#151c27] dark:text-white">
            Explore Salons &amp; Template Demos
          </h1>
          <p className="text-sm text-[#525b6c] dark:text-slate-400 mt-1">
            Browse category demos, check transparent pricing and test instant 25%-deposit slot booking.
          </p>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-3 mb-6">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition ${
                selectedCategory === cat
                  ? 'bg-[#15182b] dark:bg-[#b8004d] text-white border-[#15182b] dark:border-[#b8004d]'
                  : 'bg-white dark:bg-[#141827] text-[#525b6c] dark:text-slate-300 border-[#e2e5f0] dark:border-white/10 hover:text-[#151c27] dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((salon) => (
            <div
              key={salon.id}
              className="rounded-2xl bg-white dark:bg-[#141827] border border-[#e5e7f0] dark:border-white/10 overflow-hidden shadow-xs flex flex-col transition-colors"
            >
              <div className="relative h-48 overflow-hidden bg-[#f1f2f7] dark:bg-[#1b2135]">
                <img
                  src={salon.heroImage}
                  alt={salon.demoBrand}
                  className="w-full h-full object-cover object-top"
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 dark:bg-[#0f1320]/90 text-[#151c27] dark:text-white text-[10px] font-extrabold tracking-wide uppercase shadow-xs">
                  Template Demo · {salon.category}
                </span>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-bold text-base text-[#151c27] dark:text-white">{salon.demoBrand}</h2>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#151c27] dark:text-slate-100">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {salon.rating}
                    </span>
                  </div>
                  <p className="text-xs text-[#525b6c] dark:text-slate-400 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5" /> {salon.city}
                  </p>

                  <div className="mt-4 space-y-2">
                    {salon.services.slice(0, 2).map((srv) => (
                      <div
                        key={srv.name}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#f8f9fd] dark:bg-[#1b2135] px-3 py-2 text-xs transition-colors"
                      >
                        <span className="font-semibold text-[#151c27] dark:text-slate-100 truncate">{srv.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-[#151c27] dark:text-slate-200">₹{srv.priceInr.toLocaleString('en-IN')}</span>
                          <button
                            type="button"
                            onClick={() => openBooking(salon, srv)}
                            className="px-2.5 py-1 rounded-md bg-[#b8004d] text-white font-bold hover:bg-[#99003f] transition"
                          >
                            Book
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onPreviewTemplate(salon)}
                  className="w-full py-2 rounded-xl border border-[#dce0ec] dark:border-white/15 text-xs font-bold text-[#151c27] dark:text-slate-200 hover:bg-[#f6f7fc] dark:hover:bg-white/5 transition"
                >
                  Open Full Website
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>

      {bookingTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141827] p-6 shadow-2xl border border-[#e5e7f0] dark:border-white/10 transition-colors">
            {confirmedBookingId ? (
              <div className="text-center space-y-4 py-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <h3 className="font-bold text-xl text-[#151c27] dark:text-white">Appointment Confirmed</h3>
                <p className="text-sm text-[#525b6c] dark:text-slate-300">
                  Booked <strong>{bookingTarget.service.name}</strong> at{' '}
                  <strong>{bookingTarget.salon.demoBrand}</strong> for {date} at {time}.
                </p>
                <p className="text-xs text-[#525b6c] dark:text-slate-400">Reference ID: {confirmedBookingId}</p>
                <button
                  type="button"
                  onClick={() => setBookingTarget(null)}
                  className="w-full py-2.5 rounded-xl bg-[#15182b] dark:bg-[#b8004d] text-white text-sm font-bold"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={submitBooking} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-lg text-[#151c27] dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#b8004d] dark:text-[#ff5c9b]" /> Book Appointment
                  </h3>
                  <button
                    type="button"
                    onClick={() => setBookingTarget(null)}
                    className="text-xs font-semibold text-[#525b6c] dark:text-slate-400 hover:text-[#151c27] dark:hover:text-white"
                  >
                    Close
                  </button>
                </div>

                <div className="rounded-xl bg-[#f8f9fd] dark:bg-[#1b2135] p-3.5 text-sm transition-colors">
                  <div className="font-bold text-[#151c27] dark:text-white">{bookingTarget.service.name}</div>
                  <div className="text-xs text-[#525b6c] dark:text-slate-400">{bookingTarget.salon.demoBrand} · {bookingTarget.service.durationMin} mins</div>
                  {depositInfo && (
                    <div className="mt-2 pt-2 border-t border-[#e5e7f0] dark:border-white/10 flex justify-between text-xs text-[#151c27] dark:text-slate-200">
                      <span>25% Booking Deposit: <strong>₹{depositInfo.depositInr}</strong></span>
                      <span>At Venue: <strong>₹{depositInfo.balanceAtVenueInr}</strong></span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Date</label>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                      className="w-full h-10 rounded-lg border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Time Slot</label>
                    <select
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      className="w-full h-10 rounded-lg border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 px-3 text-sm"
                    >
                      <option>10:30 AM</option>
                      <option>11:30 AM</option>
                      <option>02:00 PM</option>
                      <option>04:30 PM</option>
                      <option>06:00 PM</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Your Name</label>
                  <input
                    type="text"
                    required
                    placeholder="Priya Sharma"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">WhatsApp / Phone</label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98290 00000"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 px-3 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#b8004d] hover:bg-[#99003f] text-white text-sm font-bold"
                >
                  Confirm Appointment
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
