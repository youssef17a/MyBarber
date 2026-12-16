import type { Request } from 'express';
import { db } from './db.ts';
import { PUBLIC_BASE_URL, PUBLIC_HTTPS_PORT, SERVER_DOMAIN } from './config.ts';

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonLd(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function getSeoOrigin(req?: Request): string {
  const row = db.prepare(`SELECT value FROM platform_settings WHERE key = 'app_url'`).get() as { value: string } | undefined;
  const configured = row?.value?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    if (host && /^[a-zA-Z0-9.:-]+$/.test(host) && !host.startsWith('127.0.0.1') && !host.startsWith('localhost')) {
      return `${proto}://${host}`.replace(/\/+$/, '');
    }
  }
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  return PUBLIC_HTTPS_PORT !== 443 ? `https://${SERVER_DOMAIN}:${PUBLIC_HTTPS_PORT}` : `https://${SERVER_DOMAIN}`;
}

function resolveAbsoluteImageUrl(origin: string, imagePath?: string | null): string {
  const fallback = `${origin}/og-mybarber.jpg`;
  if (!imagePath || !imagePath.trim()) return fallback;
  const clean = imagePath.trim();
  if (clean.startsWith('https://') || clean.startsWith('http://')) return clean;
  if (clean.startsWith('/uploads/')) return `${origin}${clean}`;
  return fallback;
}

function getGoogleVerificationToken(): string {
  const row = db
    .prepare(`SELECT value FROM platform_settings WHERE key = 'google_site_verification'`)
    .get() as { value: string } | undefined;
  return (row?.value || '').trim().replace(/[^a-zA-Z0-9._-]/g, '');
}

interface ResolvedSeoMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'profile' | 'article';
  ogImage: string;
  robots: string;
  jsonLd: Record<string, unknown>;
}

