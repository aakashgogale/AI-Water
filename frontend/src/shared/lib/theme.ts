export type Theme = 'light' | 'dark';

/** Each area remembers its own choice: the admin's dark panel shouldn't force dark on a customer's phone. */
export type ThemeScope = 'admin' | 'restaurant' | 'customer';

export const THEME_COLORS: Record<Theme, string> = { light: '#FFFFFF', dark: '#000000' };

export function themeScopeFor(pathname?: string | null): ThemeScope {
  if (pathname?.startsWith('/admin')) return 'admin';
  if (pathname?.startsWith('/restaurant')) return 'restaurant';
  return 'customer';
}

export const themeStorageKey = (scope: ThemeScope) => `theme:${scope}`;

/** Stored choice for the scope, else the OS preference. The diner app has a light-only design, so it is
 * always light: following a dark-mode phone would only turn native controls (radios, checkboxes) dark. */
export function resolveTheme(scope: ThemeScope): Theme {
  if (scope === 'customer') return 'light';
  try {
    const stored = localStorage.getItem(themeStorageKey(scope));
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // storage blocked: fall through to the OS preference
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
}

/**
 * Inlined in <head> so the right theme is on <html> before first paint (no light flash in dark mode).
 * Mirrors themeScopeFor/resolveTheme/applyTheme; keep them in sync.
 */
export const themeInitScript = `(function(){try{
var p=location.pathname,s=p.indexOf('/admin')===0?'admin':p.indexOf('/restaurant')===0?'restaurant':'customer';
var t=null;try{t=localStorage.getItem('theme:'+s)}catch(e){}
if(t!=='light'&&t!=='dark')t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
if(s==='customer')t='light';
var r=document.documentElement;if(t==='dark')r.classList.add('dark');r.style.colorScheme=t;
}catch(e){}})();`;
