import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const file = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const documentFor = (name: string) => new DOMParser().parseFromString(file(name), 'text/html');

const pages = [
  { path: 'privacy', title: 'Chính sách quyền riêng tư', other: 'terms' },
  { path: 'terms', title: 'Điều khoản sử dụng', other: 'privacy' },
];

describe('public legal pages', () => {
  for (const page of pages) {
    it(`serves ${page.path} as standalone Vietnamese HTML with working navigation`, () => {
      const document = documentFor(`../public/${page.path}/index.html`);
      expect(document.documentElement.lang).toBe('vi');
      expect(document.title).toContain(page.title);
      expect(document.querySelector('h1')?.textContent).toBe(page.title);
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBeTruthy();
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://lifeos-plum.vercel.app/${page.path}`);
      expect(document.querySelector('link[rel="stylesheet"]')?.getAttribute('href')).toBe('/legal.css');
      expect(document.querySelector('main article')?.textContent).toContain('Life OS');
      expect(document.querySelector('main article')?.querySelectorAll('section').length).toBeGreaterThanOrEqual(6);
      expect(document.querySelector(`main a[href="/${page.other}"]`)).toBeTruthy();
      expect(document.querySelector('header a[href="/"]')).toBeTruthy();
      expect(document.querySelector('a[href="mailto:tranvancong9988@gmail.com"]')).toBeTruthy();
      expect(document.querySelector('script')).toBeNull();
      expect(document.querySelector('iframe')).toBeNull();
    });
  }

  it('discloses Google Calendar data, storage, optional AI sharing and revocation', () => {
    const document = documentFor('../public/privacy/index.html');
    const text = document.querySelector('main')?.textContent || '';
    for (const value of ['Google Calendar', 'calendar.readonly', 'calendar.events', 'calendar', 'AES-256-GCM', 'Supabase', 'Vercel', 'Google Gemini', 'ngắt', 'xóa', 'khách mời']) expect(text).toContain(value);
    expect(document.querySelector('a[href="https://myaccount.google.com/connections"]')).toBeTruthy();
  });

  it('links both legal pages from the public homepage HTML without requiring JavaScript', () => {
    const document = documentFor('../index.html');
    const publicContent = document.querySelector('#root');
    expect(publicContent?.querySelector('h1')?.textContent).toBe('Life OS');
    expect(publicContent?.querySelector('section[aria-labelledby="lifeos-public-info"] h2')?.textContent).toBe('Về Life OS');
    expect(publicContent?.textContent).toContain('Google Calendar');
    expect(publicContent?.querySelector('section p a[href="/privacy"]')).toBeTruthy();
    expect(publicContent?.querySelector('section p a[href="/terms"]')).toBeTruthy();
  });

  it('maps both Vercel URLs to real static HTML before the SPA fallback', () => {
    const config = JSON.parse(file('../vercel.json')) as { rewrites: { source: string; destination: string }[] };
    for (const page of pages) {
      const rewrite = config.rewrites.find(item => item.source === `/${page.path}`);
      expect(rewrite?.destination).toBe(`/${page.path}/index.html`);
      expect(config.rewrites.findIndex(item => item === rewrite)).toBeLessThan(config.rewrites.findIndex(item => item.destination === '/index.html'));
      expect(file(`../public${rewrite?.destination}`)).toContain(page.title);
    }
    expect(config.rewrites.some(item => item.source === '/((?!api/).*)' && item.destination === '/index.html')).toBe(true);
  });
});
