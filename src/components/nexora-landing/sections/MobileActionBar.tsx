import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useLandingModel } from '../LandingContentProvider';
import { trackNexoraFunnel } from '../../../lib/nexoraFunnelTracking';
import { StarBorderWrap } from '../../StarBorderWrap';

/**
 * A single mobile conversion action. It hides when the final CTA/footer is
 * visible and whenever a software keyboard is likely open, avoiding form
 * obstruction on 360–390px viewports.
 */
export function MobileActionBar() {
  const { cta } = useLandingModel();
  const [visible, setVisible] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const targets = [document.getElementById('get-started'), document.querySelector('.sl-footer')]
      .filter((node): node is HTMLElement => Boolean(node));
    const intersecting = new Map(targets.map(target => [target, false]));
    const observer = targets.length && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) intersecting.set(entry.target as HTMLElement, entry.isIntersecting);
          setVisible(targets.every(target => !intersecting.get(target)));
        }, { threshold: 0.12 })
      : null;
    targets.forEach((target) => observer?.observe(target));

    const updateKeyboardState = () => {
      const viewport = window.visualViewport;
      const active = document.activeElement;
      const editing = active instanceof HTMLElement
        && active.matches('input, textarea, select, [contenteditable="true"]');
      const heightDelta = window.innerHeight - (viewport?.height ?? window.innerHeight);
      setKeyboardOpen(Boolean(editing && heightDelta > 100));
    };
    updateKeyboardState();
    window.addEventListener('resize', updateKeyboardState);
    window.visualViewport?.addEventListener('resize', updateKeyboardState);
    document.addEventListener('focusin', updateKeyboardState);
    document.addEventListener('focusout', updateKeyboardState);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateKeyboardState);
      window.visualViewport?.removeEventListener('resize', updateKeyboardState);
      document.removeEventListener('focusin', updateKeyboardState);
      document.removeEventListener('focusout', updateKeyboardState);
    };
  }, []);

  return (
    <nav className="sl-mobile-bar" aria-label="Quick actions" hidden={!visible || keyboardOpen}>
      <StarBorderWrap radius={14} className="nx-star-border-wrap--block">
        <a className="sl-btn sl-btn--primary" href={cta.signup}
          onClick={() => trackNexoraFunnel('cta_click', {
            cta_id: 'create_salon_website',
            placement: 'mobile_sticky_bar',
            destination: cta.signup,
          })}>
          Create My Salon Website <ArrowRight size={15} aria-hidden="true" />
        </a>
      </StarBorderWrap>
      <p className="sl-mobile-bar__note">Preview before signup · No subscription payment at this step</p>
    </nav>
  );
}
