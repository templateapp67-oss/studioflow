import React, { useState } from 'react';
import { Monitor, Tablet, Smartphone, X, Sparkles, Calendar, Star, MapPin, Check } from 'lucide-react';
import type { SalonTemplate } from '../data/templates';

interface TemplatePreviewModalProps {
  template: SalonTemplate;
  templates: SalonTemplate[];
  onSelectTemplate: (tpl: SalonTemplate) => void;
  onClose: () => void;
  onCustomize: (tpl: SalonTemplate) => void;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';

export const TemplatePreviewModal: React.FC<TemplatePreviewModalProps> = ({
  template,
  templates,
  onSelectTemplate,
  onClose,
  onCustomize,
}) => {
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [bookedService, setBookedService] = useState<string | null>(null);

  const frameMaxWidth =
    viewport === 'desktop' ? 'max-w-[1160px]' : viewport === 'tablet' ? 'max-w-[780px]' : 'max-w-[400px]';

  const isDarkTemplate =
    template.accentBg.startsWith('#1') || template.accentBg.startsWith('#0');

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#121420]/75 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive preview of ${template.title}`}
    >
      {/* Top control bar */}
      <div className="mx-auto w-full max-w-[1260px] rounded-t-2xl bg-white border-b border-[#e5e7f0] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#2a1e4a] text-white font-bold flex items-center justify-center text-sm shrink-0">
            N
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm text-[#151c27] truncate">{template.title}</span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#f4f2fb] text-[#4c3a7a]">
                {template.id} {template.category}
              </span>
            </div>
            <p className="text-xs text-[#525b6c] truncate">
              Explore freely — no account needed to preview · Demo brand: {template.demoBrand}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Switch template"
            value={template.id}
            onChange={(e) => {
              const found = templates.find((t) => t.id === e.target.value);
              if (found) onSelectTemplate(found);
            }}
            className="h-9 rounded-lg border border-[#d6d9e6] bg-white px-2.5 text-xs font-semibold text-[#151c27]"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} · {t.title}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-[#d6d9e6] bg-[#f8f9fc] p-0.5">
            {(
              [
                { id: 'desktop', label: 'Desktop', Icon: Monitor },
                { id: 'tablet', label: 'Tablet', Icon: Tablet },
                { id: 'mobile', label: 'Mobile', Icon: Smartphone },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition ${
                  viewport === id
                    ? 'bg-[#15182b] text-white'
                    : 'text-[#525b6c] hover:text-[#151c27]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onCustomize(template)}
            className="h-9 px-3.5 rounded-lg border border-[#d6d9e6] bg-white hover:bg-[#f6f6fb] text-xs font-bold text-[#151c27] transition"
          >
            Customize this template
          </button>

          <button
            type="button"
            onClick={() => onCustomize(template)}
            className="h-9 px-4 rounded-lg bg-[#15182b] hover:bg-[#232846] text-xs font-bold text-white transition"
          >
            Create my website with this template
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#d6d9e6] text-[#525b6c] hover:text-[#151c27] hover:bg-[#f4f5fa]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Rendered template viewport */}
      <div className="mx-auto w-full max-w-[1260px] flex-1 overflow-y-auto rounded-b-2xl bg-[#eef0f6] p-3 sm:p-6">
        <div
          className={`mx-auto w-full ${frameMaxWidth} rounded-2xl overflow-hidden shadow-2xl border border-black/10 transition-all duration-300`}
          style={{ backgroundColor: template.accentBg, color: template.accentText }}
        >
          {/* Salon site top nav */}
          <header
            className="px-6 py-4 flex items-center justify-between gap-4 border-b"
            style={{
              borderColor: isDarkTemplate ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-full border flex items-center justify-center font-bold text-sm shrink-0"
                style={{
                  borderColor: isDarkTemplate ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.2)',
                }}
              >
                {template.demoBrand.charAt(0)}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">{template.demoBrand}</div>
                <div className="text-[11px] opacity-70 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> {template.city}
                </div>
              </div>
            </div>

            {viewport !== 'mobile' && (
              <nav className="hidden md:flex items-center gap-5 text-xs font-semibold opacity-85">
                <a href="#preview-services" className="hover:opacity-100">Services</a>
                <a href="#preview-team" className="hover:opacity-100">Specialists</a>
                <a href="#preview-gallery" className="hover:opacity-100">Gallery</a>
              </nav>
            )}

            <a
              href="#preview-services"
              className="px-4 py-2 rounded-full text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: template.accentButton }}
            >
              Book Appointment
            </a>
          </header>

          {/* Salon site hero */}
          <section className={`p-6 sm:p-10 grid gap-8 items-center ${viewport === 'mobile' ? 'grid-cols-1' : 'md:grid-cols-2'}`}>
            <div>
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wide uppercase mb-4"
                style={{ backgroundColor: template.surfaceBg }}
              >
                <Sparkles className="w-3 h-3" /> {template.category}
              </span>
              <h1 className="nx-heading text-3xl sm:text-4xl font-bold leading-tight mb-4">
                {template.heroTitle}
              </h1>
              <p className="text-sm sm:text-base opacity-80 leading-relaxed mb-6">
                {template.heroSubtitle}
              </p>

              <div className="flex flex-wrap gap-3 mb-6">
                <a
                  href="#preview-services"
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-white inline-flex items-center gap-2"
                  style={{ backgroundColor: template.accentButton }}
                >
                  <Calendar className="w-3.5 h-3.5" /> Book Your Visit
                </a>
                <a
                  href="#preview-services"
                  className="px-5 py-2.5 rounded-full text-xs font-bold border"
                  style={{
                    borderColor: isDarkTemplate ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)',
                  }}
                >
                  Explore Services
                </a>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-5 border-t" style={{ borderColor: isDarkTemplate ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }}>
                <div>
                  <div className="text-xl font-bold flex items-center gap-1">
                    {template.rating} <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  </div>
                  <div className="text-[11px] opacity-70">Client Rating</div>
                </div>
                <div>
                  <div className="text-xl font-bold">{template.services.length}+</div>
                  <div className="text-[11px] opacity-70">Signature Services</div>
                </div>
                <div>
                  <div className="text-xl font-bold">{template.team.length}</div>
                  <div className="text-[11px] opacity-70">Specialists</div>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="rounded-3xl overflow-hidden aspect-[4/4.3] shadow-lg">
                <img
                  src={template.heroImage}
                  alt={template.demoBrand}
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div
                className="mt-3 sm:mt-0 sm:absolute sm:bottom-4 sm:left-4 sm:right-4 rounded-xl p-3.5 backdrop-blur-md shadow-md border"
                style={{
                  backgroundColor: isDarkTemplate ? 'rgba(24,24,28,0.88)' : 'rgba(255,255,255,0.92)',
                  borderColor: isDarkTemplate ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)',
                }}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                  Signature Highlights
                </div>
                <div className="text-xs font-semibold mt-0.5">
                  {template.highlights.join(' · ')}
                </div>
              </div>
            </div>
          </section>

          {/* Services grid */}
          <section id="preview-services" className="px-6 sm:px-10 py-8">
            <div className="flex items-end justify-between gap-4 mb-5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest opacity-65">Service Menu</p>
                <h2 className="nx-heading text-2xl font-bold">Curated Treatments &amp; Pricing</h2>
              </div>
              {bookedService && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                  <Check className="w-3.5 h-3.5" /> Selected: {bookedService}
                </div>
              )}
            </div>

            <div className={`grid gap-4 ${viewport === 'mobile' ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
              {template.services.map((service) => (
                <div
                  key={service.name}
                  className="rounded-2xl overflow-hidden border flex flex-col"
                  style={{
                    backgroundColor: template.surfaceBg,
                    borderColor: isDarkTemplate ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                  }}
                >
                  {service.image && (
                    <img
                      src={service.image}
                      alt={service.name}
                      className="w-full h-40 object-cover"
                    />
                  )}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-bold text-sm">{service.name}</h3>
                        <span className="font-bold text-sm shrink-0">₹{service.priceInr.toLocaleString('en-IN')}</span>
                      </div>
                      <p className="text-xs opacity-75 mt-1">{service.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t text-xs" style={{ borderColor: isDarkTemplate ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }}>
                      <span className="opacity-70">{service.durationMin} mins</span>
                      <button
                        type="button"
                        onClick={() => setBookedService(service.name)}
                        className="px-3 py-1.5 rounded-lg font-bold text-white"
                        style={{ backgroundColor: template.accentButton }}
                      >
                        Select Slot
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Specialists */}
          <section id="preview-team" className="px-6 sm:px-10 py-8">
            <p className="text-[11px] font-bold uppercase tracking-widest opacity-65">Team</p>
            <h2 className="nx-heading text-2xl font-bold mb-5">Meet Our Specialists</h2>
            <div className={`grid gap-4 ${viewport === 'mobile' ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
              {template.team.map((member) => (
                <div
                  key={member.name}
                  className="rounded-2xl overflow-hidden border p-3 flex items-center gap-3"
                  style={{
                    backgroundColor: template.surfaceBg,
                    borderColor: isDarkTemplate ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                  }}
                >
                  <img
                    src={member.image}
                    alt={member.name}
                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{member.name}</div>
                    <div className="text-xs opacity-75 truncate">{member.role}</div>
                    <div className="text-[11px] opacity-60 mt-0.5">{member.experience} experience</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
