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
            A preview is not a published website. The free salon website offer is separate from the Free Forever SalonOS software plan; choosing Free Forever does not by itself prove that a website has been published. The free website offer is available for 14 days without advance payment. Publishing eligibility and restrictions must be checked against the offer terms and your workspace setup.
          </p>
          <p className="mt-3 nx-t-body nx-body-ink">
            The published pricing comparison lists Custom Domain Connection from Grow onward. Buying or renewing a domain name, DNS changes and third-party setup/provider costs may be separate. Confirm the complete scope and charge before connecting a domain.
          </p>
          <p className="mt-3 nx-t-body nx-body-ink">
            Template preview is not a source-code download or a transfer of template ownership. The public catalogue contains live website demos, not downloadable template packs.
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
            <li><strong>Domain:</strong> the pricing comparison lists custom-domain connection from Grow; domain purchase, renewal and provider/setup charges are separate.</li>
          </ol>
        </div>
      </div>
    </section>
  );
}
