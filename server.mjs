import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  initDatabase,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
  sanitizeUser,
  createUser,
  findUserByEmail,
  findUserById,
  updateUserPassword,
  updateUserPlan,
  listUsersWithStats,
  createSession,
  getSessionUser,
  deleteSession,
  revokeAllUserSessions,
  createPasswordResetToken,
  consumePasswordResetToken,
  logSecurityEvent,
  listSecurityLogs,
  getSiteSettings,
  updateSiteSettings,
  listDeals,
  listDealsByOwner,
  countUserActiveDeals,
  getDealById,
  getDealBySlug,
  createDealRecord,
  deleteDealById,
  updateDealOfferAndStatus,
  insertTelemetryEvent,
  getTelemetryForDeal,
  getRecentTelemetry,
  insertSealRecord,
  getSealById,
  getLatestSealForDeal,
  incrementSealVerification,
  listAllSeals,
  createContactMessage,
  listContactMessages,
  subscribeNewsletter,
  unsubscribeNewsletterByToken,
  listNewsletterSubscribers,
  createContentReport,
  listContentReports,
  resolveContentReport,
  takedownDealContent
} from './lib/db.mjs';
import {
  slugify,
  calculateDealPricing,
  sanitizePricingForBuyer,
  sanitizeDealForBuyer,
  analyzeDealTelemetry,
  evaluateGuardrail,
  createCryptographicSeal,
  verifyCryptographicSeal,
  verifyRawPayload
} from './lib/engine.mjs';
import {
  loadDotEnv,
  validateEnvironment,
  validatePasswordStrength,
  detectSuspiciousInput,
  sanitizePlainText,
  validateSafeHttpsUrl,
  validateVerificationToken,
  validateGaMeasurementId,
  getClientIp,
  isLocalhostHost,
  isRequestHttps,
  getSecurityHeaders,
  checkCors,
  verifyCsrf,
  verifyWebhookHmac,
  createRateLimiter,
  randomToken
} from './lib/security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_COOKIE = 'mihenk_session';
const CSRF_COOKIE = 'mihenk_csrf';

// Load local .env once on startup without overwriting injected environment variables
loadDotEnv(path.join(__dirname, '.env'));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function buildCookie(req, config, name, value, maxAgeSec, { httpOnly = true } = {}) {
  const isSecure = isRequestHttps(req) || (config.isProd && !isLocalhostHost(req.headers.host));
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (httpOnly) parts.push('HttpOnly');
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function readRawBody(req, maxBytes = 128 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let rejected = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > maxBytes) {
        rejected = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!rejected) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

async function readJsonBody(req, maxBytes = 128 * 1024) {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('application/json')) {
    const err = new Error('Content-Type must be application/json');
    err.statusCode = 415;
    throw err;
  }
  const raw = await readRawBody(req, maxBytes);
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const err = new Error('JSON body must be an object');
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  } catch (err) {
    if (err.statusCode) throw err;
    const parseErr = new Error('Invalid JSON payload');
    parseErr.statusCode = 400;
    throw parseErr;
  }
}

function computeDealPriceRange(deal) {
  const requiredIds = deal.deliverables.filter((d) => d.required).map((d) => d.id);
  const allIds = deal.deliverables.map((d) => d.id);
  const minPricing = calculateDealPricing(deal, {
    selectedIds: requiredIds,
    speedTierId: 'flexible',
    paymentPlanId: 'upfront'
  }, deal.unlocked_offer);
  const maxPricing = calculateDealPricing(deal, {
    selectedIds: allIds,
    speedTierId: 'rush',
    paymentPlanId: 'installments3'
  }, null);
  const defaultPricing = calculateDealPricing(deal, {
    selectedIds: allIds,
    speedTierId: 'standard',
    paymentPlanId: 'split50'
  }, deal.unlocked_offer);

  return {
    minTotal: minPricing.finalTotal,
    maxTotal: maxPricing.finalTotal,
    defaultTotal: defaultPricing.finalTotal
  };
}

function enrichDealForSeller(db, deal) {
  const events = getTelemetryForDeal(db, deal.id);
  const telemetry = analyzeDealTelemetry(deal, events);
  const pricingRange = computeDealPriceRange(deal);
  const latestSeal = getLatestSealForDeal(db, deal.id);
  return {
    ...deal,
    telemetry,
    pricingRange,
    latestSealId: latestSeal ? latestSeal.seal_id : null,
    sealedTotal: latestSeal ? Number(latestSeal.final_total) : null
  };
}

function getEffectivePublicSettings(db) {
  const s = getSiteSettings(db);
  return {
    pro_price_try: Number(s.pro_price_try || 890),
    agency_price_try: Number(s.agency_price_try || 2990),
    pro_price_usd: Number(s.pro_price_usd || 29),
    agency_price_usd: Number(s.agency_price_usd || 99),
    pro_checkout_url: process.env.PRO_CHECKOUT_URL || s.pro_checkout_url || '',
    agency_checkout_url: process.env.AGENCY_CHECKOUT_URL || s.agency_checkout_url || '',
    owner_iban: s.owner_iban || '',
    support_whatsapp: s.support_whatsapp || '',
    google_site_verification: process.env.GOOGLE_SITE_VERIFICATION || s.google_site_verification || '',
    bing_site_verification: process.env.BING_SITE_VERIFICATION || s.bing_site_verification || '',
    ga_measurement_id: process.env.GA_MEASUREMENT_ID || s.ga_measurement_id || ''
  };
}

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  return escapeHtmlAttr(str);
}

function getPublicOrigin(req) {
  if (process.env.APP_ORIGIN) {
    return process.env.APP_ORIGIN.replace(/\/+$/, '');
  }
  const proto = isRequestHttps(req) ? 'https' : 'http';
  const host = req.headers.host || '127.0.0.1:3737';
  return `${proto}://${host}`;
}

function isKnownSpaRoute(pathname) {
  if ([
    '/', '/landing', '/app', '/forge', '/verify', '/business',
    '/login', '/register', '/forgot-password', '/reset-password',
    '/admin', '/privacy', '/terms', '/faq', '/contact', '/report', '/unsubscribe'
  ].includes(pathname)) return true;
  if (/^\/deal\/[^/]+$/.test(pathname)) return true;
  if (/^\/verify\/[^/]+$/.test(pathname)) return true;
  if (/^\/unsubscribe\/[^/]+$/.test(pathname)) return true;
  return false;
}

const FAQ_ITEMS_SCHEMA = [
  {
    q: 'MIHENK nedir ve statik PDF tekliflerden farkı nedir?',
    a: 'MIHENK, B2B teklifleri etkileşimli canlı anlaşma odalarına dönüştüren, alıcı tereddütlerini X-Ray ile ölçen ve mutabakatı SHA-256 kriptografik mühürle kilitleyen web platformudur.'
  },
  {
    q: 'Abonelik yenileme ve iptal şartları Türkiye yasalarına uygun mu?',
    a: 'Evet. 6502 sayılı TKHK ve Mesafeli Sözleşmeler Yönetmeliği uyarınca tüm fiyatlar KDV dahil şeffaf biçimde sunulur; otomatik yenileme dönem bitiminden önce tek tıkla cezasız iptal edilebilir.'
  },
  {
    q: 'Yazı tipleri veya takip kodları IP adresimi yurt dışına gönderir mi?',
    a: 'Hayır. MIHENK harici font sunucusu (Google Fonts vb.) kullanmaz; tüm yazı tipleri yerel olarak sunulur. Analitik çerezler yalnızca açık çerez onayınız verildiğinde aktif olur.'
  },
  {
    q: 'Telif hakkı ihlali içeren bir görsel veya içerik nasıl bildirilir?',
    a: 'Her anlaşma odasındaki "İçeriği / Telif İhlalini Bildir" bağlantısından veya /report sayfasından 5846 sayılı FSEK kapsamında bildirim yapabilirsiniz. Bildirim anında yöneticiye iletilir ve içerik kaldırılır.'
  }
];

