import { useEffect } from "react";
import { ArrowRight, ShieldCheck, Mic2 } from "lucide-react";
import { CUSTOMER_APP_PUBLIC_PATH } from "../../lib/customerApp";
import { trackNexoraMarketingEvent } from "../../lib/nexoraFunnelTracking";

export function NexoraVoiceBookingInfo() {
  useEffect(() => {
    trackNexoraMarketingEvent("voice_booking_page_view", { page_path: "/salon-os", placement: "ai_voice_booking_section" });
  }, []);

  return (
    <section id="ai-voice-booking" className="sl-section sl-section--soft" aria-labelledby="nexora-voice-title">
      <div className="sl-container">
        <div className="mx-auto max-w-3xl text-center">
          <p className="sl-eyebrow">AI VOICE BOOKING</p>
          <h2 id="nexora-voice-title" className="mt-2 text-3xl font-extrabold tracking-tight text-[#211b2b] sm:text-4xl">
            Book a salon appointment with your voice
          </h2>
          <p className="mt-4 text-base leading-7 text-[#685f70]">
            Customers can speak to the NEXORA AI Voice Assistant for help with appointment booking. It guides them through the details required by the connected booking workflow and checks available options where that workflow supports it.
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <article className="rounded-2xl border border-[#e8e0eb] bg-white p-6 shadow-sm">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f5f0f7] text-[#312347]"><Mic2 size={22} aria-hidden="true" /></span>
            <h3 className="mt-4 text-xl font-extrabold text-[#211b2b]">How voice booking works</h3>
            <ol className="mt-4 space-y-3 text-sm leading-6 text-[#685f70]">
              <li><strong className="text-[#312347]">1.</strong> Start a conversation with the AI Voice Assistant.</li>
              <li><strong className="text-[#312347]">2.</strong> Share the salon, service and appointment details requested by the workflow.</li>
              <li><strong className="text-[#312347]">3.</strong> Review the available options returned by the connected booking system, where supported.</li>
              <li><strong className="text-[#312347]">4.</strong> Complete any required customer verification.</li>
              <li><strong className="text-[#312347]">5.</strong> Check the actual booking result returned by the system.</li>
            </ol>
          </article>
          <article className="rounded-2xl border border-[#e8e0eb] bg-white p-6 shadow-sm">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f5f0f7] text-[#312347]"><ShieldCheck size={22} aria-hidden="true" /></span>
            <h3 className="mt-4 text-xl font-extrabold text-[#211b2b]">Keep your WhatsApp OTP private</h3>
            <p className="mt-3 text-sm leading-6 text-[#685f70]">
              When WhatsApp OTP verification is required and enabled, enter the code only in the official NEXORA verification interface. Never speak your OTP to the voice assistant, send it in chat or share it with another person.
            </p>
            <p className="mt-3 rounded-xl border border-[#f0d8a9] bg-[#fffaf0] p-3 text-sm font-semibold leading-6 text-[#6d4b18]">
              A conversation or submitted request is not a booking confirmation. The appointment is confirmed only after the connected booking system successfully creates it and returns the result.
            </p>
          </article>
        </div>

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a className="sl-btn sl-btn--primary" href={CUSTOMER_APP_PUBLIC_PATH} onClick={() => trackNexoraMarketingEvent("customer_app_open", { placement: "voice_booking_section" })}>
            Open Customer App <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className="sl-btn sl-btn--secondary" href="/faq">Read booking and OTP FAQs</a>
        </div>
        <p className="mt-4 text-center text-xs leading-5 text-[#766d7e]">
          Voice availability, appointment options and verification requirements depend on the connected workflow and its current configuration. Normal online booking remains available.
        </p>
      </div>
    </section>
  );
}
