import { ArrowRight } from "lucide-react";

export function NexoraWebsiteOfferInfo() {
  return (
    <section id="free-salon-website" className="nx-section nx-surface" aria-labelledby="nexora-free-site-title">
      <div className="mx-auto grid max-w-[1280px] items-center gap-6 px-4 sm:px-6 lg:grid-cols-[1.15fr_.85fr] lg:px-8">
        <div>
          <p className="nx-t-small font-bold nx-accent-strong">FREE SALON WEBSITE OFFER</p>
          <h2 id="nexora-free-site-title" className="mt-2 nx-t-heading font-extrabold nx-ink">Preview, customise and publish are three different steps.</h2>
          <p className="mt-3 nx-t-body nx-body-ink">
            NEXORA offers a free salon website option with 16 templates across 15 categories. You can preview the designs, then customise your salon name, branding, services, prices, images and contact details using the fields available in the selected template.
          </p>
          <p className="mt-3 nx-t-body nx-body-ink">
            A preview is not a published website. Publishing eligibility, custom-domain setup and any separate domain charges depend on the approved plan and current setup conditions. Confirm those details before relying on a custom domain or treating a preview as a live site.
          </p>
          <a className="mt-5 inline-flex items-center gap-2 font-bold nx-accent-strong hover:underline" href="/pricing#comparison">
            Compare website options and plans <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="rounded-2xl border nx-border nx-surface-tint p-5">
          <h3 className="nx-t-lead font-bold nx-ink">What each step means</h3>
          <ol className="mt-4 space-y-3 nx-t-body nx-body-ink">
            <li><strong>Preview:</strong> inspect the layout using sample content.</li>
            <li><strong>Customise:</strong> add your own approved salon content in the editor.</li>
            <li><strong>Publish:</strong> make the configured website available to customers under the applicable plan and setup conditions.</li>
            <li><strong>Domain:</strong> connect or use a custom domain only where eligibility and setup terms permit.</li>
          </ol>
        </div>
      </div>
    </section>
  );
}
