import React, { useEffect, useState } from 'react';
import { SALON_TEMPLATES, type SalonTemplate } from './data/templates';
import { LandingPage } from './components/LandingPage';
import { TemplatePreviewModal } from './components/TemplatePreviewModal';
import { OwnerWorkspace, type PublishedSitePayload } from './components/OwnerWorkspace';
import { CustomerPortal } from './components/CustomerPortal';
import { LoginView } from './components/LoginView';

type AppView = 'landing' | 'login' | 'signup' | 'workspace' | 'customer';

function resolveInitialRoute(): { view: AppView; templateId: string | null } {
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;

  if (params.get('app') === '1' || params.has('customer')) {
    return { view: 'customer', templateId: null };
  }
  if (path.startsWith('/login') || path.startsWith('/sign-in')) {
    return { view: 'login', templateId: null };
  }
  if (path.startsWith('/sign-up')) {
    return { view: 'signup', templateId: null };
  }
  if (params.get('template')) {
    return { view: 'landing', templateId: params.get('template') };
  }
  return { view: 'landing', templateId: null };
}

export function App() {
  const initial = resolveInitialRoute();
  const [view, setView] = useState<AppView>(initial.view);
  const [previewTemplate, setPreviewTemplate] = useState<SalonTemplate | null>(() => {
    if (!initial.templateId) return null;
    return (
      SALON_TEMPLATES.find(
        (t) => t.id === initial.templateId || t.slug === initial.templateId
      ) || null
    );
  });
  const [workspaceTemplate, setWorkspaceTemplate] = useState<SalonTemplate>(SALON_TEMPLATES[0]);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    try {
      localStorage.setItem('nexora-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }, [isDark]);

  const toggleTheme = () => setIsDark((prev) => !prev);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveInitialRoute();
      setView(resolved.view);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextView: AppView, urlPath: string) => {
    window.history.pushState({}, '', urlPath);
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleOpenPublished = (_slug: string, custom: PublishedSitePayload) => {
    const base =
      SALON_TEMPLATES.find((t) => t.id === custom.templateId) || SALON_TEMPLATES[0];
    setPreviewTemplate({
      ...base,
      demoBrand: custom.salonName,
      city: custom.city,
      heroSubtitle: custom.tagline,
      services: custom.services.length > 0 ? custom.services : base.services,
    });
  };

  return (
    <>
      {view === 'login' || view === 'signup' ? (
        <LoginView
          initialMode={view === 'signup' ? 'signup' : 'signin'}
          onOpenCustomerApp={() => navigate('customer', '/?app=1')}
          onAuthenticated={() => navigate('workspace', '/?workspace=1')}
          onBackHome={() => navigate('landing', '/')}
        />
      ) : view === 'workspace' ? (
        <OwnerWorkspace
          initialTemplate={workspaceTemplate}
          onExit={() => navigate('landing', '/')}
          onOpenPublished={handleOpenPublished}
        />
      ) : view === 'customer' ? (
        <CustomerPortal
          onBack={() => navigate('landing', '/')}
          onPreviewTemplate={(tpl) => setPreviewTemplate(tpl)}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <LandingPage
          onOpenPreview={(tpl) => setPreviewTemplate(tpl)}
          onCustomizeTemplate={(tpl) => {
            setWorkspaceTemplate(tpl);
            setPreviewTemplate(null);
            navigate('workspace', '/?workspace=1');
          }}
          onOpenLogin={() => navigate('login', '/login')}
          onOpenCustomerApp={() => navigate('customer', '/?app=1')}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
      )}

      {previewTemplate && (
        <TemplatePreviewModal
          template={previewTemplate}
          templates={SALON_TEMPLATES}
          onSelectTemplate={(tpl) => setPreviewTemplate(tpl)}
          onClose={() => setPreviewTemplate(null)}
          onCustomize={(tpl) => {
            setWorkspaceTemplate(tpl);
            setPreviewTemplate(null);
            navigate('workspace', '/?workspace=1');
          }}
        />
      )}
    </>
  );
}

export default App;