function buildSeoMetadata(db, req, pathname, settings) {
  const origin = getPublicOrigin(req);
  const canonical = `${origin}${pathname === '/' ? '/' : pathname}`;
  const known = isKnownSpaRoute(pathname);
  let title = 'MIHENK — Canlı Teklif Odası, Tereddüt Radarı & SHA-256 Anlaşma Motoru';
  let description = 'Statik PDF tekliflerle müşteri kaybetmeyi bitirin. Canlı kapsam, teslimat hızı, X-Ray tereddüt radarı ve SHA-256 kriptografik anlaşma mührü.';
  let robots = 'index, follow';

  const dealMatch = pathname.match(/^\/deal\/([^/]+)$/);
  const verifyMatch = pathname.match(/^\/verify(?:\/([^/]+))?$/);

  if (!known) {
    title = '404 — Sayfa Bulunamadı | MIHENK';
    description = 'Aradığınız sayfa bulunamadı veya taşınmış olabilir. MIHENK ana sayfasına veya canlı demo odasına dönebilirsiniz.';
    robots = 'noindex, nofollow';
  } else if (dealMatch) {
    const deal = getDealBySlug(db, dealMatch[1]);
    if (deal) {
      title = `${deal.title} — ${deal.seller_company} | MIHENK Anlaşma Odası`;
      description = deal.subtitle || `${deal.seller_company} tarafından hazırlanmış etkileşimli canlı teklif ve kriptografik anlaşma odası.`;
    } else {
      title = 'Canlı Anlaşma Odası | MIHENK';
      description = 'Modüler teslimat kapsamı, esnek ödeme planı ve SHA-256 kriptografik onay odası.';
    }
  } else if (verifyMatch) {
    title = verifyMatch[1]
      ? `Mühür Doğrulama (${verifyMatch[1].toUpperCase()}) | MIHENK`
      : 'SHA-256 Kriptografik Mühür Doğrulama & Tamper Laboratuvarı | MIHENK';
    description = 'Her Mihenk anlaşmasının SHA-256 bütünlüğünü anında doğrulayın, resmi PDF sözleşme çıktısı alın ve kurcalama testi yapın.';
  } else if (pathname === '/business') {
    title = 'SaaS Gelir Modeli & Viral Büyüme Simülatörü | MIHENK';
    description = 'MIHENK B2B SaaS abonelik gelirlerini, viral K-faktör büyümesini ve 12 aylık MRR/ARR projeksiyonunu canlı simüle edin.';
  } else if (pathname === '/privacy') {
    title = 'Gizlilik Politikası ve KVKK Aydınlatma Metni | MIHENK';
    description = '6698 sayılı KVKK kapsamında kişisel veri işleme amaçları, yerel font gizliliği, çerez tercihleri ve veri sahibi hakları.';
  } else if (pathname === '/terms') {
    title = 'Kullanım Şartları, Mesafeli Satış ve Abonelik Koşulları | MIHENK';
    description = '6502 sayılı TKHK ve 5846 sayılı FSEK uyumlu kullanım şartları, abonelik yenileme/iptal koşulları ve telif politikası.';
  } else if (pathname === '/faq') {
    title = 'Sık Sorulan Sorular (SSS) | MIHENK';
    description = 'MIHENK canlı teklif odası, SHA-256 mühürleme, KVKK gizlilik, abonelik yenileme ve telif hakları hakkında sık sorulan sorular.';
  } else if (pathname === '/contact') {
    title = 'İletişim, Demo Talebi ve E-posta Bülteni | MIHENK';
    description = 'MIHENK ekibiyle iletişime geçin, canlı demo talep edin veya tek tıkla çıkılabilir ürün bültenine abone olun.';
  } else if (pathname === '/report') {
    title = 'Telif Hakkı (5846 FSEK) ve Kullanıcı İçeriği Bildirim Merkezi | MIHENK';
    description = 'Telif hakkı ihlali veya uygunsuz kullanıcı içeriği bildirin; anlık yönetici bildirimi ile hızlı kaldırma süreci başlatın.';
  } else if (pathname === '/unsubscribe' || pathname.startsWith('/unsubscribe/')) {
    title = 'E-posta Aboneliğinden Çıkış | MIHENK';
    description = '6563 sayılı ETK uyumlu tek tıkla e-posta bülteni abonelik iptali.';
    robots = 'noindex, nofollow';
  } else if (pathname === '/register') {
    title = 'Ücretsiz Hesap Oluştur — İlk 3 Canlı Teklif Bedava | MIHENK';
    description = '60 saniyede ilk etkileşimli teklif odanızı kurun, müşteri tereddütlerini görün ve anlaşmalarınızı SHA-256 ile mühürleyin.';
  } else if (pathname === '/login') {
    title = 'Satıcı & Yönetici Girişi | MIHENK';
    description = 'MIHENK Komuta Merkezi hesabınıza güvenli giriş yapın.';
    robots = 'noindex, nofollow';
  } else if (pathname === '/forgot-password' || pathname === '/reset-password') {
    title = 'Şifre Sıfırlama | MIHENK';
    description = 'Süreli ve tek kullanımlık MIHENK şifre sıfırlama işlemi.';
    robots = 'noindex, nofollow';
  } else if (pathname === '/app' || pathname === '/forge' || pathname === '/admin') {
    title = pathname === '/admin'
      ? 'Platform Gelir, Tahsilat & Güvenlik Merkezi | MIHENK'
      : pathname === '/forge'
        ? 'Canlı Teklif Ocağı | MIHENK'
        : 'Satıcı Komuta Merkezi & X-Ray Radarı | MIHENK';
    description = 'MIHENK satıcı yönetim ve canlı anlaşma takip kokpiti.';
    robots = 'noindex, nofollow';
  }

  const ogImage = `${origin}/assets/og-image.svg`;
  const headLines = [
    `<title>${escapeHtmlAttr(title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="MIHENK" />`,
    `<meta property="og:locale" content="tr_TR" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
    `<meta property="og:image:alt" content="MIHENK — Canlı Teklif Odası ve SHA-256 Anlaşma Motoru" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`
  ];

  if (settings.google_site_verification) {
    headLines.push(`<meta name="google-site-verification" content="${escapeHtmlAttr(settings.google_site_verification)}" />`);
  }
  if (settings.bing_site_verification) {
    headLines.push(`<meta name="msvalidate.01" content="${escapeHtmlAttr(settings.bing_site_verification)}" />`);
  }
  if (settings.ga_measurement_id && /^G-[A-Z0-9]{6,20}$/.test(settings.ga_measurement_id)) {
    headLines.push(`<meta name="ga-measurement-id" content="${escapeHtmlAttr(settings.ga_measurement_id)}" />`);
    headLines.push(`<script defer src="/assets/ga-init.js"></script>`);
  }
  if (pathname === '/' || pathname === '/landing') {
    const ld = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'MIHENK',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      url: origin,
      image: ogImage,
      description,
      offers: {
        '@type': 'Offer',
        price: String(settings.pro_price_try || 890),
        priceCurrency: 'TRY'
      }
    };
    headLines.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  }
  if (pathname === '/' || pathname === '/landing' || pathname === '/faq') {
    const faqLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ_ITEMS_SCHEMA.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a }
      }))
    };
    headLines.push(`<script type="application/ld+json">${JSON.stringify(faqLd).replace(/</g, '\\u003c')}</script>`);
  }

  return { headHtml: headLines.join('\n  '), isNotFound: !known };
}

function sendCompressed(req, res, status, contentType, rawBody, headersObj = {}) {
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const acceptsGzip = String(req.headers['accept-encoding'] || '').toLowerCase().includes('gzip');
  if (acceptsGzip && buf.length >= 256) {
    const gz = zlib.gzipSync(buf);
    res.writeHead(status, {
      ...headersObj,
      'Content-Type': contentType,
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding'
    });
    res.end(gz);
    return;
  }
  res.writeHead(status, {
    ...headersObj,
    'Content-Type': contentType
  });
  res.end(buf);
}

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8052ff"/><stop offset="100%" stop-color="#15846e"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#000000"/><polygon points="32,10 54,50 10,50" fill="none" stroke="url(#g)" stroke-width="4.5" stroke-linejoin="round"/><polygon points="32,22 43,43 21,43" fill="#8052ff"/><circle cx="48" cy="18" r="4" fill="#ffb829"/></svg>`;

const OG_IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><defs><linearGradient id="og" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8052ff"/><stop offset="100%" stop-color="#15846e"/></linearGradient></defs><rect width="1200" height="630" fill="#000000"/><polygon points="104,76 130,122 78,122" fill="none" stroke="url(#og)" stroke-width="4"/><text x="150" y="114" font-family="system-ui,-apple-system,sans-serif" font-size="30" font-weight="600" letter-spacing="4" fill="#ffffff">MIHENK</text><text x="80" y="210" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="600" letter-spacing="3" fill="#ffb829">CANLI TEKLİF ODASI &amp; SHA-256 MÜHÜR</text><text x="80" y="310" font-family="system-ui,-apple-system,sans-serif" font-size="78" font-weight="400" letter-spacing="-3" fill="#ffffff">Teklif gönderme.</text><text x="80" y="395" font-family="system-ui,-apple-system,sans-serif" font-size="78" font-weight="400" letter-spacing="-3" fill="#ffffff">Anlaşmayı mühürle.</text><text x="80" y="470" font-family="system-ui,-apple-system,sans-serif" font-size="24" font-weight="200" fill="#bdbdbd">X-Ray tereddüt radarı · Gizli taban marj kalkanı · KVKK uyumlu</text><rect x="80" y="510" width="260" height="54" rx="27" fill="#8052ff"/><text x="210" y="544" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="600" letter-spacing="1.5" fill="#ffffff">ÜCRETSİZ BAŞLA</text><g fill="none" stroke-width="2"><polygon points="940,150 966,196 914,196" stroke="#8052ff"/><polygon points="1010,210 1034,250 986,250" stroke="#ffb829"/><polygon points="880,240 906,284 854,284" stroke="#15846e"/><polygon points="960,290 990,340 930,340" stroke="#8052ff"/><polygon points="1055,310 1078,350 1032,350" stroke="#c084fc"/><polygon points="910,375 934,415 886,415" stroke="#ffb829"/><polygon points="1005,405 1032,450 978,450" stroke="#15846e"/><polygon points="850,330 870,364 830,364" stroke="#38bdf8"/></g></svg>`;

function inspectAndRecordProbes(db, req, userId, fields) {
  const ip = getClientIp(req);
  const ua = req.headers['user-agent'] || '';
  for (const [field, val] of Object.entries(fields)) {
    const hit = detectSuspiciousInput(val);
    if (hit) {
      logSecurityEvent(db, {
        severity: 'high',
        eventType: 'xss_or_sqli_probe',
        ip,
        userAgent: ua,
        userId: userId || '',
        path: req.url || '',
        details: { field, pattern: hit }
      });
    }
  }
}

export function createMihenkServer(options = {}) {
  const config = validateEnvironment(options.env || {});
  const dbPath = options.dbPath || path.join(__dirname, 'data', 'mihenk.sqlite');
  const db = initDatabase(dbPath);
  const rateLimiter = createRateLimiter();
  const sseClients = new Set();

  function sendJson(req, res, status, data, corsHeaders = {}, extraHeaders = {}) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      ...getSecurityHeaders(req, config),
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    });
    res.end(body);
  }

  function sendError(req, res, status, code, message, corsHeaders = {}, extra = {}) {
    const safeMsg = (config.isProd && status >= 500)
      ? 'Sunucu tarafında beklenmeyen bir hata oluştu.'
      : message;
    sendJson(req, res, status, { error: code, message: safeMsg, ...extra }, corsHeaders);
  }

  function broadcastSse(eventName, payload) {
    const line = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  const heartbeatTimer = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': keepalive\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, 20000);
  heartbeatTimer.unref?.();

  const server = http.createServer(async (req, res) => {
    let corsHeaders = {};
    const ip = getClientIp(req);
    const ua = req.headers['user-agent'] || '';

    try {
      const rawUrl = req.url || '/';

      // Enforce HTTPS on non-localhost hosts when enabled
      if (config.enforceHttps && !isRequestHttps(req) && !isLocalhostHost(req.headers.host)) {
        const location = `https://${req.headers.host}${rawUrl}`;
        res.writeHead(308, {
          ...getSecurityHeaders(req, config),
          Location: location
        });
        res.end();
        return;
      }

      // Block path traversal & sensitive internal file probes early
      const lowerRaw = rawUrl.toLowerCase();
      if (lowerRaw.includes('..') || lowerRaw.includes('%2e') || lowerRaw.includes('\\') || lowerRaw.includes('%5c')) {
        logSecurityEvent(db, {
          severity: 'high',
          eventType: 'path_traversal_attempt',
          ip,
          userAgent: ua,
          path: rawUrl
        });
        sendError(req, res, 403, 'forbidden_path', 'Access denied.');
        return;
      }

      const url = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = (req.method || 'GET').toUpperCase();

      const blockedPrefixes = ['/data/', '/lib/', '/marketing/', '/test/'];
      const blockedExact = new Set(['/server.mjs', '/package.json', '/dockerfile', '/railway.json', '/render.yaml', '/canli-linkler.md', '/readme.md']);
      const lowerPath = pathname.toLowerCase();
      if (
        lowerPath.startsWith('/.') ||
        lowerPath.includes('/.') ||
        blockedPrefixes.some((p) => lowerPath.startsWith(p)) ||
        blockedExact.has(lowerPath)
      ) {
        logSecurityEvent(db, {
          severity: 'high',
          eventType: 'sensitive_file_probe',
          ip,
          userAgent: ua,
          path: pathname
        });
        sendError(req, res, 403, 'forbidden_resource', 'Access denied.');
        return;
      }

      // Strict CORS enforcement
      const cors = checkCors(req, config);
      corsHeaders = cors.headers;
      if (!cors.allowed) {
        logSecurityEvent(db, {
          severity: 'medium',
          eventType: 'cors_rejected',
          ip,
          userAgent: ua,
          path: pathname,
          details: { origin: req.headers.origin || '' }
        });
        sendError(req, res, 403, 'cors_forbidden', 'Origin not allowed.', corsHeaders);
        return;
      }
      if (method === 'OPTIONS') {
        res.writeHead(204, { ...getSecurityHeaders(req, config), ...corsHeaders });
        res.end();
        return;
      }

      // Global Rate Limit (per IP)
      const globalLimit = rateLimiter.checkLimit(`global:${ip}`, 240, 60_000);
      if (!globalLimit.allowed) {
        logSecurityEvent(db, { severity: 'medium', eventType: 'rate_limited', ip, userAgent: ua, path: pathname });
        sendError(req, res, 429, 'rate_limited', 'Çok fazla istek gönderildi. Lütfen bekleyin.', corsHeaders, {
          retryAfterSec: globalLimit.retryAfterSec
        });
        return;
      }

      const cookies = parseCookies(req);
      const currentUser = getSessionUser(db, cookies[SESSION_COOKIE]);

      const ensureCsrfOrReject = () => {
        if (!verifyCsrf(req, cookies, config)) {
          logSecurityEvent(db, {
            severity: 'high',
            eventType: 'csrf_rejected',
            ip,
            userAgent: ua,
            userId: currentUser?.id || '',
            path: pathname
          });
          sendError(req, res, 403, 'csrf_failed', 'Güvenlik doğrulaması (CSRF) başarısız.', corsHeaders);
          return false;
        }
        return true;
      };

      // SSE Live Stream
      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive'
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      // Health Check
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(req, res, 200, { ok: true, service: 'mihenk', timestamp: new Date().toISOString() }, corsHeaders);
        return;
      }

      // Public Pricing & Plans
      if (method === 'GET' && pathname === '/api/public/pricing') {
        const s = getEffectivePublicSettings(db);
        sendJson(req, res, 200, {
          settings: s,
          plans: [
            { id: 'free', priceTry: 0, priceUsd: 0, maxActiveDeals: 3, guardrailEnabled: false },
            { id: 'pro', priceTry: s.pro_price_try, priceUsd: s.pro_price_usd, maxActiveDeals: null, guardrailEnabled: true, checkoutUrl: s.pro_checkout_url },
            { id: 'agency', priceTry: s.agency_price_try, priceUsd: s.agency_price_usd, maxActiveDeals: null, guardrailEnabled: true, checkoutUrl: s.agency_checkout_url }
          ]
        }, corsHeaders);
        return;
      }

      // Auth Me (issues CSRF token cookie if missing)
      if (method === 'GET' && pathname === '/api/auth/me') {
        const csrfToken = cookies[CSRF_COOKIE] && cookies[CSRF_COOKIE].length >= 16
          ? cookies[CSRF_COOKIE]
          : randomToken(24);
        const extraHeaders = {};
        if (!cookies[CSRF_COOKIE]) {
          extraHeaders['Set-Cookie'] = buildCookie(req, config, CSRF_COOKIE, csrfToken, 14 * 86400, { httpOnly: false });
        }
        sendJson(req, res, 200, {
          user: currentUser,
          csrfToken,
          publicSettings: getEffectivePublicSettings(db)
        }, corsHeaders, extraHeaders);
        return;
      }

      // Register
      if (method === 'POST' && pathname === '/api/auth/register') {
        const authLim = rateLimiter.checkLimit(`auth:${ip}`, 10, 15 * 60_000);
        if (!authLim.allowed) {
          logSecurityEvent(db, { severity: 'medium', eventType: 'auth_rate_limited', ip, userAgent: ua, path: pathname });
          sendError(req, res, 429, 'rate_limited', 'Çok fazla kayıt denemesi. Lütfen 15 dakika bekleyin.', corsHeaders);
          return;
        }

        const body = await readJsonBody(req, 64 * 1024);
        inspectAndRecordProbes(db, req, '', { name: body.name, company: body.company, email: body.email });

        const name = sanitizePlainText(body.name, 80);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const company = sanitizePlainText(body.company, 100);

        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          sendError(req, res, 400, 'validation_error', 'Ad soyad ve geçerli bir e-posta adresi zorunludur.', corsHeaders);
          return;
        }
        const pwdCheck = validatePasswordStrength(password);
        if (!pwdCheck.ok) {
          sendError(req, res, 400, 'weak_password', pwdCheck.message, corsHeaders);
          return;
        }
        if (findUserByEmail(db, email)) {
          sendError(req, res, 409, 'email_exists', 'Bu e-posta adresi zaten kayıtlı.', corsHeaders);
          return;
        }

        const user = createUser(db, { name, email, company, password, role: 'user', plan: 'free' });
        const rawSession = createSession(db, user.id);
        const csrfToken = randomToken(24);
        logSecurityEvent(db, { severity: 'info', eventType: 'user_registered', ip, userAgent: ua, userId: user.id, path: pathname });

        sendJson(req, res, 201, { user: sanitizeUser(user), csrfToken }, corsHeaders, {
          'Set-Cookie': [
            buildCookie(req, config, SESSION_COOKIE, rawSession, 7 * 86400, { httpOnly: true }),
            buildCookie(req, config, CSRF_COOKIE, csrfToken, 14 * 86400, { httpOnly: false })
          ]
        });
        return;
      }

      // Login with constant-time verify & brute-force lockout
      if (method === 'POST' && pathname === '/api/auth/login') {
        const authLim = rateLimiter.checkLimit(`auth:${ip}`, 15, 15 * 60_000);
        if (!authLim.allowed) {
          logSecurityEvent(db, { severity: 'medium', eventType: 'auth_rate_limited', ip, userAgent: ua, path: pathname });
          sendError(req, res, 429, 'rate_limited', 'Çok fazla giriş denemesi. Lütfen bekleyin.', corsHeaders);
          return;
        }

        const body = await readJsonBody(req, 64 * 1024);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');

        const lockState = rateLimiter.isAccountLocked(email);
        if (lockState.locked) {
          logSecurityEvent(db, { severity: 'high', eventType: 'account_locked_attempt', ip, userAgent: ua, path: pathname, details: { email } });
          sendError(req, res, 429, 'account_locked', `Çok fazla hatalı deneme. Hesap ${Math.ceil(lockState.retryAfterSec / 60)} dakika kilitlendi.`, corsHeaders);
          return;
        }

        const found = findUserByEmail(db, email);
        const valid = verifyPassword(password, found ? found.password_hash : DUMMY_PASSWORD_HASH);
        if (!found || !valid) {
          const rec = rateLimiter.recordLoginFailure(email);
          logSecurityEvent(db, {
            severity: rec.count >= 5 ? 'high' : 'medium',
            eventType: rec.count >= 5 ? 'account_locked' : 'login_failed',
            ip,
            userAgent: ua,
            path: pathname,
            details: { email, attempts: rec.count }
          });
          sendError(req, res, 401, 'invalid_credentials', 'E-posta veya şifre hatalı.', corsHeaders);
          return;
        }

        rateLimiter.clearLoginFailures(email);
        const rawSession = createSession(db, found.id);
        const csrfToken = randomToken(24);
        logSecurityEvent(db, { severity: 'info', eventType: 'login_success', ip, userAgent: ua, userId: found.id, path: pathname });

        sendJson(req, res, 200, { user: sanitizeUser(found), csrfToken }, corsHeaders, {
          'Set-Cookie': [
            buildCookie(req, config, SESSION_COOKIE, rawSession, 7 * 86400, { httpOnly: true }),
            buildCookie(req, config, CSRF_COOKIE, csrfToken, 14 * 86400, { httpOnly: false })
          ]
        });
        return;
      }

      // Logout (CSRF protected)
      if (method === 'POST' && pathname === '/api/auth/logout') {
        if (currentUser && !ensureCsrfOrReject()) return;
        if (cookies[SESSION_COOKIE]) {
          deleteSession(db, cookies[SESSION_COOKIE]);
        }
        sendJson(req, res, 200, { ok: true }, corsHeaders, {
          'Set-Cookie': buildCookie(req, config, SESSION_COOKIE, '', 0, { httpOnly: true })
        });
        return;
      }

      // Forgot Password (15-min single-use reset token, never enumerates accounts)
      if (method === 'POST' && pathname === '/api/auth/forgot-password') {
        const authLim = rateLimiter.checkLimit(`reset:${ip}`, 6, 15 * 60_000);
        if (!authLim.allowed) {
          sendError(req, res, 429, 'rate_limited', 'Çok fazla şifre sıfırlama isteği. Lütfen bekleyin.', corsHeaders);
          return;
        }
        const body = await readJsonBody(req, 32 * 1024);
        const email = String(body.email || '').trim().toLowerCase();
        const found = findUserByEmail(db, email);
        let devResetToken = null;
        if (found) {
          const created = createPasswordResetToken(db, found.id, 15 * 60_000);
          logSecurityEvent(db, {
            severity: 'info',
            eventType: 'password_reset_requested',
            ip,
            userAgent: ua,
            userId: found.id,
            path: pathname
          });
          if (!config.isProd || options.returnResetTokenForTest) {
            devResetToken = created.rawToken;
          }
        }
        sendJson(req, res, 200, {
          ok: true,
          message: 'Eğer bu e-posta sistemde kayıtlıysa, 15 dakika geçerli şifre sıfırlama bağlantısı oluşturuldu.',
          ...(devResetToken ? { devResetToken } : {})
        }, corsHeaders);
        return;
      }

      // Complete Password Reset (single-use, revokes all active sessions)
      if (method === 'POST' && pathname === '/api/auth/reset-password') {
        const authLim = rateLimiter.checkLimit(`reset:${ip}`, 10, 15 * 60_000);
        if (!authLim.allowed) {
          sendError(req, res, 429, 'rate_limited', 'Çok fazla deneme. Lütfen bekleyin.', corsHeaders);
          return;
        }
        const body = await readJsonBody(req, 32 * 1024);
        const token = String(body.token || '').trim();
        const newPassword = String(body.newPassword || '');

        const pwdCheck = validatePasswordStrength(newPassword);
        if (!pwdCheck.ok) {
          sendError(req, res, 400, 'weak_password', pwdCheck.message, corsHeaders);
          return;
        }

        const result = consumePasswordResetToken(db, token, newPassword);
        if (!result.ok) {
          logSecurityEvent(db, {
            severity: 'medium',
            eventType: 'password_reset_failed',
            ip,
            userAgent: ua,
            path: pathname,
            details: { reason: result.reason }
          });
          sendError(req, res, 400, result.reason, 'Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.', corsHeaders);
          return;
        }

        logSecurityEvent(db, {
          severity: 'info',
          eventType: 'password_reset_completed',
          ip,
          userAgent: ua,
          userId: result.userId,
          path: pathname
        });
        sendJson(req, res, 200, { ok: true, message: 'Şifreniz güncellendi ve tüm eski oturumlar sonlandırıldı.' }, corsHeaders);
        return;
      }

      // Change Password (Authenticated + CSRF)
      if (method === 'POST' && pathname === '/api/auth/change-password') {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Giriş yapmalısınız.', corsHeaders);
          return;
        }
        if (!ensureCsrfOrReject()) return;
        const body = await readJsonBody(req, 32 * 1024);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');

        const fullUser = findUserById(db, currentUser.id);
        if (!fullUser || !verifyPassword(currentPassword, fullUser.password_hash)) {
          sendError(req, res, 401, 'invalid_credentials', 'Mevcut şifreniz hatalı.', corsHeaders);
          return;
        }
        const pwdCheck = validatePasswordStrength(newPassword);
        if (!pwdCheck.ok) {
          sendError(req, res, 400, 'weak_password', pwdCheck.message, corsHeaders);
          return;
        }

        updateUserPassword(db, currentUser.id, newPassword);
        revokeAllUserSessions(db, currentUser.id);
        const freshSession = createSession(db, currentUser.id);
        logSecurityEvent(db, { severity: 'info', eventType: 'password_changed', ip, userAgent: ua, userId: currentUser.id, path: pathname });
        sendJson(req, res, 200, { ok: true }, corsHeaders, {
          'Set-Cookie': buildCookie(req, config, SESSION_COOKIE, freshSession, 7 * 86400, { httpOnly: true })
        });
        return;
      }

      // Billing Checkout Initiation (Authenticated + CSRF)
      if (method === 'POST' && pathname === '/api/billing/checkout') {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Plan yükseltmek için giriş yapmalısınız.', corsHeaders);
          return;
        }
        if (!ensureCsrfOrReject()) return;
        const body = await readJsonBody(req, 32 * 1024);
        const plan = body.plan === 'agency' ? 'agency' : 'pro';
        const s = getEffectivePublicSettings(db);
        const amountTry = plan === 'agency' ? s.agency_price_try : s.pro_price_try;
        const checkoutUrl = plan === 'agency' ? s.agency_checkout_url : s.pro_checkout_url;

        if (checkoutUrl) {
          sendJson(req, res, 200, { mode: 'external_checkout', plan, amountTry, checkoutUrl }, corsHeaders);
          return;
        }

        const orderRef = `MHK-UPG-${crypto.createHash('sha256').update(`${currentUser.id}:${plan}`).digest('hex').slice(0, 6).toUpperCase()}`;
        sendJson(req, res, 200, {
          mode: 'manual_invoice',
          plan,
          amountTry,
          iban: s.owner_iban,
          whatsapp: s.support_whatsapp,
          orderRef,
          userEmail: currentUser.email
        }, corsHeaders);
        return;
      }

      // Signed Payment Webhook (HMAC-SHA256 + 5-min anti-replay)
      if (method === 'POST' && pathname === '/api/billing/webhook') {
        const rawBody = await readRawBody(req, 64 * 1024);
        const check = verifyWebhookHmac({
          rawBody,
          signatureHex: req.headers['x-mihenk-signature'],
          timestampHeader: req.headers['x-mihenk-timestamp'],
          secret: config.webhookSecret
        });
        if (!check.ok) {
          logSecurityEvent(db, {
            severity: 'high',
            eventType: 'webhook_invalid_signature',
            ip,
            userAgent: ua,
            path: pathname,
            details: { reason: check.reason }
          });
          sendError(req, res, 401, check.reason, 'Webhook imza doğrulaması başarısız.', corsHeaders);
          return;
        }

        let payload;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          sendError(req, res, 400, 'invalid_json', 'Geçersiz webhook JSON verisi.', corsHeaders);
          return;
        }

        const email = String(payload.email || '').trim().toLowerCase();
        const plan = payload.plan;
        if (!email || !['free', 'pro', 'agency'].includes(plan)) {
          sendError(req, res, 400, 'validation_error', 'Geçersiz webhook alanları.', corsHeaders);
          return;
        }
        const target = findUserByEmail(db, email);
        if (!target) {
          sendError(req, res, 404, 'user_not_found', 'Kullanıcı bulunamadı.', corsHeaders);
          return;
        }
        const updated = updateUserPlan(db, target.id, plan);
        logSecurityEvent(db, {
          severity: 'info',
          eventType: 'webhook_plan_updated',
          ip,
          userAgent: ua,
          userId: target.id,
          path: pathname,
          details: { plan }
        });
        sendJson(req, res, 200, { ok: true, user: updated }, corsHeaders);
        return;
      }

      // Owner Admin Routes (RBAC + Optional IP Allowlist + CSRF on mutations)
      if (pathname.startsWith('/api/admin/')) {
        if (!currentUser) {
          logSecurityEvent(db, { severity: 'medium', eventType: 'admin_unauthorized', ip, userAgent: ua, path: pathname });
          sendError(req, res, 401, 'unauthorized', 'Giriş yapmanız gerekiyor.', corsHeaders);
          return;
        }
        if (currentUser.role !== 'owner') {
          logSecurityEvent(db, { severity: 'high', eventType: 'admin_unauthorized', ip, userAgent: ua, userId: currentUser.id, path: pathname });
          sendError(req, res, 403, 'forbidden', 'Bu alan yalnızca platform sahibine açıktır.', corsHeaders);
          return;
        }
        if (config.adminAllowedIps.size > 0 && !config.adminAllowedIps.has(ip)) {
          logSecurityEvent(db, { severity: 'high', eventType: 'admin_ip_blocked', ip, userAgent: ua, userId: currentUser.id, path: pathname });
          sendError(req, res, 403, 'ip_restricted', 'Bu IP adresinden yönetici erişimi engellendi.', corsHeaders);
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/overview') {
          const users = listUsersWithStats(db);
          const allDeals = listDeals(db);
          const allSeals = listAllSeals(db);
          const settings = getEffectivePublicSettings(db);

          let proUsers = 0;
          let agencyUsers = 0;
          let freeUsers = 0;
          for (const u of users) {
            if (u.role === 'owner') continue;
            if (u.plan === 'pro') proUsers += 1;
            else if (u.plan === 'agency') agencyUsers += 1;
            else freeUsers += 1;
          }

          const platformMrrTry = (proUsers * settings.pro_price_try) + (agencyUsers * settings.agency_price_try);
          const reports = listContentReports(db, 100);
          const openReportsCount = reports.filter((r) => r.status === 'open').length;
          const contactMessages = listContactMessages(db, 50);
          const newsletterSubscribers = listNewsletterSubscribers(db, 100);
          sendJson(req, res, 200, {
            kpis: {
              totalUsers: users.length,
              freeUsers,
              proUsers,
              agencyUsers,
              platformMrrTry,
              totalDeals: allDeals.length,
              totalSeals: allSeals.length,
              openReportsCount,
              contactCount: contactMessages.length,
              newsletterCount: newsletterSubscribers.filter((s) => s.status === 'active').length
            },
            users,
            reports,
            contactMessages,
            newsletterSubscribers,
            settings
          }, corsHeaders);
          return;
        }

        const reportActionMatch = pathname.match(/^\/api\/admin\/reports\/([^/]+)\/action$/);
        if (method === 'POST' && reportActionMatch) {
          if (!ensureCsrfOrReject()) return;
          const reportId = reportActionMatch[1];
          const body = await readJsonBody(req, 32 * 1024);
          const action = String(body.action || '').trim();
          if (!['takedown', 'dismiss'].includes(action)) {
            sendError(req, res, 400, 'invalid_action', 'Geçersiz moderasyon aksiyonu.', corsHeaders);
            return;
          }
          const existing = listContentReports(db, 200).find((r) => r.id === reportId);
          if (!existing) {
            sendError(req, res, 404, 'report_not_found', 'Bildirim kaydı bulunamadı.', corsHeaders);
            return;
          }
          let dealRemoved = false;
          if (action === 'takedown' && existing.target_deal_slug) {
            dealRemoved = takedownDealContent(db, existing.target_deal_slug);
          }
          const updated = resolveContentReport(db, reportId, {
            status: action === 'takedown' ? 'removed' : 'dismissed',
            adminNote: sanitizePlainText(body.adminNote || (action === 'takedown' ? 'İçerik 5846 FSEK / moderasyon kapsamında kaldırıldı.' : 'İnceleme tamamlandı, ihlal tespit edilmedi.'), 240)
          });
          logSecurityEvent(db, {
            severity: 'info',
            eventType: `admin_report_${action}`,
            ip,
            userAgent: ua,
            userId: currentUser.id,
            path: pathname,
            details: { reportId, targetSlug: existing.target_deal_slug, dealRemoved }
          });
          sendJson(req, res, 200, { ok: true, report: updated, dealRemoved }, corsHeaders);
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/security-logs') {
          sendJson(req, res, 200, { logs: listSecurityLogs(db, 100) }, corsHeaders);
          return;
        }

        const planMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/plan$/);
        if (method === 'POST' && planMatch) {
          if (!ensureCsrfOrReject()) return;
          const userId = planMatch[1];
          const target = findUserById(db, userId);
          if (!target) {
            sendError(req, res, 404, 'user_not_found', 'Kullanıcı bulunamadı.', corsHeaders);
            return;
          }
          const body = await readJsonBody(req, 32 * 1024);
          if (!['free', 'pro', 'agency'].includes(body.plan)) {
            sendError(req, res, 400, 'invalid_plan', 'Geçersiz plan.', corsHeaders);
            return;
          }
          const updated = updateUserPlan(db, userId, body.plan);
          logSecurityEvent(db, { severity: 'info', eventType: 'admin_plan_changed', ip, userAgent: ua, userId: currentUser.id, path: pathname, details: { targetUserId: userId, plan: body.plan } });
          sendJson(req, res, 200, { user: updated }, corsHeaders);
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/settings') {
          if (!ensureCsrfOrReject()) return;
          const body = await readJsonBody(req, 64 * 1024);

          for (const urlField of ['pro_checkout_url', 'agency_checkout_url', 'support_whatsapp']) {
            if (body[urlField] !== undefined) {
              const check = validateSafeHttpsUrl(body[urlField]);
              if (!check.ok) {
                logSecurityEvent(db, { severity: 'high', eventType: 'unsafe_url_rejected', ip, userAgent: ua, userId: currentUser.id, path: pathname, details: { field: urlField } });
                sendError(req, res, 400, 'unsafe_url', `${urlField}: ${check.message}`, corsHeaders);
                return;
              }
              body[urlField] = check.value;
            }
          }

          for (const numField of ['pro_price_try', 'agency_price_try', 'pro_price_usd', 'agency_price_usd']) {
            if (body[numField] !== undefined && body[numField] !== '') {
              const n = Number(body[numField]);
              if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
                sendError(req, res, 400, 'invalid_price', 'Geçersiz fiyat değeri.', corsHeaders);
                return;
              }
              body[numField] = String(Math.round(n));
            }
          }

          if (body.owner_iban !== undefined) {
            body.owner_iban = sanitizePlainText(body.owner_iban, 60);
          }

          if (body.google_site_verification !== undefined) {
            const gv = validateVerificationToken(body.google_site_verification);
            if (!gv.ok) {
              sendError(req, res, 400, 'invalid_verification_token', gv.message, corsHeaders);
              return;
            }
            body.google_site_verification = gv.value;
          }

          if (body.bing_site_verification !== undefined) {
            const bv = validateVerificationToken(body.bing_site_verification);
            if (!bv.ok) {
              sendError(req, res, 400, 'invalid_verification_token', bv.message, corsHeaders);
              return;
            }
            body.bing_site_verification = bv.value;
          }

          if (body.ga_measurement_id !== undefined) {
            const ga = validateGaMeasurementId(body.ga_measurement_id);
            if (!ga.ok) {
              sendError(req, res, 400, 'invalid_ga_id', ga.message, corsHeaders);
              return;
            }
            body.ga_measurement_id = ga.value;
          }

          updateSiteSettings(db, body);
          logSecurityEvent(db, { severity: 'info', eventType: 'admin_settings_updated', ip, userAgent: ua, userId: currentUser.id, path: pathname });
          sendJson(req, res, 200, { settings: getEffectivePublicSettings(db) }, corsHeaders);
          return;
        }
      }

      // Seller Dashboard Overview (Authenticated)
      if (method === 'GET' && pathname === '/api/dashboard') {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Satıcı paneli için giriş yapmalısınız.', corsHeaders);
          return;
        }
        const deals = listDealsByOwner(db, currentUser.id).map((d) => enrichDealForSeller(db, d));
        const recentEvents = getRecentTelemetry(db, 25, currentUser.id);
        const seals = listAllSeals(db, currentUser.id);

        const sealedRevenueByCurrency = {};
        const activePipelineByCurrency = {};
        let guardrailProtectedCount = 0;
        let probSum = 0;

        for (const d of deals) {
          const cur = d.currency || 'TRY';
          if (d.status === 'sealed') {
            sealedRevenueByCurrency[cur] = (sealedRevenueByCurrency[cur] || 0) + (d.sealedTotal || d.pricingRange.defaultTotal);
          } else {
            activePipelineByCurrency[cur] = (activePipelineByCurrency[cur] || 0) + d.pricingRange.defaultTotal;
          }
          if (d.guardrails?.enabled) guardrailProtectedCount += 1;
          probSum += d.telemetry.closeProbability;
        }

        const kpis = {
          totalDeals: deals.length,
          sealedCount: deals.filter((d) => d.status === 'sealed').length,
          activeCount: deals.filter((d) => d.status !== 'sealed').length,
          avgCloseProbability: deals.length ? Math.round(probSum / deals.length) : 0,
          guardrailProtectedCount,
          sealedRevenueByCurrency,
          activePipelineByCurrency
        };

        sendJson(req, res, 200, { kpis, deals, recentEvents, seals, user: currentUser }, corsHeaders);
        return;
      }

      // List Deals (Authenticated)
      if (method === 'GET' && pathname === '/api/deals') {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Giriş yapmalısınız.', corsHeaders);
          return;
        }
        const deals = listDealsByOwner(db, currentUser.id).map((d) => enrichDealForSeller(db, d));
        sendJson(req, res, 200, { deals }, corsHeaders);
        return;
      }

      // Create Deal (Authenticated + CSRF + Paywall + Input Shield)
      if (method === 'POST' && pathname === '/api/deals') {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Teklif oluşturmak için giriş yapmalısınız.', corsHeaders);
          return;
        }
        if (!ensureCsrfOrReject()) return;

        const body = await readJsonBody(req, 128 * 1024);

        if (currentUser.plan === 'free') {
          const activeCount = countUserActiveDeals(db, currentUser.id);
          if (activeCount >= 3) {
            sendError(req, res, 402, 'plan_limit_reached', 'Ücretsiz planda en fazla 3 aktif teklif odası oluşturabilirsiniz. Sınırsız teklif için Pro plana geçin.', corsHeaders, {
              requiredPlan: 'pro'
            });
            return;
          }
          if (body.guardrails?.enabled === true) {
            sendError(req, res, 402, 'pro_feature_required', 'Otonom Gizli Kalkan (Smart Guardrail) yalnızca Pro ve Ajans planlarında aktiftir.', corsHeaders, {
              requiredPlan: 'pro'
            });
            return;
          }
        }

        inspectAndRecordProbes(db, req, currentUser.id, {
          title: body.title,
          subtitle: body.subtitle,
          client_name: body.client_name,
          client_company: body.client_company,
          payment_instructions: body.payment_instructions
        });

        const title = sanitizePlainText(body.title, 160);
        const sellerName = sanitizePlainText(body.seller_name || currentUser.name, 80);
        const sellerCompany = sanitizePlainText(body.seller_company || currentUser.company || 'Mihenk Partner', 100);
        const deliverables = Array.isArray(body.deliverables) ? body.deliverables : [];

        if (!title || !sellerName || !sellerCompany || deliverables.length === 0 || deliverables.length > 25) {
          sendError(req, res, 400, 'validation_error', 'Başlık, satıcı bilgisi ve 1-25 arası modül zorunludur.', corsHeaders);
          return;
        }

        const cleanDeliverables = deliverables.map((d, idx) => {
          inspectAndRecordProbes(db, req, currentUser.id, { deliverableTitle: d.title, deliverableDesc: d.description });
          return {
            id: String(d.id || `mod_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40),
            title: sanitizePlainText(d.title || `Modül ${idx + 1}`, 140),
            description: sanitizePlainText(d.description, 400),
            price: Math.min(100_000_000, Math.max(0, Math.round(Number(d.price || 0)))),
            days: Math.min(3650, Math.max(1, Math.round(Number(d.days || 1)))),
            required: Boolean(d.required)
          };
        });

        if (!cleanDeliverables.some((d) => d.required)) {
          cleanDeliverables[0].required = true;
        }

        let slug = slugify(body.slug || title);
        while (getDealBySlug(db, slug)) {
          slug = slugify(title);
        }

        const defaultSpeedTiers = [
          { id: 'flexible', label_tr: 'Esnek Takvim (%8 Avantaj)', label_en: 'Flexible Timeline (8% Value)', multiplier: 0.92, daysFactor: 1.35 },
          { id: 'standard', label_tr: 'Standart Sprint', label_en: 'Standard Sprint', multiplier: 1.0, daysFactor: 1.0 },
          { id: 'rush', label_tr: 'Ekspres Öncelik (+%22)', label_en: 'Express Priority (+22%)', multiplier: 1.22, daysFactor: 0.6 }
        ];
        const defaultPaymentPlans = [
          { id: 'upfront', label_tr: 'Tam Peşin (%5 İndirim)', label_en: '100% Upfront (5% Off)', adjustmentPercent: -5, splits: [100] },
          { id: 'split50', label_tr: '%50 Başlangıç / %50 Teslim', label_en: '50% Kickoff / 50% Delivery', adjustmentPercent: 0, splits: [50, 50] },
          { id: 'installments3', label_tr: '3 Fazlı Ödeme (+%4 Vade)', label_en: '3-Milestone Plan (+4% Fee)', adjustmentPercent: 4, splits: [40, 30, 30] }
        ];

        const guardrailAllowed = currentUser.plan !== 'free';
        const created = createDealRecord(db, {
          owner_user_id: currentUser.id,
          slug,
          title,
          subtitle: sanitizePlainText(body.subtitle, 300),
          seller_name: sellerName,
          seller_company: sellerCompany,
          seller_email: String(body.seller_email || currentUser.email || '').trim().slice(0, 120),
          payment_instructions: sanitizePlainText(body.payment_instructions, 300),
          client_name: sanitizePlainText(body.client_name, 80),
          client_company: sanitizePlainText(body.client_company, 100),
          currency: ['TRY', 'USD', 'EUR'].includes(body.currency) ? body.currency : 'TRY',
          min_margin_floor: Math.min(100_000_000, Math.max(0, Math.round(Number(body.min_margin_floor || 0)))),
          deliverables: cleanDeliverables,
          speed_tiers: Array.isArray(body.speed_tiers) && body.speed_tiers.length ? body.speed_tiers : defaultSpeedTiers,
          payment_plans: Array.isArray(body.payment_plans) && body.payment_plans.length ? body.payment_plans : defaultPaymentPlans,
          guardrails: {
            enabled: guardrailAllowed ? Boolean(body.guardrails?.enabled ?? true) : false,
            onExitIntent: Boolean(body.guardrails?.onExitIntent ?? true),
            minToggleFlips: Math.min(20, Math.max(1, Number(body.guardrails?.minToggleFlips ?? 3))),
            minHesitationSeconds: Math.min(600, Math.max(5, Number(body.guardrails?.minHesitationSeconds ?? 45))),
            discountPercent: Math.min(20, Math.max(0, Number(body.guardrails?.discountPercent ?? 6))),
            waivePaymentFee: Boolean(body.guardrails?.waivePaymentFee ?? true),
            fixedCredit: Math.min(1_000_000, Math.max(0, Number(body.guardrails?.fixedCredit ?? 0))),
            title_tr: sanitizePlainText(body.guardrails?.title_tr || '24 Saatlik Hızlı Karar Ayrıcalığı Açıldı', 120),
            title_en: sanitizePlainText(body.guardrails?.title_en || '24h Fast-Decision Privilege Unlocked', 120),
            bonusLabel_tr: sanitizePlainText(body.guardrails?.bonusLabel_tr || '', 120),
            bonusLabel_en: sanitizePlainText(body.guardrails?.bonusLabel_en || '', 120)
          },
          internal_notes: sanitizePlainText(body.internal_notes, 500),
          status: 'live'
        });

        const enriched = enrichDealForSeller(db, created);
        broadcastSse('deal_created', { id: created.id, slug: created.slug, title: created.title });
        sendJson(req, res, 201, { deal: enriched }, corsHeaders);
        return;
      }

      // Seller Deal X-Ray or Delete (Authenticated + Ownership + CSRF on DELETE)
      const dealActionMatch = pathname.match(/^\/api\/deals\/([^/]+)(?:\/(xray))?$/);
      if (dealActionMatch) {
        if (!currentUser) {
          sendError(req, res, 401, 'unauthorized', 'Giriş yapmalısınız.', corsHeaders);
          return;
        }
        const dealId = dealActionMatch[1];
        const subAction = dealActionMatch[2];
        const deal = getDealById(db, dealId);
        if (!deal) {
          sendError(req, res, 404, 'not_found', 'Deal not found.', corsHeaders);
          return;
        }
        if (deal.owner_user_id !== currentUser.id && currentUser.role !== 'owner') {
          logSecurityEvent(db, { severity: 'high', eventType: 'idor_attempt', ip, userAgent: ua, userId: currentUser.id, path: pathname, details: { dealId } });
          sendError(req, res, 403, 'forbidden', 'Bu teklife erişim yetkiniz yok.', corsHeaders);
          return;
        }

        if (method === 'GET' && subAction === 'xray') {
          const events = getTelemetryForDeal(db, deal.id);
          const telemetry = analyzeDealTelemetry(deal, events);
          const pricingRange = computeDealPriceRange(deal);
          const seal = getLatestSealForDeal(db, deal.id);
          sendJson(req, res, 200, { deal, telemetry, pricingRange, events, seal }, corsHeaders);
          return;
        }

        if (method === 'DELETE' && !subAction) {
          if (!ensureCsrfOrReject()) return;
          deleteDealById(db, dealId);
          broadcastSse('deal_deleted', { id: dealId });
          sendJson(req, res, 200, { ok: true }, corsHeaders);
          return;
        }
      }

      // Public Buyer Deal Room Endpoints (No Login Required; Protected by Rate Limits & Input Shield)
      const publicMatch = pathname.match(/^\/api\/public\/deals\/([^/]+)(?:\/(price|telemetry|seal))?$/);
      if (publicMatch) {
        const slug = publicMatch[1];
        const action = publicMatch[2];
        const deal = getDealBySlug(db, slug);
        if (!deal) {
          sendError(req, res, 404, 'not_found', 'Deal room not found.', corsHeaders);
          return;
        }

        if (method === 'GET' && !action) {
          const defaultSelection = {
            selectedIds: deal.deliverables.map((d) => d.id),
            speedTierId: 'standard',
            paymentPlanId: 'split50'
          };
          const pricing = sanitizePricingForBuyer(calculateDealPricing(deal, defaultSelection, deal.unlocked_offer));
          const latestSeal = getLatestSealForDeal(db, deal.id);
          let sealSummary = null;
          if (latestSeal) {
            sealSummary = {
              sealId: latestSeal.seal_id,
              sha256Hash: latestSeal.sha256_hash,
              sealedAt: latestSeal.sealed_at,
              buyerName: latestSeal.buyer_name,
              buyerCompany: latestSeal.buyer_company,
              finalTotal: Number(latestSeal.final_total),
              currency: latestSeal.currency,
              payload: JSON.parse(latestSeal.canonical_payload_json)
            };
          }
          sendJson(req, res, 200, {
            deal: sanitizeDealForBuyer(deal),
            pricing,
            seal: sealSummary
          }, corsHeaders);
          return;
        }

        if (method === 'POST' && action === 'price') {
          const body = await readJsonBody(req, 32 * 1024);
          const pricing = calculateDealPricing(deal, {
            selectedIds: body.selectedIds,
            speedTierId: body.speedTierId,
            paymentPlanId: body.paymentPlanId
          }, deal.unlocked_offer);
          sendJson(req, res, 200, {
            pricing: sanitizePricingForBuyer(pricing),
            unlockedOffer: deal.unlocked_offer || null
          }, corsHeaders);
          return;
        }

        if (method === 'POST' && action === 'telemetry') {
          const telLim = rateLimiter.checkLimit(`tel:${ip}`, 90, 60_000);
          if (!telLim.allowed) {
            sendError(req, res, 429, 'rate_limited', 'Telemetry rate limit exceeded.', corsHeaders);
            return;
          }
          const body = await readJsonBody(req, 16 * 1024);
          const allowedTypes = new Set(['view', 'dwell', 'toggle', 'speed_change', 'plan_change', 'exit_intent']);
          const eventType = String(body.eventType || 'dwell');
          if (!allowedTypes.has(eventType)) {
            sendError(req, res, 400, 'invalid_event', 'Unsupported telemetry eventType.', corsHeaders);
            return;
          }

          insertTelemetryEvent(db, {
            dealId: deal.id,
            eventType,
            section: sanitizePlainText(body.section || 'summary', 32),
            dwellMs: Math.min(3600_000, Math.max(0, Number(body.dwellMs || 0))),
            payload: body.payload && typeof body.payload === 'object' ? body.payload : {}
          });

          let updatedDeal = deal;
          if (deal.status === 'live') {
            updatedDeal = updateDealOfferAndStatus(db, deal.id, { status: 'negotiating' });
          }

          const allEvents = getTelemetryForDeal(db, deal.id);
          const newlyUnlocked = evaluateGuardrail(updatedDeal, allEvents, updatedDeal.unlocked_offer);
          if (newlyUnlocked) {
            updatedDeal = updateDealOfferAndStatus(db, deal.id, { unlockedOffer: newlyUnlocked });
            insertTelemetryEvent(db, {
              dealId: deal.id,
              eventType: 'offer_unlocked',
              section: 'summary',
              dwellMs: 0,
              payload: { offerId: newlyUnlocked.id, triggerReason: newlyUnlocked.triggerReason }
            });
            broadcastSse('offer_unlocked', {
              dealId: deal.id,
              slug: deal.slug,
              dealTitle: deal.title,
              offer: newlyUnlocked
            });
          }

          const telemetry = analyzeDealTelemetry(updatedDeal, getTelemetryForDeal(db, deal.id));
          broadcastSse('telemetry', {
            dealId: deal.id,
            slug: deal.slug,
            dealTitle: deal.title,
            eventType,
            section: sanitizePlainText(body.section || 'summary', 32),
            closeProbability: telemetry.closeProbability,
            hesitationScore: telemetry.hesitationScore
          });

          sendJson(req, res, 200, {
            ok: true,
            unlockedOffer: updatedDeal.unlocked_offer || null
          }, corsHeaders);
          return;
        }

        if (method === 'POST' && action === 'seal') {
          const sealLim = rateLimiter.checkLimit(`seal:${ip}`, 15, 15 * 60_000);
          if (!sealLim.allowed) {
            logSecurityEvent(db, { severity: 'medium', eventType: 'seal_rate_limited', ip, userAgent: ua, path: pathname });
            sendError(req, res, 429, 'rate_limited', 'Çok fazla mühürleme isteği.', corsHeaders);
            return;
          }

          if (deal.status === 'sealed') {
            const existing = getLatestSealForDeal(db, deal.id);
            sendError(req, res, 409, 'already_sealed', 'This deal room has already been cryptographically sealed.', corsHeaders, {
              sealId: existing?.seal_id || null
            });
            return;
          }

          const body = await readJsonBody(req, 64 * 1024);
          inspectAndRecordProbes(db, req, '', {
            buyerName: body.buyer?.name,
            buyerEmail: body.buyer?.email,
            buyerCompany: body.buyer?.company,
            buyerNote: body.buyer?.note
          });

          const buyerName = sanitizePlainText(body.buyer?.name, 80);
          const buyerEmail = String(body.buyer?.email || '').trim().toLowerCase();
          const buyerCompany = sanitizePlainText(body.buyer?.company, 100);
          const buyerNote = sanitizePlainText(body.buyer?.note, 500);

          if (!buyerName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) {
            sendError(req, res, 400, 'validation_error', 'Mühürleme için geçerli ad soyad ve e-posta zorunludur.', corsHeaders);
            return;
          }

          const selection = body.selection || {};
          const pricing = calculateDealPricing(deal, selection, deal.unlocked_offer);
          const seal = createCryptographicSeal(deal, selection, pricing, {
            name: buyerName,
            email: buyerEmail,
            company: buyerCompany,
            note: buyerNote
          });

          const savedSeal = insertSealRecord(db, {
            sealId: seal.sealId,
            dealId: deal.id,
            canonicalJson: seal.canonicalJson,
            sha256Hash: seal.sha256Hash,
            buyerInfo: { name: buyerName, email: buyerEmail, company: buyerCompany, note: buyerNote },
            finalTotal: pricing.finalTotal,
            currency: pricing.currency,
            sealedAt: seal.sealedAt
          });

          updateDealOfferAndStatus(db, deal.id, { status: 'sealed' });
          insertTelemetryEvent(db, {
            dealId: deal.id,
            eventType: 'seal',
            section: 'summary',
            dwellMs: 0,
            payload: { sealId: seal.sealId, finalTotal: pricing.finalTotal }
          });

          broadcastSse('deal_sealed', {
            dealId: deal.id,
            slug: deal.slug,
            dealTitle: deal.title,
            sealId: seal.sealId,
            finalTotal: pricing.finalTotal,
            currency: pricing.currency,
            buyerName
          });

          sendJson(req, res, 201, {
            seal: {
              sealId: savedSeal.seal_id,
              sha256Hash: savedSeal.sha256_hash,
              sealedAt: savedSeal.sealed_at,
              finalTotal: Number(savedSeal.final_total),
              currency: savedSeal.currency,
              payload: seal.canonicalPayload,
              canonicalJson: seal.canonicalJson
            },
            verification: { valid: true, reason: 'verified' }
          }, corsHeaders);
          return;
        }
      }

      // Raw Tamper Verification Endpoint
      if (method === 'POST' && pathname === '/api/verify/raw') {
        const body = await readJsonBody(req, 128 * 1024);
        const verification = verifyRawPayload(body.payload, body.expectedHash);
        sendJson(req, res, 200, { verification }, corsHeaders);
        return;
      }

      // Public Seal Verifier
      const verifyMatch = pathname.match(/^\/api\/verify\/([^/]+)$/);
      if (method === 'GET' && verifyMatch) {
        const sealId = verifyMatch[1].trim().toUpperCase();
        const sealRow = getSealById(db, sealId);
        if (!sealRow) {
          sendError(req, res, 404, 'seal_not_found', 'Cryptographic seal ID not found.', corsHeaders);
          return;
        }
        const updatedSeal = incrementSealVerification(db, sealId);
        const verification = verifyCryptographicSeal(updatedSeal);
        const payload = JSON.parse(updatedSeal.canonical_payload_json);

        sendJson(req, res, 200, {
          seal: {
            sealId: updatedSeal.seal_id,
            dealId: updatedSeal.deal_id,
            sha256Hash: updatedSeal.sha256_hash,
            sealedAt: updatedSeal.sealed_at,
            verifiedCount: Number(updatedSeal.verified_count),
            finalTotal: Number(updatedSeal.final_total),
            currency: updatedSeal.currency,
            buyerName: updatedSeal.buyer_name,
            buyerEmail: updatedSeal.buyer_email,
            buyerCompany: updatedSeal.buyer_company,
            buyerNote: updatedSeal.buyer_note,
            canonicalJson: updatedSeal.canonical_payload_json,
            payload
          },
          verification
        }, corsHeaders);
        return;
      }

      // Public Compliance & Communication Endpoints: Contact, Newsletter, Unsubscribe, Copyright/Content Reports
      if (method === 'POST' && pathname === '/api/contact') {
        const body = await readJsonBody(req, 32 * 1024);
        const name = sanitizePlainText(body.name || '', 120);
        const email = String(body.email || '').trim().toLowerCase();
        const company = sanitizePlainText(body.company || '', 120);
        const topic = sanitizePlainText(body.topic || 'genel', 60);
        const message = sanitizePlainText(body.message || '', 2000);
        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 5) {
          sendError(req, res, 400, 'validation_error', 'Ad soyad, geçerli e-posta ve en az 5 karakter mesaj zorunludur.', corsHeaders);
          return;
        }
        if (body.kvkkAccepted !== true) {
          sendError(req, res, 400, 'kvkk_required', 'KVKK aydınlatma onayı gereklidir.', corsHeaders);
          return;
        }
        inspectAndRecordProbes(db, req, currentUser?.id, { name, company, message });
        const saved = createContactMessage(db, { name, email, company, topic, message, kvkkAccepted: true, ip });
        broadcastSse('admin_alert', { kind: 'contact', id: saved.id, from: email, topic });
        sendJson(req, res, 201, { ok: true, id: saved.id, message: 'Mesajınız alındı. En kısa sürede dönüş yapılacaktır.' }, corsHeaders);
        return;
      }

      if (method === 'POST' && pathname === '/api/newsletter/subscribe') {
        const body = await readJsonBody(req, 16 * 1024);
        const email = String(body.email || '').trim().toLowerCase();
        const name = sanitizePlainText(body.name || '', 100);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          sendError(req, res, 400, 'invalid_email', 'Geçerli bir e-posta adresi girin.', corsHeaders);
          return;
        }
        if (body.kvkkAccepted !== true) {
          sendError(req, res, 400, 'kvkk_required', 'Bülten ve KVKK aydınlatma onayı gereklidir.', corsHeaders);
          return;
        }
        const sub = subscribeNewsletter(db, { email, name, kvkkAccepted: true });
        const origin = getPublicOrigin(req);
        const unsubscribeUrl = `${origin}/unsubscribe/${encodeURIComponent(sub.unsubscribe_token)}`;
        sendJson(req, res, 201, {
          ok: true,
          subscriberId: sub.id,
          email: sub.email,
          unsubscribeUrl,
          senderAddress: 'Tayfun Kaya — Mihenk Digital Labs, Levent Mah. Büyükdere Cad. No:185, Şişli / İstanbul, Türkiye · tayfun@mihenklabs.io'
        }, corsHeaders);
        return;
      }

      const unsubMatch = pathname.match(/^\/api\/unsubscribe\/([^/]+)$/);
      if ((method === 'GET' || method === 'POST') && (unsubMatch || pathname === '/api/unsubscribe')) {
        let token = unsubMatch ? unsubMatch[1] : '';
        if (!token && method === 'POST') {
          const body = await readJsonBody(req, 8 * 1024);
          token = String(body.token || '').trim();
        }
        const unsub = unsubscribeNewsletterByToken(db, token);
        if (!unsub) {
          sendError(req, res, 404, 'token_not_found', 'Abonelik çıkış bağlantısı geçersiz veya bulunamadı.', corsHeaders);
          return;
        }
        sendJson(req, res, 200, {
          ok: true,
          email: unsub.email,
          status: unsub.status,
          unsubscribedAt: unsub.unsubscribed_at,
          senderAddress: 'Tayfun Kaya — Mihenk Digital Labs, Levent Mah. Büyükdere Cad. No:185, Şişli / İstanbul, Türkiye'
        }, corsHeaders);
        return;
      }

      if (method === 'POST' && pathname === '/api/reports') {
        const body = await readJsonBody(req, 32 * 1024);
        const reportType = ['copyright', 'user_content', 'media_upload'].includes(body.reportType) ? body.reportType : 'copyright';
        const targetUrl = sanitizePlainText(body.targetUrl || '', 300);
        const targetDealSlug = sanitizePlainText(body.targetDealSlug || '', 120);
        const mediaFilename = sanitizePlainText(body.mediaFilename || '', 180);
        const reporterName = sanitizePlainText(body.reporterName || '', 120);
        const reporterEmail = String(body.reporterEmail || '').trim().toLowerCase();
        const reason = sanitizePlainText(body.reason || '', 2000);
        if (!reporterName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail) || reason.length < 5) {
          sendError(req, res, 400, 'validation_error', 'Bildiren adı, geçerli e-posta ve açıklama zorunludur.', corsHeaders);
          return;
        }
        inspectAndRecordProbes(db, req, currentUser?.id, { targetUrl, reason, mediaFilename });
        const saved = createContentReport(db, {
          reportType,
          targetUrl,
          targetDealSlug,
          mediaFilename,
          reporterName,
          reporterEmail,
          reason
        });
        logSecurityEvent(db, {
          severity: 'medium',
          eventType: 'content_or_copyright_report',
          ip,
          userAgent: ua,
          userId: currentUser?.id || '',
          path: pathname,
          details: { reportId: saved.id, reportType, targetDealSlug, mediaFilename }
        });
        broadcastSse('admin_alert', {
          kind: 'report',
          id: saved.id,
          reportType,
          targetDealSlug,
          mediaFilename,
          reporterEmail
        });
        sendJson(req, res, 201, {
          ok: true,
          reportId: saved.id,
          status: saved.status,
          message: 'Bildiriminiz kaydedildi ve platform yöneticisine anlık bildirim gönderildi.'
        }, corsHeaders);
        return;
      }

      // SEO: robots.txt, sitemap.xml, llms.txt, favicon, og-image
      if (method === 'GET' && pathname === '/llms.txt') {
        const origin = getPublicOrigin(req);
        const txt = [
          '# MIHENK — Canlı Teklif Odası, Tereddüt Radarı ve SHA-256 Anlaşma Motoru',
          '',
          '> B2B hizmet sağlayıcıları, ajanslar ve danışmanlar için statik PDF teklifleri canlı anlaşma odalarına dönüştüren, alıcı tereddütlerini ölçen ve mutabakatı SHA-256 ile mühürleyen web platformu.',
          '',
          '## Temel Sayfalar',
          `- Ana Sayfa: ${origin}/`,
          `- Canlı Demo Odası: ${origin}/deal/ai-ticaret-buyume-2026?demo=1`,
          `- SHA-256 Mühür Doğrulama Laboratuvarı: ${origin}/verify`,
          `- SaaS Gelir & Büyüme Simülatörü: ${origin}/business`,
          `- Sık Sorulan Sorular (SSS): ${origin}/faq`,
          `- İletişim & Bülten: ${origin}/contact`,
          '',
          '## Yasal, Gizlilik ve Telif Hakları',
          `- Gizlilik Politikası ve KVKK Aydınlatma Metni: ${origin}/privacy`,
          `- Kullanım Şartları, Mesafeli Satış ve Abonelik Koşulları: ${origin}/terms`,
          `- Telif Hakkı (5846 FSEK) ve İçerik Bildirim Merkezi: ${origin}/report`,
          '',
          '## Teknik & Gizlilik Özellikleri',
          '- Yurt dışı font sunucusu kullanılmaz; sıfır IP sızıntısı ile yerel yazı tipi sunulur.',
          '- Analitik çerezler yalnızca kullanıcı açık onayı ile etkinleştirilir.',
          '- Tüm fiyatlar ve yenileme koşulları 6502 sayılı TKHK uyarınca KDV dahil şeffaf biçimde sunulur.',
          `- Site Haritası: ${origin}/sitemap.xml`,
          ''
        ].join('\n');
        sendCompressed(req, res, 200, 'text/plain; charset=utf-8', txt, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=3600'
        });
        return;
      }

      if (method === 'GET' && pathname === '/robots.txt') {
        const origin = getPublicOrigin(req);
        const txt = [
          'User-agent: *',
          'Allow: /',
          'Disallow: /admin',
          'Disallow: /api/',
          'Disallow: /login',
          'Disallow: /reset-password',
          'Disallow: /unsubscribe',
          `Sitemap: ${origin}/sitemap.xml`,
          ''
        ].join('\n');
        sendCompressed(req, res, 200, 'text/plain; charset=utf-8', txt, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=3600'
        });
        return;
      }

      if (method === 'GET' && pathname === '/sitemap.xml') {
        const origin = getPublicOrigin(req);
        const today = new Date().toISOString().slice(0, 10);
        const staticUrls = [
          { loc: `${origin}/`, changefreq: 'daily', priority: '1.0', lastmod: today },
          { loc: `${origin}/landing`, changefreq: 'weekly', priority: '0.9', lastmod: today },
          { loc: `${origin}/business`, changefreq: 'weekly', priority: '0.8', lastmod: today },
          { loc: `${origin}/verify`, changefreq: 'weekly', priority: '0.8', lastmod: today },
          { loc: `${origin}/faq`, changefreq: 'weekly', priority: '0.8', lastmod: today },
          { loc: `${origin}/contact`, changefreq: 'monthly', priority: '0.7', lastmod: today },
          { loc: `${origin}/register`, changefreq: 'monthly', priority: '0.7', lastmod: today },
          { loc: `${origin}/privacy`, changefreq: 'monthly', priority: '0.6', lastmod: today },
          { loc: `${origin}/terms`, changefreq: 'monthly', priority: '0.6', lastmod: today },
          { loc: `${origin}/report`, changefreq: 'monthly', priority: '0.5', lastmod: today }
        ];
        const publicDeals = listDeals(db).slice(0, 20).map((d) => ({
          loc: `${origin}/deal/${encodeURIComponent(d.slug)}`,
          changefreq: 'weekly',
          priority: '0.6',
          lastmod: String(d.updated_at || today).slice(0, 10)
        }));
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
          [...staticUrls, ...publicDeals].map((u) =>
            `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
          ).join('\n')
        }\n</urlset>\n`;
        sendCompressed(req, res, 200, 'application/xml; charset=utf-8', xml, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=1800'
        });
        return;
      }

      if (method === 'GET' && (pathname === '/favicon.ico' || pathname === '/assets/favicon.svg')) {
        sendCompressed(req, res, 200, 'image/svg+xml', FAVICON_SVG, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=86400'
        });
        return;
      }

      if (method === 'GET' && pathname === '/assets/og-image.svg') {
        sendCompressed(req, res, 200, 'image/svg+xml', OG_IMAGE_SVG, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=86400'
        });
        return;
      }

      // Static Assets (public/ only, symlink/path-traversal safe)
      if (method === 'GET' && pathname.startsWith('/assets/')) {
        const rel = pathname.slice('/assets/'.length);
        const safePath = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
        const filePath = path.join(PUBLIC_DIR, safePath);
        if (!filePath.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          sendError(req, res, 404, 'not_found', 'Asset not found.', corsHeaders);
          return;
        }
        const ext = path.extname(filePath);
        const buf = fs.readFileSync(filePath);
        sendCompressed(req, res, 200, MIME_TYPES[ext] || 'application/octet-stream', buf, {
          ...getSecurityHeaders(req, config),
          ...corsHeaders,
          'Cache-Control': 'public, max-age=3600'
        });
        return;
      }

      // Unknown API routes
      if (pathname.startsWith('/api/')) {
        sendError(req, res, 404, 'not_found', 'API route not found.', corsHeaders);
        return;
      }

      // SPA HTML Fallback with Per-Page SEO Metadata, Verification Tags & Real HTTP 404
      if (method === 'GET') {
        const settings = getEffectivePublicSettings(db);
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const { headHtml, isNotFound } = buildSeoMetadata(db, req, pathname, settings);
        const html = template.replace('<!--MIHENK_HEAD_META-->', headHtml);
        sendCompressed(req, res, isNotFound ? 404 : 200, 'text/html; charset=utf-8', html, {
          ...getSecurityHeaders(req, config, { gaMeasurementId: settings.ga_measurement_id }),
          ...corsHeaders,
          'Cache-Control': 'no-cache'
        });
        return;
      }

      sendError(req, res, 405, 'method_not_allowed', 'Method not allowed.', corsHeaders);
    } catch (err) {
      const status = err.statusCode || 500;
      const code = status === 413 ? 'payload_too_large' : status === 415 ? 'unsupported_media_type' : 'server_error';
      if (status >= 500) {
        logSecurityEvent(db, { severity: 'medium', eventType: 'server_exception', ip, userAgent: ua, path: req.url || '' });
      }
      sendError(req, res, status, code, err.message || 'Internal server error.', corsHeaders);
    }
  });

  function close() {
    clearInterval(heartbeatTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    return new Promise((resolve) => {
      server.close(() => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      });
    });
  }

  return { server, db, close, config };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 3737);
  const host = process.env.HOST || (process.env.PORT || process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const { server } = createMihenkServer();
  server.listen(port, host, () => {
    console.log(`MIHENK Deal Engine running at http://${host}:${port}`);
  });
}
