export interface FloatingWhatsAppVisibility {
  live: boolean;
  href: string | null | undefined;
  intersectionObserverAvailable: boolean;
  visibleImportantActionCount: number;
}

/** Keep floating contact available only on a real live site and outside important-action overlap. */
export function canShowSalonWhatsAppFloatingButton(state: FloatingWhatsAppVisibility): boolean {
  return state.live === true &&
    typeof state.href === 'string' && state.href.trim().length > 0 &&
    state.intersectionObserverAvailable === true &&
    Number.isSafeInteger(state.visibleImportantActionCount) &&
    state.visibleImportantActionCount === 0;
}
