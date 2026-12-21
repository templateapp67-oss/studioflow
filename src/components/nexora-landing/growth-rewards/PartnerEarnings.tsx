import { GROWTH_PARTNER_FAQS, GROWTH_PARTNER_SHARE_RATES } from '../../../lib/nexoraGrowthPartnerFaqs';

export function PartnerEarnings() {
  const [eligibility, activation] = GROWTH_PARTNER_FAQS;

  return (
    <section className="ngr-section ngr-earnings" id="partner-earnings" aria-labelledby="ngr-earnings-title">
      <div className="ngr-container">
        <h2 id="ngr-earnings-title">How Nexora Growth Partners earn</h2>
        <p>{eligibility.answer}</p>
        <p lang="hi">सिर्फ़ salon register कराने से commission नहीं मिलता। Booking पूरी हो जाए, फिर भी ग्राहक का भुगतान verify और settle होना ज़रूरी है। Partner का हिस्सा Nexora की eligible commission से गिना जाता है।</p>

        <div className="ngr-earnings__models">
          <article>
            <h3>One-time 15-day activation bonus</h3>
            <p>{activation.answer}</p>
            <p><strong>Illustrative calculation</strong> · ₹15,000 eligible collections → ₹1,500 Nexora commission → ₹150 Growth Partner bonus.</p>
          </article>
          <article>
            <h3>Recurring Growth Share shown in the programme material</h3>
            <table>
              <caption>Advertised share of eligible Nexora commission</caption>
              <thead><tr><th scope="col">Period</th><th scope="col">Partner share</th></tr></thead>
              <tbody>
                {GROWTH_PARTNER_SHARE_RATES.map(([period, rate]) => <tr key={period}><th scope="row">{period}</th><td>{rate}</td></tr>)}
              </tbody>
            </table>
            <p>The material describes a 7-day payout cycle. Cash payout availability and timing depend on the approved written offer.</p>
          </article>
        </div>

        <div className="ngr-earnings__faq" id="faq">
          <h3>Growth Partner FAQs</h3>
          {GROWTH_PARTNER_FAQS.map(({ question, answer }) => (
            <details key={question} open={question === eligibility.question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
