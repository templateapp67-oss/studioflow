import { createContext, useContext } from 'react';

/**
 * The demo-dialog context lives on its own so the shared marketing header can
 * read it without importing `DemoProvider`.
 *
 * `DemoProvider` pulls the Supabase-backed lead submission helper, so importing
 * it from `SiteHeader` — which every public page renders — dragged the whole
 * auth/database client into the entry chunk. Keeping the context here means the
 * header costs one small module and the provider stays in its route chunk.
 */
export type DemoDialogValue = { openDemo: () => void };

export const DemoDialogContext = createContext<DemoDialogValue | null>(null);

export function useDemoDialog() {
  const context = useContext(DemoDialogContext);
  if (!context) throw new Error('useDemoDialog must be used inside DemoProvider');
  return context;
}

/** Optional accessor for shared marketing UI that is also used without a demo provider. */
export function useOptionalDemoDialog(): (() => void) | null {
  return useContext(DemoDialogContext)?.openDemo ?? null;
}