function resolveRouteSeo(reqPath: string, origin: string): ResolvedSeoMeta {
  const cleanPath = (reqPath.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  const defaultTitle = 'MYBARBER – Reserva tu Barbería y Barbero a Domicilio';
  const defaultDesc =
    'Encuentra barberías verificadas y barberos a domicilio cerca de ti en España. Compara trabajos reales, consulta disponibilidad y reserva online en mybarber.es.';

  const shopMatch = cleanPath.match(/^\/barberia\/([a-zA-Z0-9-]+)$/);
  if (shopMatch) {
    const slug = shopMatch[1];
    const shop = db
      .prepare(
        `SELECT b.id, b.slug, b.name, b.description, b.cover_url, b.phone, b.rating_avg, b.rating_count,
                br.city, br.address_line, br.postal_code, br.latitude, br.longitude
         FROM barbershops b
         LEFT JOIN branches br ON br.barbershop_id = b.id AND br.is_primary = 1
         WHERE b.slug = ? AND b.status = 'active' AND COALESCE(b.approval_status, 'approved') = 'approved'`
      )
      .get(slug) as
      | {
          id: string;
          slug: string;
          name: string;
          description: string;
          cover_url: string | null;
          phone: string | null;
          rating_avg: number;
          rating_count: number;
          city: string | null;
          address_line: string | null;
          postal_code: string | null;
          latitude: number | null;
          longitude: number | null;
        }
      | undefined;

    if (shop) {
      const services = db
        .prepare(`SELECT name, price_cents FROM services WHERE barbershop_id = ? AND is_active = 1 LIMIT 8`)
        .all(shop.id) as Array<{ name: string; price_cents: number }>;
      const city = shop.city || 'España';
      const title = `${shop.name} – Barbería en ${city} | MYBARBER`;
      const desc = `${(shop.description || '').slice(0, 125).trim()} Reserva cita online en ${shop.name} (${city}) con MYBARBER.`;
      const canonicalUrl = `${origin}/barberia/${encodeURIComponent(shop.slug)}`;
      const ogImage = resolveAbsoluteImageUrl(origin, shop.cover_url);
      const schema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'BarberShop',
        name: shop.name,
        description: shop.description,
        url: canonicalUrl,
        image: ogImage,
        telephone: shop.phone || undefined,
        priceRange: '€€',
        address: {
          '@type': 'PostalAddress',
          streetAddress: shop.address_line || '',
          addressLocality: city,
          postalCode: shop.postal_code || '',
          addressCountry: 'ES',
        },
      };
      if (shop.latitude && shop.longitude) {
        schema.geo = {
          '@type': 'GeoCoordinates',
          latitude: shop.latitude,
          longitude: shop.longitude,
        };
      }
      if (shop.rating_count > 0) {
        schema.aggregateRating = {
          '@type': 'AggregateRating',
          ratingValue: Number(shop.rating_avg.toFixed(2)),
          reviewCount: shop.rating_count,
          bestRating: 5,
          worstRating: 1,
        };
      }
      if (services.length > 0) {
        schema.hasOfferCatalog = {
          '@type': 'OfferCatalog',
          name: `Servicios de ${shop.name}`,
          itemListElement: services.map((s) => ({
            '@type': 'Offer',
            itemOffered: { '@type': 'Service', name: s.name },
            price: (s.price_cents / 100).toFixed(2),
            priceCurrency: 'EUR',
          })),
        };
      }
      return {
        title: title.slice(0, 65),
        description: desc.slice(0, 160),
        canonicalUrl,
        ogType: 'website',
        ogImage,
        robots: 'index, follow, max-image-preview:large',
        jsonLd: schema,
      };
    }
  }

  const proMatch = cleanPath.match(/^\/profesional\/([a-zA-Z0-9-]+)$/);
  if (proMatch) {
    const slug = proMatch[1];
    const pro = db
      .prepare(
        `SELECT p.id, p.slug, p.display_name, p.bio, p.avatar_url, p.home_base_city, p.rating_avg, p.rating_count, p.specialties_json
         FROM professionals p
         JOIN users u ON u.id = p.user_id
         WHERE p.slug = ? AND u.is_active = 1 AND COALESCE(p.approval_status, 'approved') = 'approved'`
      )
      .get(slug) as
      | {
          id: string;
          slug: string;
          display_name: string;
          bio: string;
          avatar_url: string | null;
          home_base_city: string;
          rating_avg: number;
          rating_count: number;
          specialties_json: string;
        }
      | undefined;

    if (pro) {
      const city = pro.home_base_city || 'España';
      const title = `${pro.display_name} – Barbero en ${city} | MYBARBER`;
      const desc = `${(pro.bio || '').slice(0, 120).trim()} Consulta trabajos reales y reserva cita online con ${pro.display_name} en ${city}.`;
      const canonicalUrl = `${origin}/profesional/${encodeURIComponent(pro.slug)}`;
      const ogImage = resolveAbsoluteImageUrl(origin, pro.avatar_url);
      let specialties: string[] = [];
      try {
        specialties = JSON.parse(pro.specialties_json || '[]') as string[];
      } catch {
        specialties = [];
      }
      const schema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'HealthAndBeautyBusiness',
        name: `${pro.display_name} · Barbero`,
        description: pro.bio,
        url: canonicalUrl,
        image: ogImage,
        areaServed: city,
        knowsAbout: specialties,
      };
      if (pro.rating_count > 0) {
        schema.aggregateRating = {
          '@type': 'AggregateRating',
          ratingValue: Number(pro.rating_avg.toFixed(2)),
          reviewCount: pro.rating_count,
          bestRating: 5,
          worstRating: 1,
        };
      }
      return {
        title: title.slice(0, 65),
        description: desc.slice(0, 160),
        canonicalUrl,
        ogType: 'profile',
        ogImage,
        robots: 'index, follow, max-image-preview:large',
        jsonLd: schema,
      };
    }
  }

  if (cleanPath === '/domicilio') {
    return {
      title: 'Barbero a Domicilio en España – MYBARBER',
      description:
        'Reserva un barbero profesional a domicilio con cálculo exacto de cobertura, equipamiento esterilizado y precios claros en mybarber.es.',
      canonicalUrl: `${origin}/domicilio`,
      ogType: 'website',
      ogImage: `${origin}/og-mybarber.jpg`,
      robots: 'index, follow, max-image-preview:large',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Servicio de Barbero y Peluquería a Domicilio MYBARBER',
        provider: { '@type': 'Organization', name: 'MYBARBER', url: origin },
        areaServed: 'ES',
        url: `${origin}/domicilio`,
      },
    };
  }

  if (cleanPath === '/portfolio') {
    return {
      title: 'Portfolio de Cortes, Degradados y Barbas – MYBARBER',
      description:
        'Inspírate con trabajos reales de barberos verificados: skin fades, degradados, barbas a navaja y cortes modernos. Reserva el estilo directamente.',
      canonicalUrl: `${origin}/portfolio`,
      ogType: 'website',
      ogImage: `${origin}/og-mybarber.jpg`,
      robots: 'index, follow, max-image-preview:large',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'ImageGallery',
        name: 'Portfolio Profesional MYBARBER',
        url: `${origin}/portfolio`,
      },
    };
  }

  if (cleanPath === '/explorar') {
    const shops = db
      .prepare(
        `SELECT slug, name FROM barbershops WHERE status = 'active' AND COALESCE(approval_status, 'approved') = 'approved' ORDER BY rating_avg DESC LIMIT 20`
      )
      .all() as Array<{ slug: string; name: string }>;
    return {
      title: 'Explorar Barberías y Peluquerías Cerca de Ti – MYBARBER',
      description:
        'Compara barberías con local físico y peluqueros a domicilio por ciudad, valoración y disponibilidad inmediata. Reserva online en mybarber.es.',
      canonicalUrl: `${origin}/explorar`,
      ogType: 'website',
      ogImage: `${origin}/og-mybarber.jpg`,
      robots: 'index, follow, max-image-preview:large',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Barberías verificadas en MYBARBER',
        itemListElement: shops.map((s, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: s.name,
          url: `${origin}/barberia/${encodeURIComponent(s.slug)}`,
        })),
      },
    };
  }

  const canonicalUrl = cleanPath === '/' ? `${origin}/` : `${origin}${cleanPath}`;
  return {
    title: defaultTitle,
    description: defaultDesc,
    canonicalUrl,
    ogType: 'website',
    ogImage: `${origin}/og-mybarber.jpg`,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          name: 'MYBARBER',
          url: origin,
          logo: `${origin}/favicon.svg`,
        },
        {
          '@type': 'WebSite',
          name: 'MYBARBER',
          url: origin,
          inLanguage: 'es-ES',
          potentialAction: {
            '@type': 'SearchAction',
            target: `${origin}/explorar?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      ],
    },
  };
}

export function injectSeoIntoHtml(html: string, req: Request): string {
  const origin = getSeoOrigin(req);
  const seo = resolveRouteSeo(req.originalUrl || req.path || '/', origin);
  const gscToken = getGoogleVerificationToken();

  let out = html;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(seo.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(seo.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(seo.robots)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(seo.ogType)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(seo.title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(seo.description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(seo.canonicalUrl)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(seo.ogImage)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(seo.title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(seo.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(seo.ogImage)}" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />`
  );
  out = out.replace(
    /<script\s+id="mybarber-ld-json"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="mybarber-ld-json" type="application/ld+json">${safeJsonLd(seo.jsonLd)}</script>`
  );

  if (gscToken) {
    out = out.replace(
      /<\/head>/i,
      `    <meta name="google-site-verification" content="${escapeHtmlAttr(gscToken)}" />\n  </head>`
    );
  }
  return out;
}

export function buildSitemapXml(origin: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const shops = db
    .prepare(
      `SELECT slug, created_at FROM barbershops WHERE status = 'active' AND COALESCE(approval_status, 'approved') = 'approved' ORDER BY rating_avg DESC`
    )
    .all() as Array<{ slug: string; created_at: string }>;
  const pros = db
    .prepare(
      `SELECT p.slug, p.created_at FROM professionals p JOIN users u ON u.id = p.user_id WHERE u.is_active = 1 AND COALESCE(p.approval_status, 'approved') = 'approved' ORDER BY p.rating_avg DESC`
    )
    .all() as Array<{ slug: string; created_at: string }>;

  const entries: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
    { loc: `${origin}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
    { loc: `${origin}/explorar`, lastmod: today, changefreq: 'daily', priority: '0.9' },
    { loc: `${origin}/domicilio`, lastmod: today, changefreq: 'daily', priority: '0.9' },
    { loc: `${origin}/portfolio`, lastmod: today, changefreq: 'daily', priority: '0.8' },
    ...shops.map((s) => ({
      loc: `${origin}/barberia/${encodeURIComponent(s.slug)}`,
      lastmod: (s.created_at || today).slice(0, 10),
      changefreq: 'weekly',
      priority: '0.8',
    })),
    ...pros.map((p) => ({
      loc: `${origin}/profesional/${encodeURIComponent(p.slug)}`,
      lastmod: (p.created_at || today).slice(0, 10),
      changefreq: 'weekly',
      priority: '0.8',
    })),
  ];

  const urlNodes = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n    <lastmod>${escapeXml(e.lastmod)}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes}\n</urlset>`;
}

export function buildRobotsTxt(origin: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/v1/superadmin',
    'Disallow: /api/v1/auth',
    'Disallow: /api/v1/gdpr',
    'Disallow: /api/v1/chat',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}
