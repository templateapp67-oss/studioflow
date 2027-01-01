import { ArrowRight, Bot, ImagePlus, Mic2, Sparkles, WandSparkles } from 'lucide-react';
import { NEXORA_AI_TOOLS, NEXORA_AI_TOOL_ACCURACY_NOTE } from '../../lib/nexoraAiTools';
import { NEXORA_PROMO_STUDIO_PATH } from '../../lib/nexoraLandingContent';

const icons = {
  'ai-offer-creator': WandSparkles,
  'ai-poster-creator': ImagePlus,
  'ai-business-assistant': Bot,
  'ai-voice-booking': Mic2,
} as const;

/**
 * Shared, prominent AI feature overview for the homepage and About page.
 * Descriptions and plan availability come from the approved comparison matrix.
 */
export function NexoraAiToolsOverview({ variant = 'homepage' }: { variant?: 'homepage' | 'about' }) {
  const compact = variant === 'homepage';

  return (
    <section
      id="ai-tools"
      aria-labelledby="nexora-ai-tools-title"
      className={compact ? 'nx-section nx-surface-alt' : 'scroll-mt-20 border-y border-[#eadfed] bg-white py-14 sm:py-20'}
    >
      <div className={compact ? 'mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8' : 'mx-auto max-w-7xl px-5 sm:px-8'}>
        <div className="max-w-3xl">
          <p className={compact ? 'nx-t-small font-bold nx-accent-strong' : 'text-sm font-bold uppercase tracking-[0.16em] text-[#775481]'}>
            NEXORA AI · PRACTICAL TOOLS
          </p>
          <h2 id="nexora-ai-tools-title" className={compact ? 'mt-2 nx-t-heading font-extrabold nx-ink' : 'mt-2 text-3xl font-extrabold tracking-tight text-[#312347] sm:text-4xl'}>
            AI tools for salon marketing, business support and customer booking
          </h2>
          <p className={compact ? 'mt-3 nx-t-body nx-body-ink' : 'mt-4 leading-7 text-[#665d6c]'}>
            Explore existing AI promotion and booking tools and the AI access listed in the NEXORA plan comparison. Each tool has a different purpose and plan access; AI Voice Booking is a guided customer flow, not an automatic booking confirmation.
          </p>
        </div>

        <div className={compact ? 'mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4' : 'mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4'}>
          {NEXORA_AI_TOOLS.map((tool) => {
            const Icon = icons[tool.id];
            return (
              <article key={tool.id} className={compact
                ? 'flex min-w-0 flex-col rounded-2xl border nx-border nx-surface p-5'
                : 'flex min-w-0 flex-col rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5 sm:p-6'}
              >
                <span className={compact
                  ? 'grid h-11 w-11 place-items-center rounded-xl nx-surface-deep nx-on-dark'
                  : 'grid h-11 w-11 place-items-center rounded-xl bg-[#312347] text-white'}
                >
                  {tool.id === 'ai-voice-booking' ? <Sparkles size={21} aria-hidden="true" /> : <Icon size={21} aria-hidden="true" />}
                </span>
                <p className={compact ? 'mt-4 nx-t-caption font-bold nx-accent-strong' : 'mt-4 text-xs font-bold uppercase tracking-[0.12em] text-[#775481]'}>
                  {tool.category}
                </p>
                <h3 className={compact ? 'mt-1 nx-t-lead font-bold nx-ink' : 'mt-1 text-lg font-extrabold text-[#312347]'}>
                  {tool.title}
                </h3>
                <p className={compact ? 'mt-2 flex-1 nx-t-small nx-body-ink' : 'mt-2 flex-1 text-sm leading-6 text-[#665d6c]'}>
                  {tool.description}
                </p>
                <p className={compact
                  ? 'mt-4 rounded-xl nx-surface-alt px-3 py-2 nx-t-caption font-semibold nx-ink'
                  : 'mt-4 rounded-xl border border-[#eadfed] bg-white px-3 py-2 text-xs font-semibold leading-5 text-[#49345e]'}
                >
                  {tool.planAccess}
                </p>
                <a href={tool.href} className={compact
                  ? 'mt-4 inline-flex min-h-10 items-center gap-2 nx-t-small font-bold nx-accent-strong hover:underline'
                  : 'mt-4 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[#65466a] underline-offset-2 hover:underline'}
                >
                  {tool.id === 'ai-voice-booking' ? 'Explore voice booking' : 'Compare availability'}
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </div>

        <p className={compact ? 'mt-5 max-w-5xl nx-t-small nx-muted' : 'mt-5 max-w-5xl text-xs leading-6 text-[#756b7b]'}>
          {NEXORA_AI_TOOL_ACCURACY_NOTE}
        </p>
        <p className={compact ? 'mt-3 nx-t-small nx-body-ink' : 'mt-3 text-sm text-[#665d6c]'}>
          <a href={NEXORA_PROMO_STUDIO_PATH} className="font-bold underline underline-offset-2">Open Promo Studio (owner sign-in)</a>
          {' · '}
          <a href="/salon-os#ai-tools" className="font-bold underline underline-offset-2">View AI tools inside SalonOS</a>
          {' · '}
          <a href="/pricing#comparison" className="font-bold underline underline-offset-2">See the plan comparison</a>
        </p>
      </div>
    </section>
  );
}
