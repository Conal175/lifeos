import { useEffect, useState } from 'react';

const query = '(max-width: 767px)';
const matches = () => typeof window !== 'undefined' && (window.matchMedia ? window.matchMedia(query).matches : window.innerWidth < 768);

export function useIsMobile() {
  const [mobile, setMobile] = useState(matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia(query);
    const change = () => setMobile(media.matches);
    change();
    if (media.addEventListener) media.addEventListener('change', change);
    else media.addListener?.(change);
    return () => { if (media.removeEventListener) media.removeEventListener('change', change); else media.removeListener?.(change); };
  }, []);
  return mobile;
}
