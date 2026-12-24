import type { ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { googleMapsUrl } from '../utils/calendar';

interface Props { location?: string | null; children?: ReactNode; className?: string; iconClassName?: string; label?: string }

export function EventLocationLink({ location, children, className = '', iconClassName = 'h-3.5 w-3.5', label }: Props) {
  const url = googleMapsUrl(location);
  if (!url) return null;
  const description = `Mở Google Maps: ${location?.trim()}`;
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label || description} title={description} onClick={event => event.stopPropagation()} className={`inline-flex min-w-0 items-center gap-1 ${className}`}><MapPin aria-hidden="true" className={`shrink-0 ${iconClassName}`} />{children && <span className="min-w-0 truncate">{children}</span>}</a>;
}
