import * as React from 'react';
import { useNavigate, useLocation, Link as RouterLink } from 'react-router-dom';

export function useRouter() {
  const navigate = useNavigate();
  return {
    push: (url: string) => navigate(url),
    replace: (url: string) => navigate(url, { replace: true }),
    back: () => navigate(-1),
    forward: () => navigate(1),
    refresh: () => window.location.reload(),
    prefetch: () => {},
  };
}

export function usePathname(): string {
  const location = useLocation();
  return location.pathname;
}

export function useSearchParams() {
  const location = useLocation();
  return React.useMemo(() => new URLSearchParams(location.search), [location.search]);
}

export function redirect(url: string) {
  if (typeof window !== 'undefined') {
    window.location.replace(url);
  }
}

export default function Link({ href, to, children, className, onClick, ...rest }: any) {
  const target = href || to || '#';
  return (
    <RouterLink to={target} className={className} onClick={onClick} {...rest}>
      {children}
    </RouterLink>
  );
}

export { Link };

export function Image({ src, alt, fill, className, priority, sizes, ...props }: any) {
  return (
    <img
      src={src}
      alt={alt || ''}
      className={`${fill ? 'absolute inset-0 w-full h-full object-cover' : ''} ${className || ''}`}
      loading={priority ? 'eager' : 'lazy'}
      {...props}
    />
  );
}
