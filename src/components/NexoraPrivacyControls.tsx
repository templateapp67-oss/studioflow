import { useEffect, useState } from 'react';
import {
  applyNexoraAnalyticsConsent,
  NEXORA_PRIVACY_SETTINGS_EVENT,
  NEXORA_ANALYTICS_CONSENT_STORAGE_KEY,
  readNexoraAnalyticsConsent,
  saveNexoraAnalyticsConsent,
  type NexoraAnalyticsConsent,
} from '../lib/nexoraPrivacyConsent';
import './nexoraPrivacyControls.css';

/** Browser-local, non-blocking choice for optional public-site analytics. */
export function NexoraPrivacyControls() {
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<NexoraAnalyticsConsent>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const savedChoice = readNexoraAnalyticsConsent();
    setChoice(savedChoice);
    if (savedChoice) {
      applyNexoraAnalyticsConsent(savedChoice);
    } else {
      setOpen(true);
    }
    setReady(true);

    const showSettings = () => setOpen(true);
    window.addEventListener(NEXORA_PRIVACY_SETTINGS_EVENT, showSettings);
    // A withdrawal or cleared preference in another tab must also revoke
    // this tab's optional measurement, not just update its next event check.
    const syncSettings = (event: StorageEvent) => {
      if (event.key !== null && event.key !== NEXORA_ANALYTICS_CONSENT_STORAGE_KEY) return;
      const nextChoice = readNexoraAnalyticsConsent();
      setChoice(nextChoice);
      applyNexoraAnalyticsConsent(nextChoice ?? 'rejected');
      if (nextChoice === null) setOpen(true);
    };
    window.addEventListener('storage', syncSettings);
    return () => {
      window.removeEventListener(NEXORA_PRIVACY_SETTINGS_EVENT, showSettings);
      window.removeEventListener('storage', syncSettings);
    };
  }, []);

  const choose = (nextChoice: Exclude<NexoraAnalyticsConsent, null>) => {
    saveNexoraAnalyticsConsent(nextChoice);
    setChoice(nextChoice);
    setOpen(false);
  };

  if (!ready) return null;

  return (
    <>
      {open ? (
        <aside className="nexora-privacy-controls" aria-labelledby="nexora-privacy-controls-title">
          <div className="nexora-privacy-controls__copy">
            <p className="nexora-privacy-controls__eyebrow">YOUR PRIVACY</p>
            <h2 id="nexora-privacy-controls-title">Choose your analytics setting</h2>
            <p>
              Necessary site functions continue to work. Clarity is not loaded before you accept. If you withdraw
              after Clarity has loaded, its Consent V2 denied mode may still use limited cookieless measurement,
              without persistent Clarity cookies. Your choice is saved in this browser.
            </p>
            <a href="/privacy">Read the Privacy Notice</a>
            {choice && (
              <p className="nexora-privacy-controls__current" role="status">
                Current setting: optional analytics {choice === 'accepted' ? 'enabled' : 'rejected'}.
              </p>
            )}
          </div>
          <div className="nexora-privacy-controls__actions">
            <button type="button" className="nexora-privacy-controls__accept" onClick={() => choose('accepted')}>
              Accept optional analytics
            </button>
            <button type="button" className="nexora-privacy-controls__reject" onClick={() => choose('rejected')}>
              Reject analytics cookies
            </button>
            {choice && (
              <button type="button" className="nexora-privacy-controls__close" onClick={() => setOpen(false)}>
                Close
              </button>
            )}
          </div>
        </aside>
      ) : (
        <button
          type="button"
          className="nexora-privacy-controls__settings"
          aria-label="Open cookie and analytics settings"
          onClick={() => setOpen(true)}
        >
          Cookie settings
        </button>
      )}
    </>
  );
}
