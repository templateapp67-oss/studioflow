import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useLandingModel } from '../LandingContentProvider';
import { trackNexoraFunnel } from '../../../lib/nexoraFunnelTracking';

/**
 * A single mobile conversion action. It hides when the final CTA/footer is
 * visible and whenever a software keyboard is likely open, avoiding form
 * obstruction on 360–390px viewports.
 */
export function MobileActionBar() {
  const { cta } = useLandingModel();
  const [visible, setVisible] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const baselineHeightRef = useRef(0);

  useEffect(() => {
    const targets = [document.getElementById('get-started'), document.querySelector('.sl-footer')]
      .filter((node): node is HTMLElement => Boolean(node));
    const observer = targets.length && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          setVisible(entries.length > 0 && entries.every((entry) => !entry.isIntersecting));
        }, { threshold: 0.12 })
      : null;
    targets.forEach((target) => observer?.observe(target));

    const viewport = window.visualViewport;
    baselineHeightRef.current = Math.max(
      window.innerHeight,
      document.documentElement.clientHeight,
      viewport?.height ?? 0,
    );
    const updateKeyboardState = () => {
      const visualHeight = viewport?.height ?? window.innerHeight;
      const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      const active = document.activeElement;
      const editing = active instanceof HTMLElement
        && active.matches('input, textarea, select, [contenteditable="true"]');
      const modalOpen = Boolean(document.querySelector('[aria-modal="true"]'));
      if (!editing && !modalOpen) {
        // Refresh after blur/close so a rotated or resized device does not keep
        // an obsolete baseline and falsely hide the action bar.
        baselineHeightRef.current = Math.max(layoutHeight, visualHeight);
      }
      const keyboardOcclusion = Math.max(0, baselineHeightRef.current - visualHeight);
      setKeyboardOpen(modalOpen || Boolean(editing && keyboardOcclusion > 120));
    };
    const onOrientationChange = () => {
      baselineHeightRef.current = Math.max(window.innerHeight, document.documentElement.clientHeight);
      updateKeyboardState();
    };
    const modalObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(updateKeyboardState)
      : null;
    modalObserver?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal', 'hidden', 'open'] });
    updateKeyboardState();
    window.addEventListener('resize', updateKeyboardState);
    window.addEventListener('orientationchange', onOrientationChange);
    viewport?.addEventListener('resize', updateKeyboardState);
    viewport?.addEventListener('scroll', updateKeyboardState);
    document.addEventListener('focusin', updateKeyboardState);
    document.addEventListener('focusout', updateKeyboardState);

    return () => {
      observer?.disconnect();
      modalObserver?.disconnect();
      window.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('orientationchange', onOrientationChange);
      viewport?.removeEventListener('resize', updateKeyboardState);
      viewport?.removeEventListener('scroll', updateKeyboardState);
      document.removeEventListener('focusin', updateKeyboardState);
      document.removeEventListener('focusout', updateKeyboardState);
    };
  }, []);

  return (
    <nav className="sl-mobile-bar" aria-label="Quick actions" hidden={!visible || keyboardOpen}>
      <a className="sl-btn sl-btn--primary" href={cta.signup}
        onClick={() => trackNexoraFunnel('cta_click', {
          cta_id: 'create_salon_website',
          placement: 'mobile_sticky_bar',
          destination: cta.signup,
        })}>
        Create My Salon Website <ArrowRight size={15} aria-hidden="true" />
      </a>
      <p className="sl-mobile-bar__note">Preview before signup · No subscription payment at this step</p>
    </nav>
  );
}
