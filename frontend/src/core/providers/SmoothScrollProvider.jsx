'use client';

import React, { useEffect, createContext, useContext, useState } from 'react';
import Lenis from 'lenis';

const LenisContext = createContext(null);

export function useLenis() {
  return useContext(LenisContext);
}

/**
 * SmoothScrollProvider integrates Lenis for 60fps hardware-accelerated,
 * inertial fluid scrolling across the entire application.
 */
export function SmoothScrollProvider({ children }) {
  const [lenis, setLenis] = useState(null);

  useEffect(() => {
    // Check if user prefers reduced motion
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const instance = new Lenis({
      duration: 1.1,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.2,
      // Let the wheel scroll inner scroll areas (sheets, lists, drawers) instead of the page behind them.
      allowNestedScroll: true,
      // The restaurant panel is a work tool: native scrolling everywhere, so lists, drawers and the
      // sidebar scroll exactly like the OS. PanelShell marks <html data-app="panel"> while it is open.
      prevent: () => document.documentElement.dataset.app === 'panel',
    });

    setLenis(instance);

    let rafId;
    function raf(time) {
      instance.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      instance.destroy();
    };
  }, []);

  return (
    <LenisContext.Provider value={lenis}>
      {children}
    </LenisContext.Provider>
  );
}

export default SmoothScrollProvider;

