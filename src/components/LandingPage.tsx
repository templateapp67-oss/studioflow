import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Eye,
  LayoutTemplate,
  Rocket,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  FAQ_ITEMS,
  PRICING_PLANS,
  SALON_TEMPLATES,
  type SalonTemplate,
} from '../data/templates';
import { ThemeToggle } from './ThemeToggle';

interface LandingPageProps {
  onOpenPreview: (tpl: SalonTemplate) => void;
  onCustomizeTemplate: (tpl: SalonTemplate) => void;
  onOpenLogin: () => void;
  onOpenCustomerApp: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenPreview,
  onCustomizeTemplate,
  onOpenLogin,
  onOpenCustomerApp,
  isDark,
  onToggleTheme,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [billingCycle, setBillingCycle] = useState<'yearly' | 'monthly'>('yearly');
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoForm, setDemoForm] = useState({
    salonName: '',
    ownerName: '',
    phone: '',
    city: 'Jaipur',
  });
  const [demoStatus, setDemoStatus] = useState<string | null>(null);

  const heroTemplate = SALON_TEMPLATES[0];
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(SALON_TEMPLATES.map((t) => t.category)))],
    []
  );

  const filteredTemplates = useMemo(
    () =>
      selectedCategory === 'All'
        ? SALON_TEMPLATES
        : SALON_TEMPLATES.filter((t) => t.category === selectedCategory),
    [selectedCategory]
  );

  const submitDemoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoStatus(null);
    try {
      const res = await fetch('/api/nexora-demo-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(demoForm),
      });
      if (res.ok) {
        setDemoStatus('Demo request received! Our team will reach out shortly.');
        setDemoForm({ salonName: '', ownerName: '', phone: '', city: 'Jaipur' });
      } else {
        setDemoStatus('Please provide your salon name and phone number.');
      }
    } catch {
      setDemoStatus('Could not submit request right now. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[#f9f9ff] text-[#151c27] dark:bg-[#0c0f1a] dark:text-slate-100 transition-colors duration-300">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0f1320]/90 backdrop-blur-md border-b border-[#eceef6] dark:border-white/10 transition-colors duration-300">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 h-[72px] flex items-center justify-between gap-4">
          <a href="#top" className="flex items-center gap-2.5 shrink-0">
            <span className="w-9 h-9 rounded-xl bg-[#2a1e4a] dark:bg-[#3f2c70] text-white font-extrabold flex items-center justify-center text-base transition-colors">
              N
            </span>
            <div className="leading-tight">
              <div className="font-extrabold text-sm tracking-[0.16em] text-[#151c27] dark:text-white">NEXORA</div>
              <div className="text-[10px] font-bold tracking-[0.2em] text-[#525b6c] dark:text-slate-400">SALON OS</div>
            </div>
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-semibold text-[#313949] dark:text-slate-300">
            <a href="#nexora-categories" className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition">Categories</a>
            <a href="#nexora-template-library" className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition">16 Templates</a>
            <a href="#how-it-works" className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition">How It Works</a>
            <a href="#features" className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition">Features</a>
            <a href="#pricing" className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition">Pricing</a>
            <button
              type="button"
              onClick={onOpenCustomerApp}
              className="hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition"
            >
              Customer App
            </button>
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <ThemeToggle isDark={isDark} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-3 py-2 text-sm font-bold text-[#151c27] dark:text-slate-200 hover:text-[#b8004d] dark:hover:text-[#ff5c9b] transition"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onCustomizeTemplate(heroTemplate)}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-xl bg-[#b8004d] hover:bg-[#99003f] text-white text-sm font-bold shadow-xs transition"
            >
              Get Started <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section
        id="top"
        className="relative overflow-hidden bg-linear-to-br from-[#fcfbff] via-[#fbf7fb] to-[#f8eff3] dark:from-[#0f1320] dark:via-[#14172a] dark:to-[#1e1326] border-b border-[#eceef6] dark:border-white/10 transition-colors duration-300"
      >
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 py-14 sm:py-20 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#191f33] border border-[#e6e4ef] dark:border-white/10 shadow-2xs text-[11px] font-extrabold tracking-widest uppercase text-[#3c3157] dark:text-slate-200 transition-colors">
              <Sparkles className="w-3.5 h-3.5 text-[#b8004d] dark:text-[#ff5c9b]" />
              Your Salon. Your Website. Your Brand.
            </div>

            <h1 className="nx-heading text-4xl sm:text-5xl lg:text-[56px] font-extrabold leading-[1.06] text-[#15182b] dark:text-white">
              Launch Your Salon Website in 30 Minutes
            </h1>

            <p className="text-base sm:text-lg text-[#4c5567] dark:text-slate-300 leading-relaxed max-w-xl">
              Create a professional website for your salon without coding. Choose a design, add
              your services and business details, then share your website with customers.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <a
                href="#nexora-template-library"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#b8004d] hover:bg-[#99003f] text-white text-sm font-bold shadow-sm transition"
              >
                Explore Templates <ArrowRight className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => onCustomizeTemplate(heroTemplate)}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white dark:bg-[#191f33] border border-[#dccfb8] dark:border-white/15 hover:border-[#b8004d] dark:hover:border-[#ff5c9b] text-[#151c27] dark:text-slate-100 text-sm font-bold transition"
              >
                Get Started <Rocket className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl text-sm font-bold text-[#4c3a7a] dark:text-indigo-300 hover:underline"
              >
                Request Demo
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 text-xs font-semibold text-[#525b6c] dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[#6d4b7e] dark:text-indigo-400" /> 16 ready-made designs
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[#6d4b7e] dark:text-indigo-400" /> No coding required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[#6d4b7e] dark:text-indigo-400" /> Preview before signup
              </span>
            </div>
          </div>

          {/* Interactive Browser Frame */}
          <div className="lg:col-span-6 relative">
            <div className="hidden sm:flex items-center gap-2.5 absolute -top-5 right-4 z-20 rounded-2xl bg-white dark:bg-[#191f33] border border-[#e6e4ef] dark:border-white/10 shadow-lg px-4 py-2.5 transition-colors">
              <span className="w-8 h-8 rounded-full bg-[#fff1f4] dark:bg-[#b8004d]/20 text-[#b8004d] dark:text-[#ff5c9b] flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-[#151c27] dark:text-white">Ready in 30 minutes</div>
                <div className="text-[11px] text-[#525b6c] dark:text-slate-400">Simple guided setup</div>
              </div>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#141827] border border-[#e5e7f0] dark:border-white/10 shadow-xl overflow-hidden transition-colors">
              <div className="px-4 py-3 border-b border-[#eceef6] dark:border-white/10 flex items-center gap-3 bg-[#fafbfe] dark:bg-[#1a2033]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                </div>
                <div className="flex-1 rounded-lg bg-white dark:bg-[#0f1320] border border-[#e5e7f0] dark:border-white/10 px-3 py-1 text-center text-xs font-medium text-[#525b6c] dark:text-slate-300">
                  ● ziyahairstudio.nexora.in
                </div>
              </div>

              <div className="p-4 sm:p-5 bg-[#faf7f2] dark:bg-[#161b2c] transition-colors">
                <div className="rounded-2xl overflow-hidden border border-[#e8dfd4] dark:border-white/10 bg-[#fbf5f0] p-4 sm:p-5">
                  <div className="flex items-center justify-between text-[10px] font-bold tracking-wider uppercase text-[#6e5a4f] mb-3">
                    <span className="px-2 py-0.5 rounded-sm bg-[#241815] text-white">NEXORA</span>
                    <span>ZIYA WOMEN&apos;S HAIR STUDIO</span>
                  </div>

                  <div className="grid sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-7 space-y-2.5">
                      <div className="text-[10px] font-bold tracking-wider uppercase text-[#7a6458]">
                        BENGALURU · ZIYA WOMEN&apos;S HAIR STUDIO
                      </div>
                      <h2 className="nx-heading text-lg font-bold text-[#241815]">
                        NEXORA {heroTemplate.title}
                      </h2>
                      <p className="text-xs text-[#5d4c43] leading-relaxed">
                        {heroTemplate.heroSubtitle}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenPreview(heroTemplate)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#241815] text-white text-xs font-bold"
                      >
                        Explore services
                      </button>
                    </div>
                    <div className="sm:col-span-5">
                      <img
                        src={heroTemplate.heroImage}
                        alt={heroTemplate.title}
                        className="w-full h-36 object-cover object-top rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-4">
                    {heroTemplate.services.slice(0, 3).map((srv) => (
                      <div
                        key={srv.name}
                        className="rounded-lg bg-white/80 border border-[#e7ddd2] px-2.5 py-2"
                      >
                        <div className="text-[11px] font-medium text-[#5d4c43] truncate">
                          {srv.name}
                        </div>
                        <div className="text-xs font-extrabold text-[#241815] mt-0.5">
                          ₹{srv.priceInr.toLocaleString('en-IN')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#151c27] dark:text-white">NEXORA {heroTemplate.title}</div>
                    <div className="text-xs text-[#525b6c] dark:text-slate-400">Actual template artwork, services and pricing</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPreview(heroTemplate)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15182b] hover:bg-[#232846] dark:bg-[#b8004d] dark:hover:bg-[#99003f] text-white text-xs font-bold transition"
                  >
                    <Eye className="w-4 h-4" /> Open interactive preview
                  </button>
                </div>
              </div>
            </div>

            <div className="hidden sm:inline-flex items-center gap-2.5 mt-4 rounded-2xl bg-white dark:bg-[#191f33] border border-[#e6e4ef] dark:border-white/10 shadow-md px-4 py-2.5 transition-colors">
              <span className="w-8 h-8 rounded-full bg-[#f5f3ff] dark:bg-indigo-500/20 text-[#5b21b6] dark:text-indigo-300 flex items-center justify-center">
                <Send className="w-3.5 h-3.5" />
              </span>
              <div>
                <div className="text-xs font-bold text-[#151c27] dark:text-white">Try before you sign up</div>
                <div className="text-[11px] text-[#525b6c] dark:text-slate-400">Desktop, tablet &amp; mobile</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Popular Categories + 16 Templates Library */}
      <section id="nexora-categories" className="max-w-[1260px] mx-auto px-4 sm:px-6 pt-16 pb-8">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-extrabold tracking-widest uppercase text-[#b8004d] dark:text-[#ff5c9b]">
              Find Your Perfect Starting Point
            </p>
            <h2 className="nx-heading text-3xl sm:text-4xl font-extrabold text-[#15182b] dark:text-white mt-1">
              Popular salon categories
            </h2>
            <p className="text-sm text-[#525b6c] dark:text-slate-400 mt-1.5">
              Choose your business type to see its matching NEXORA template. Preview all 16 templates free.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white dark:bg-[#141827] border border-[#dce0ec] dark:border-white/15 text-xs font-bold text-[#151c27] dark:text-slate-200 hover:border-[#15182b] dark:hover:border-white/30 transition"
          >
            View All Templates <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                selectedCategory === cat
                  ? 'bg-[#15182b] dark:bg-[#b8004d] text-white border-[#15182b] dark:border-[#b8004d]'
                  : 'bg-white dark:bg-[#141827] text-[#313949] dark:text-slate-300 border-[#e2e5f0] dark:border-white/10 hover:border-[#b8004d] dark:hover:border-[#ff5c9b]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      <section id="nexora-template-library" className="max-w-[1260px] mx-auto px-4 sm:px-6 pb-20">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTemplates.map((tpl) => (
            <article
              key={tpl.id}
              className="rounded-2xl bg-white dark:bg-[#141827] border border-[#e5e7f0] dark:border-white/10 overflow-hidden shadow-2xs hover:shadow-md dark:hover:shadow-black/30 transition flex flex-col"
            >
              <div className="relative h-56 overflow-hidden bg-[#f1f2f7] dark:bg-[#1b2135]">
                <img
                  src={tpl.heroImage}
                  alt={tpl.title}
                  loading="lazy"
                  className="w-full h-full object-cover object-top hover:scale-105 transition duration-500"
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 dark:bg-[#0f1320]/90 text-[#15182b] dark:text-white text-[11px] font-extrabold shadow-xs">
                  {tpl.id} · {tpl.category}
                </span>
                <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-[#15182b]/85 text-white text-[11px] font-semibold">
                  From ₹{Math.min(...tpl.services.map((s) => s.priceInr)).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="text-[11px] font-bold text-[#525b6c] dark:text-slate-400">{tpl.city}</div>
                  <h3 className="nx-heading text-lg font-bold text-[#15182b] dark:text-white mt-0.5">{tpl.title}</h3>
                  <p className="text-xs text-[#525b6c] dark:text-slate-400 mt-1.5 leading-relaxed">{tpl.description}</p>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenPreview(tpl)}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-[#dce0ec] dark:border-white/15 text-xs font-bold text-[#15182b] dark:text-slate-200 hover:bg-[#f5f6fb] dark:hover:bg-white/5 transition"
                  >
                    <Eye className="w-3.5 h-3.5" /> View Full Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => onCustomizeTemplate(tpl)}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#15182b] hover:bg-[#252a49] dark:bg-[#b8004d] dark:hover:bg-[#99003f] text-white text-xs font-bold transition"
                  >
                    <Wand2 className="w-3.5 h-3.5" /> Customize
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="bg-white dark:bg-[#101421] border-y border-[#eceef6] dark:border-white/10 py-16 transition-colors duration-300">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-extrabold tracking-widest uppercase text-[#b8004d] dark:text-[#ff5c9b]">
              3-Step Publishing
            </p>
            <h2 className="nx-heading text-3xl sm:text-4xl font-extrabold text-[#15182b] dark:text-white mt-1">
              From template to live salon website in one sitting
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                step: '01',
                title: 'Choose a Template',
                desc: 'Pick from 16 category-tuned designs with real salon sections, service menus, galleries and specialist bios.',
                Icon: LayoutTemplate,
              },
              {
                step: '02',
                title: 'Add Services & Branding',
                desc: 'Fill in your salon name, INR prices, hours, WhatsApp number and team photos using simple workspace forms.',
                Icon: Wand2,
              },
              {
                step: '03',
                title: 'Publish & Accept Bookings',
                desc: 'Go live on your own salon link and manage appointments, customers, billing and WhatsApp reminders.',
                Icon: Rocket,
              },
            ].map(({ step, title, desc, Icon }) => (
              <div key={step} className="rounded-2xl bg-[#f9f9ff] dark:bg-[#161b2c] border border-[#e5e7f0] dark:border-white/10 p-6 transition-colors">
                <div className="flex items-center justify-between mb-4">
                  <span className="w-10 h-10 rounded-xl bg-[#15182b] dark:bg-[#b8004d]/25 text-white dark:text-[#ff70a8] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-extrabold tracking-widest text-[#b8004d] dark:text-[#ff5c9b]">STEP {step}</span>
                </div>
                <h3 className="font-bold text-lg text-[#15182b] dark:text-white">{title}</h3>
                <p className="text-sm text-[#525b6c] dark:text-slate-400 mt-2 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features / Why Nexora */}
      <section id="features" className="max-w-[1260px] mx-auto px-4 sm:px-6 py-16">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-extrabold tracking-widest uppercase text-[#b8004d] dark:text-[#ff5c9b]">
            NEXORA Salon OS
          </p>
          <h2 className="nx-heading text-3xl sm:text-4xl font-extrabold text-[#15182b] dark:text-white mt-1">
            Everything needed after your website goes live
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              title: 'Online Appointment Booking',
              desc: 'Real-time slot availability, service duration matching and 25% booking deposit support.',
              img: '/nexora-why/booking.webp',
            },
            {
              title: '16 Dedicated Category Designs',
              desc: 'Tailored storefronts for hair studios, barber shops, clinics, spas and bridal lounges.',
              img: '/nexora-why/templates.webp',
            },
            {
              title: 'Staff & Schedule Control',
              desc: 'Assign eligible specialists per service, manage shifts and track attendance.',
              img: '/nexora-why/staff.webp',
            },
            {
              title: 'AI Copy & Content Assist',
              desc: 'Generate salon introductions and promotional copy directly inside the owner workspace.',
              img: '/nexora-why/ai.webp',
            },
            {
              title: 'Customer Records & Recall',
              desc: 'Keep visit history, preferences, loyalty rewards and WhatsApp updates organised.',
              img: '/nexora-why/resume.webp',
            },
            {
              title: 'Jaipur Salon Growth Rewards',
              desc: 'Earn partner recognition, milestone rewards and spotlight visibility as bookings grow.',
              img: '/nexora-why/jaipur-awards.webp',
            },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl bg-white dark:bg-[#141827] border border-[#e5e7f0] dark:border-white/10 overflow-hidden transition-colors">
              <img src={item.img} alt={item.title} className="w-full h-44 object-cover" loading="lazy" />
              <div className="p-5">
                <h3 className="font-bold text-base text-[#15182b] dark:text-white">{item.title}</h3>
                <p className="text-xs text-[#525b6c] dark:text-slate-400 mt-1.5 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="bg-white dark:bg-[#101421] border-y border-[#eceef6] dark:border-white/10 py-16 transition-colors duration-300">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-extrabold tracking-widest uppercase text-[#b8004d] dark:text-[#ff5c9b]">
                Transparent INR Pricing
              </p>
              <h2 className="nx-heading text-3xl sm:text-4xl font-extrabold text-[#15182b] dark:text-white mt-1">
                Plans built for independent and multi-branch salons
              </h2>
              <p className="text-sm text-[#525b6c] dark:text-slate-400 mt-1.5">
                GST-inclusive annual plans with monthly option. Every plan includes a live salon website.
              </p>
            </div>

            <div className="inline-flex rounded-xl bg-[#f3f4fa] dark:bg-[#181e30] p-1 border border-[#e5e7f0] dark:border-white/10">
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                  billingCycle === 'yearly'
                    ? 'bg-[#15182b] dark:bg-[#b8004d] text-white'
                    : 'text-[#525b6c] dark:text-slate-400'
                }`}
              >
                Yearly (GST incl.)
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                  billingCycle === 'monthly'
                    ? 'bg-[#15182b] dark:bg-[#b8004d] text-white'
                    : 'text-[#525b6c] dark:text-slate-400'
                }`}
              >
                Monthly eq.
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {PRICING_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between border transition-colors ${
                  plan.recommended
                    ? 'bg-[#15182b] dark:bg-linear-to-b dark:from-[#26142e] dark:to-[#18152b] text-white border-[#15182b] dark:border-[#b8004d]/60 shadow-xl'
                    : 'bg-[#f9f9ff] dark:bg-[#161b2c] text-[#151c27] dark:text-slate-100 border-[#e5e7f0] dark:border-white/10'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-extrabold text-lg">{plan.name}</h3>
                    {plan.recommended && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#b8004d] text-white text-[10px] font-bold uppercase">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className={`text-xs mt-1 ${plan.recommended ? 'text-white/75' : 'text-[#525b6c] dark:text-slate-400'}`}>
                    {plan.tagline}
                  </p>

                  <div className="mt-5 mb-5">
                    <div className="text-3xl font-extrabold">
                      ₹{(billingCycle === 'yearly' ? plan.annualInr : plan.monthlyEqInr).toLocaleString('en-IN')}
                    </div>
                    <div className={`text-xs ${plan.recommended ? 'text-white/70' : 'text-[#525b6c] dark:text-slate-400'}`}>
                      {billingCycle === 'yearly' ? 'per year, GST inclusive' : 'per month equivalent'}
                    </div>
                  </div>

                  <ul className="space-y-2.5 text-xs">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check className={`w-4 h-4 shrink-0 ${plan.recommended ? 'text-emerald-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onCustomizeTemplate(heroTemplate)}
                  className={`mt-6 w-full py-2.5 rounded-xl text-xs font-bold transition ${
                    plan.recommended
                      ? 'bg-[#b8004d] hover:bg-[#99003f] text-white'
                      : 'bg-white dark:bg-[#0f1320] border border-[#dce0ec] dark:border-white/15 text-[#15182b] dark:text-slate-100 hover:border-[#15182b] dark:hover:border-white/30'
                  }`}
                >
                  Start with {plan.name}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Straight Answers / FAQ */}
      <section id="home-faq" className="max-w-[960px] mx-auto px-4 sm:px-6 py-16">
        <div className="text-center mb-10">
          <p className="text-xs font-extrabold tracking-widest uppercase text-[#b8004d] dark:text-[#ff5c9b]">
            Straight Answers
          </p>
          <h2 className="nx-heading text-3xl font-extrabold text-[#15182b] dark:text-white mt-1">
            Frequently asked questions
          </h2>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((item) => (
            <div key={item.q} className="rounded-2xl bg-white dark:bg-[#141827] border border-[#e5e7f0] dark:border-white/10 p-5 transition-colors">
              <h3 className="font-bold text-base text-[#15182b] dark:text-white">{item.q}</h3>
              <p className="text-sm text-[#525b6c] dark:text-slate-400 mt-1.5 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#15182b] dark:bg-[#090b14] border-t border-transparent dark:border-white/10 text-white py-10 transition-colors">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-white/75">
          <div>
            <span className="font-extrabold tracking-[0.16em] text-white">NEXORA SALON OS</span> · Jaipur, Rajasthan, India
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={onOpenCustomerApp} className="hover:text-white">
              Customer App
            </button>
            <button type="button" onClick={onOpenLogin} className="hover:text-white">
              Owner Sign In
            </button>
            <button type="button" onClick={() => setDemoModalOpen(true)} className="hover:text-white">
              Request Demo
            </button>
          </div>
        </div>
      </footer>

      {/* Request Demo Modal */}
      {demoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141827] p-6 shadow-2xl border border-[#e5e7f0] dark:border-white/10 transition-colors">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-[#151c27] dark:text-white">Request a NEXORA Demo</h3>
              <button
                type="button"
                onClick={() => setDemoModalOpen(false)}
                aria-label="Close demo modal"
                className="p-1 text-[#525b6c] dark:text-slate-400 hover:text-[#151c27] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitDemoRequest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Salon Name</label>
                <input
                  type="text"
                  required
                  value={demoForm.salonName}
                  onChange={(e) => setDemoForm((f) => ({ ...f, salonName: e.target.value }))}
                  placeholder="Aura Unisex Salon"
                  className="w-full h-10 rounded-xl border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Your Name</label>
                <input
                  type="text"
                  value={demoForm.ownerName}
                  onChange={(e) => setDemoForm((f) => ({ ...f, ownerName: e.target.value }))}
                  placeholder="Riya Kapoor"
                  className="w-full h-10 rounded-xl border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">Phone / WhatsApp</label>
                  <input
                    type="tel"
                    required
                    value={demoForm.phone}
                    onChange={(e) => setDemoForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="+91 98290 00000"
                    className="w-full h-10 rounded-xl border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525b6c] dark:text-slate-300 mb-1">City</label>
                  <input
                    type="text"
                    value={demoForm.city}
                    onChange={(e) => setDemoForm((f) => ({ ...f, city: e.target.value }))}
                    className="w-full h-10 rounded-xl border border-[#d6d9e6] dark:border-white/15 bg-white dark:bg-[#1b2135] text-[#151c27] dark:text-slate-100 px-3 text-sm"
                  />
                </div>
              </div>

              {demoStatus && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 p-2.5 rounded-lg">
                  {demoStatus}
                </p>
              )}

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#b8004d] hover:bg-[#99003f] text-white text-sm font-bold"
              >
                Submit Demo Request
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
