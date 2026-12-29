import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export function ScrollToTop() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previousPath = useRef(location.pathname);

  useEffect(() => {
    const pathChanged = previousPath.current !== location.pathname;
    previousPath.current = location.pathname;
    if (!pathChanged) return;
    if (location.state && (location.state as { backgroundLocation?: unknown }).backgroundLocation) return;
    if (location.hash) return;
    if (navigationType === 'POP') return;
    window.scrollTo(0, 0);
  }, [location, navigationType]);

  return null;
}
