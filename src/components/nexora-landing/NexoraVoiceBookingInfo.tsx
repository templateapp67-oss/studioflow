import { useEffect, useRef } from "react";
import { ArrowRight, ShieldCheck, Mic2 } from "lucide-react";
import { CUSTOMER_APP_PUBLIC_PATH } from "../../lib/customerApp";
import { trackNexoraMarketingEvent } from "../../lib/nexoraFunnelTracking";

export function NexoraVoiceBookingInfo() {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!section.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      trackNexoraMarketingEvent("voice_booking_page_view", { page_path: "/salon-os", placement: "ai_voice_booking_section" });
    });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={section} id="ai-voice-booking" className="sl-section sl-section--soft" aria-labelledby="nexora-voice-title">
      <div className="sl-container">
        <div className="mx-auto max-w-3xl text-center">
          <p className="sl-eyebrow">AI VOICE BOOKING</p>
          <h2 id="nexora-voice-title" className="mt-2 text-3xl font-extrabold tracking-tight text-[#211b2b] sm:text-4xl">
            AI Voice Booking: ask for help, then book online
          </h2>
          <p className="mt-4 text-base leading-7 text-[#685f70]">
            Customers can speak to the NEXORA AI Voice Assistant for booking guidance and follow the official booking link. The public voice assistant is informational; it cannot check live slots or create, reserve, cancel or reschedule appointments.
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <article className="rounded-2xl border border-[#e8e0eb] bg-white p-6 shadow-sm">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f5f0f7] text-[#312347]"><Mic2 size={22} aria-hidden="true" /></span>
            <h3 className="mt-4 text-xl font-extrabold text-[#211b2b]">How voice booking works</h3>
            <ol className="mt-4 space-y-3 text-sm leading-6 text-[#685f70]">
              <li><strong className="text-[#312347]">1.</strong> Start a conversation with the AI Voice Assistant.</li>
              <li><strong className="text-[#312347]">2.</strong> Ask for guidance on finding a salon or opening its booking page.</li>
              <li><strong className="text-[#312347]">3.</strong> Open the official booking screen and choose the salon, service and available appointment options.</li>
              <li><strong className="text-[#312347]">4.</strong> Complete any required customer verification on the official screen.</li>
              <li><strong className="text-[#312347]">5.</strong> Check the actual booking result returned by the system.</li>
            </ol>
          </article>
          <article className="rounded-2xl border border-[#e8e0eb] bg-white p-6 shadow-sm">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f5f0f7] text-[#312347]"><ShieldCheck size={22} aria-hidden="true" /></span>
            <h3 className="mt-4 text-xl font-extrabold text-[#211b2b]">Keep your WhatsApp OTP private</h3>
            <p className="mt-3 text-sm leading-6 text-[#685f70]">
              WhatsApp OTP verification is available for supported customer registration flows where enabled. Enter any required code only in the official NEXORA verification interface. The voice assistant must never ask for or accept your OTP. Never speak your OTP to the voice assistant, send it in chat or share it with salon staff or anyone else. If it does not arrive, <a className="font-bold underline" href="/faq#otp-not-received">check the resend and support options</a>.
            </p>
            <p className="mt-3 rounded-xl border border-[#f0d8a9] bg-[#fffaf0] p-3 text-sm font-semibold leading-6 text-[#6d4b18]">
              A conversation or submitted request is not a booking confirmation. The appointment is confirmed only after the connected booking system successfully creates it and returns the result.
            </p>
          </article>
        </div>

        <div className="mx-auto mt-6 max-w-3xl text-sm leading-6 text-[#514858]">
          <h3 className="text-lg font-bold text-[#211b2b]">If you cannot finish booking</h3>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>If your time is unavailable, choose another slot shown on the booking page. Check prices and opening hours with the salon if they are unclear.</li>
            <li>If verification is incomplete, the request fails or the booking page is unavailable, do not assume you have an appointment. Check your booking status or contact the salon before trying again.</li>
            <li>A pending payment does not mean you have paid. Check the payment result separately from your appointment confirmation.</li>
          </ul>
        </div>

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a className="sl-btn sl-btn--primary" href={CUSTOMER_APP_PUBLIC_PATH} onClick={() => trackNexoraMarketingEvent("customer_app_open", { placement: "voice_booking_section" })}>
            Open Customer App <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className="sl-btn sl-btn--secondary" href="/faq#ai-voice-booking">Read booking and OTP FAQs</a>
        </div>
        <p className="mt-4 text-center text-xs leading-5 text-[#766d7e]">
          Voice assistance availability depends on configuration. Live appointment options and confirmation belong to the online booking flow; customers can use it directly without voice.
        </p>
      </div>
    </section>
  );
}
