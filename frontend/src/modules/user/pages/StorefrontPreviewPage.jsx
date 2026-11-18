import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { storefrontThemeStyle } from '@/shared/constants/storefrontThemes';
import { PreviewUserSessionProvider } from '../context/UserSessionContext';
import { PreviewUserCartProvider } from '../context/UserCartContext';
import { PreviewGroupOrderProvider } from '../context/GroupOrderContext';
import { mapStorefront } from '../services/userApiService';
import { MenuHomePage } from './MenuHomePage';
import { WelcomeTablePage } from './WelcomeTablePage';

export const PREVIEW_DRAFT_MESSAGE = 'hellotable:storefront-draft';
export const PREVIEW_READY_MESSAGE = 'hellotable:storefront-preview-ready';

/**
 * The real diner screens, rendered for the restaurant panel's Storefront preview (loaded in a phone-sized
 * iframe, so phone breakpoints apply). The restaurant's live menu comes from the server; its look comes from
 * the panel's unsaved draft via postMessage. Session and cart are in-memory, so previewing never touches a
 * diner's stored session or cart, and the screen is not interactive.
 */
export function StorefrontPreviewPage() {
  const [params] = useSearchParams();
  const slug = params.get('cafe') || '';
  const table = params.get('table') || '1';
  const screen = params.get('screen') === 'welcome' ? 'welcome' : 'menu';
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.data?.type !== PREVIEW_DRAFT_MESSAGE) return;
      setDraft(e.data.payload);
    };
    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: PREVIEW_READY_MESSAGE }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const storefront = useMemo(() => mapStorefront(draft?.storefront), [draft]);

  if (!slug || !draft) return <div className="min-h-dvh bg-white" />;

  const session = {
    cafeId: slug,
    cafeName: draft.cafeName || '',
    cafeTagline: draft.tagline || '',
    tableNumber: table,
    isTableVerified: true,
    storefront,
  };

  return (
    <PreviewUserSessionProvider session={session}>
      <PreviewUserCartProvider>
        <PreviewGroupOrderProvider>
          {/* Theme variables on the wrapper win over any theme the diner app set on <html>. */}
          <div style={storefrontThemeStyle(storefront?.theme_color)} className="pointer-events-none select-none" aria-hidden="true">
            {screen === 'welcome' ? <WelcomeTablePage /> : <MenuHomePage />}
          </div>
        </PreviewGroupOrderProvider>
      </PreviewUserCartProvider>
    </PreviewUserSessionProvider>
  );
}

export default StorefrontPreviewPage;
