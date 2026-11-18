import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, UtensilsCrossed, Receipt, User, Sparkles } from 'lucide-react';
import { cn } from '@/shared/utils/helpers';
import { userApiService } from '../services/userApiService';

/* ── SVG curve constants ── */
const NAV_HEIGHT = 68;      // visible nav height (px)
const CURVE_DEPTH = 28;     // how far the bump rises above the bar
const CURVE_WIDTH = 76;     // total width of the notch opening
const HALF = CURVE_WIDTH / 2;

/**
 * Build an SVG path for the top edge of the bar.
 * A smooth concave notch is carved out above the active tab centre.
 *
 *   ┌──────────╲    ╱──────────┐
 *   │            ╲╱            │   ← curve cut-out
 *   │                          │
 *   └──────────────────────────┘
 *
 * @param {number} barWidth   – total width of the navbar
 * @param {number} centreX    – horizontal centre of the active tab
 */
function buildCurvePath(barWidth, centreX) {
  const left  = centreX - HALF;
  const right = centreX + HALF;
  // Clamp so the notch never overflows
  const cl = Math.max(0, left);
  const cr = Math.min(barWidth, right);

  return [
    `M 0,${CURVE_DEPTH}`,                        // start top-left (shifted down by CURVE_DEPTH)
    `H ${cl}`,                                    // flat top to left of notch
    `C ${cl + 14},${CURVE_DEPTH}  ${centreX - 18},0  ${centreX},0`, // left curve into dip
    `C ${centreX + 18},0  ${cr - 14},${CURVE_DEPTH}  ${cr},${CURVE_DEPTH}`, // right curve out of dip
    `H ${barWidth}`,                              // flat top to right edge
    `V ${NAV_HEIGHT + CURVE_DEPTH}`,              // down to bottom-right
    `H 0`,                                        // bottom edge
    `Z`,                                          // close
  ].join(' ');
}

export function BottomNav() {
  const [aiEnabled, setAiEnabled] = useState(true);
  const navRef = useRef(null);
  const tabRefs = useRef({});
  const [curveX, setCurveX] = useState(null);
  const [barWidth, setBarWidth] = useState(0);
  const location = useLocation();

  useEffect(() => {
    let active = true;
    userApiService.getPlatformStatus().then((s) => active && setAiEnabled(s.ai_waiter_enabled !== false));
    return () => { active = false; };
  }, []);

  const tabs = useMemo(() => [
    { label: 'Home', path: '/user/home', icon: Home },
    { label: 'Menu', path: '/user/menu', icon: UtensilsCrossed },
    ...(aiEnabled ? [{ label: 'AI Waiter', path: '/user/ai-waiter', icon: Sparkles }] : []),
    { label: 'Orders', path: '/user/orders', icon: Receipt },
    { label: 'Profile', path: '/user/profile', icon: User },
  ], [aiEnabled]);

  /* Measure active tab position whenever route or layout changes */
  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const navRect = nav.getBoundingClientRect();
    setBarWidth(navRect.width);

    // Find active tab
    const activePath = tabs.find((t) => location.pathname.startsWith(t.path))?.path;
    const activeEl = activePath ? tabRefs.current[activePath] : null;
    if (activeEl) {
      const tabRect = activeEl.getBoundingClientRect();
      setCurveX(tabRect.left - navRect.left + tabRect.width / 2);
    }
  }, [tabs, location.pathname]);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const svgHeight = NAV_HEIGHT + CURVE_DEPTH;

  return (
    <nav
      ref={navRef}
      className="fixed bottom-0 left-0 right-0 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md w-full z-50"
      style={{ height: NAV_HEIGHT }}
    >
      {/* ── SVG background with curved top ── */}
      <svg
        className="absolute left-0 w-full pointer-events-none"
        style={{ bottom: 0, height: svgHeight }}
        viewBox={`0 0 ${barWidth || 400} ${svgHeight}`}
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter id="nav-shadow" x="-10%" y="-40%" width="120%" height="180%">
            <feDropShadow dx="0" dy="-4" stdDeviation="8" floodColor="rgba(0,0,0,0.08)" />
          </filter>
        </defs>
        {barWidth > 0 && curveX != null && (
          <path
            d={buildCurvePath(barWidth, curveX)}
            fill="rgba(255,255,255,0.97)"
            filter="url(#nav-shadow)"
            style={{
              transition: 'd 0.35s cubic-bezier(0.4,0,0.2,1)',
            }}
          />
        )}
      </svg>

      {/* ── Active-tab floating indicator dot ── */}
      {curveX != null && (
        <div
          className="absolute z-10 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)]"
          style={{
            left: curveX,
            top: -CURVE_DEPTH + 4,
            transform: 'translateX(-50%)',
          }}
        >
          <span className="w-[6px] h-[6px] rounded-full bg-zinc-900" />
        </div>
      )}

      {/* ── Tab items ── */}
      <div
        className={cn(
          'relative z-20 grid h-full max-w-md mx-auto px-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]',
          tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
        )}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = location.pathname.startsWith(tab.path);
          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              ref={(el) => { tabRefs.current[tab.path] = el; }}
              className={cn(
                'flex flex-col items-center justify-center py-1 gap-1 transition-all duration-200 select-none',
                isActive
                  ? 'text-zinc-950 font-bold'
                  : 'text-zinc-400 font-medium hover:text-zinc-600'
              )}
            >
              <span
                className={cn(
                  'transition-transform duration-300 ease-[cubic-bezier(0.4,0,0.2,1)]',
                  isActive ? '-translate-y-[14px]' : 'translate-y-0'
                )}
              >
                <Icon
                  className={cn(
                    'w-5 h-5 transition-transform duration-150',
                    isActive ? 'stroke-[2.5] scale-110' : 'stroke-[1.8]'
                  )}
                />
              </span>
              <span
                className={cn(
                  'text-[10px] tracking-tight transition-all duration-300',
                  isActive ? '-translate-y-[12px] font-semibold' : 'translate-y-0'
                )}
              >
                {tab.label}
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

export default BottomNav;
