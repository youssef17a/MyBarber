export interface ClientSeoMeta {
  title: string;
  description: string;
  path: string;
  ogType?: 'website' | 'profile' | 'article';
  image?: string | null;
  noindex?: boolean;
  jsonLd?: Record<string, unknown>;
}

function setMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(url: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function applyClientSeo(meta: ClientSeoMeta) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const origin = window.location.origin;
  const normalizedPath = meta.path.startsWith('/') ? meta.path : `/${meta.path}`;
  const canonicalUrl = `${origin}${normalizedPath}`;
  const resolvedImage =
    meta.image && (meta.image.startsWith('https://') || meta.image.startsWith('http://'))
      ? meta.image
      : meta.image && meta.image.startsWith('/uploads/')
      ? `${origin}${meta.image}`
      : `${origin}/og-mybarber.jpg`;

  document.title = meta.title;
  setMetaTag('name', 'description', meta.description);
  setMetaTag(
    'name',
    'robots',
    meta.noindex
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  setMetaTag('property', 'og:type', meta.ogType || 'website');
  setMetaTag('property', 'og:title', meta.title);
  setMetaTag('property', 'og:description', meta.description);
  setMetaTag('property', 'og:url', canonicalUrl);
  setMetaTag('property', 'og:image', resolvedImage);
  setMetaTag('name', 'twitter:title', meta.title);
  setMetaTag('name', 'twitter:description', meta.description);
  setMetaTag('name', 'twitter:image', resolvedImage);
  setCanonicalLink(canonicalUrl);

  if (meta.jsonLd) {
    let script = document.getElementById('mybarber-ld-json') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'mybarber-ld-json';
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(meta.jsonLd);
  }
}
