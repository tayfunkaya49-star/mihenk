import fs from 'node:fs';
import crypto from 'node:crypto';

export function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateStrongPassword(length = 20) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*_-';
  const all = upper + lower + digits + special;
  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    special[crypto.randomInt(special.length)]
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function validateEnvironment(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const isProd = env.NODE_ENV === 'production';
  const enforceHttps = env.ENFORCE_HTTPS === 'true' || (isProd && env.ENFORCE_HTTPS !== 'false');

  if (env.PORT !== undefined) {
    const p = Number(env.PORT);
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      throw new Error('Invalid PORT environment variable.');
    }
  }

  for (const urlKey of ['PRO_CHECKOUT_URL', 'AGENCY_CHECKOUT_URL']) {
    if (env[urlKey]) {
      const check = validateSafeHttpsUrl(env[urlKey]);
      if (!check.ok) {
        throw new Error(`Invalid ${urlKey}: ${check.message}`);
      }
    }
  }

  const allowedOrigins = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (env.APP_ORIGIN) {
    allowedOrigins.push(env.APP_ORIGIN.trim());
  }

  const adminAllowedIps = String(env.ADMIN_ALLOWED_IPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    isProd,
    enforceHttps,
    debugMode: false,
    allowedOrigins: new Set(allowedOrigins),
    adminAllowedIps: new Set(adminAllowedIps),
    webhookSecret: String(env.BILLING_WEBHOOK_SECRET || '').trim()
  };
}

export function validatePasswordStrength(password) {
  const pwd = String(password || '');
  if (pwd.length < 10) {
    return { ok: false, message: 'Şifre en az 10 karakter olmalıdır.' };
  }
  if (!/[A-Z]/.test(pwd) || !/[a-z]/.test(pwd) || !/[0-9]/.test(pwd)) {
    return { ok: false, message: 'Şifre en az 1 büyük harf, 1 küçük harf ve 1 rakam içermelidir.' };
  }
  return { ok: true };
}

const SUSPICIOUS_PATTERNS = [
  { name: 'script_tag', re: /<\s*\/?\s*script\b/i },
  { name: 'javascript_uri', re: /javascript\s*:/i },
  { name: 'vbscript_uri', re: /vbscript\s*:/i },
  { name: 'data_html_uri', re: /data\s*:\s*text\/html/i },
  { name: 'event_handler', re: /\bon(?:error|load|click|mouseover|mouseenter|focus|blur|input|submit)\s*=/i },
  { name: 'html_embed', re: /<\s*(?:iframe|object|embed|svg|img\s+[^>]*onerror)/i },
  { name: 'sqli_union', re: /\bunion\s+(?:all\s+)?select\b/i },
  { name: 'sqli_tautology', re: /'\s*or\s+['"]?1['"]?\s*=\s*['"]?1/i },
  { name: 'sqli_drop', re: /;\s*(?:drop|delete|alter|truncate)\s+(?:table|database)\b/i }
];

export function detectSuspiciousInput(input) {
  const str = String(input ?? '');
  if (!str) return null;
  for (const p of SUSPICIOUS_PATTERNS) {
    if (p.re.test(str)) {
      return p.name;
    }
  }
  return null;
}

export function sanitizePlainText(input, maxLen = 500) {
  let str = String(input ?? '');
  // Strip null bytes & dangerous control chars while keeping tabs/newlines
  str = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  // Strip HTML/XML angle-bracket tags
  str = str.replace(/<[^>]*>/g, '');
  // Neutralize inline URI schemes and event handlers
  str = str.replace(/(?:javascript|vbscript)\s*:/gi, '[blocked]:');
  str = str.replace(/\bon([a-z]+)\s*=/gi, 'on_$1=');
  return str.trim().slice(0, maxLen);
}

export function validateSafeHttpsUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, value: '' };
  if (/[\s\u0000-\u001F]/.test(trimmed)) {
    return { ok: false, message: 'URL geçersiz karakter içeriyor.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, message: 'Yalnızca HTTPS (https://) bağlantıları kabul edilir.' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, message: 'Geçersiz URL biçimi.' };
  }
}

export function validateVerificationToken(rawVal) {
  const v = String(rawVal || '').trim();
  if (!v) return { ok: true, value: '' };
  if (!/^[a-zA-Z0-9._-]{8,128}$/.test(v)) {
    return { ok: false, message: 'Doğrulama kodu yalnızca harf, rakam, ., _, - içerebilir (8-128 karakter).' };
  }
  return { ok: true, value: v };
}

export function validateGaMeasurementId(rawVal) {
  const v = String(rawVal || '').trim().toUpperCase();
  if (!v) return { ok: true, value: '' };
  if (!/^G-[A-Z0-9]{6,20}$/.test(v)) {
    return { ok: false, message: 'Geçerli bir Google Analytics 4 Ölçüm Kimliği girin (Örn: G-XXXXXXXXXX).' };
  }
  return { ok: true, value: v };
}

export function validateUploadFile({ filename, mimeType, sizeBytes, buffer }) {
  const MAX_BYTES = 2 * 1024 * 1024;
  const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'application/pdf']);

  const name = String(filename || '').trim();
  if (!name || name.includes('..') || !/^[a-zA-Z0-9._-]{1,120}$/.test(name)) {
    return { ok: false, reason: 'invalid_filename' };
  }
  if (!ALLOWED_MIME.has(String(mimeType || '').toLowerCase())) {
    return { ok: false, reason: 'unsupported_mime_type' };
  }
  const actualSize = buffer ? buffer.length : Number(sizeBytes || 0);
  if (!Number.isFinite(actualSize) || actualSize <= 0 || actualSize > MAX_BYTES) {
    return { ok: false, reason: 'file_too_large' };
  }
  if (buffer && buffer.length >= 4) {
    const hex = buffer.subarray(0, 4).toString('hex').toLowerCase();
    const mime = String(mimeType).toLowerCase();
    if (mime === 'image/png' && hex !== '89504e47') {
      return { ok: false, reason: 'magic_bytes_mismatch' };
    }
    if (mime === 'image/jpeg' && !hex.startsWith('ffd8ff')) {
      return { ok: false, reason: 'magic_bytes_mismatch' };
    }
    if (mime === 'application/pdf' && hex !== '25504446') {
      return { ok: false, reason: 'magic_bytes_mismatch' };
    }
  }
  return { ok: true };
}

export function getClientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return cf.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function isLocalhostHost(hostHeader) {
  const host = String(hostHeader || '').split(':')[0].toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
}

export function isRequestHttps(req) {
  if (req.socket?.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function getSecurityHeaders(req, config, extra = {}) {
  const hasGa = Boolean(extra?.gaMeasurementId && /^G-[A-Z0-9]{6,20}$/.test(extra.gaMeasurementId));
  const scriptSrc = hasGa ? "script-src 'self' https://www.googletagmanager.com" : "script-src 'self'";
  const connectSrc = hasGa
    ? "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com"
    : "connect-src 'self'";

  const headers = {
    'Content-Security-Policy': [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://www.google-analytics.com",
      connectSrc,
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-XSS-Protection': '0'
  };

  if (isRequestHttps(req) || (config?.isProd && !isLocalhostHost(req.headers.host))) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

export function checkCors(req, config) {
  const origin = req.headers.origin;
  if (!origin) {
    return { allowed: true, headers: {} };
  }

  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return { allowed: false, headers: { Vary: 'Origin' } };
  }

  const reqHost = String(req.headers.host || '').toLowerCase();
  const isSameHost = originHost && reqHost && originHost === reqHost;
  const isAllowlisted = config?.allowedOrigins?.has(origin);

  if (isSameHost || isAllowlisted) {
    return {
      allowed: true,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token',
        Vary: 'Origin'
      }
    };
  }

  return { allowed: false, headers: { Vary: 'Origin' } };
}

export function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCsrf(req, cookies, config) {
  const cookieToken = cookies?.mihenk_csrf || '';
  const headerToken = req.headers['x-csrf-token'] || '';
  if (cookieToken.length < 16 || !timingSafeEqualStr(cookieToken, headerToken)) {
    return false;
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(req.headers.host || '').toLowerCase();
      if (originHost !== reqHost && !config?.allowedOrigins?.has(origin)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function verifyWebhookHmac({ rawBody, signatureHex, timestampHeader, secret }) {
  if (!secret || secret.length < 16) {
    return { ok: false, reason: 'webhook_not_configured' };
  }
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) {
    return { ok: false, reason: 'missing_timestamp' };
  }
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (ageSec > 300) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const cleanSig = String(signatureHex || '').replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanSig)) {
    return { ok: false, reason: 'invalid_signature_format' };
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');

  const ok = timingSafeEqualStr(expected, cleanSig);
  return { ok, reason: ok ? 'verified' : 'signature_mismatch' };
}

export function createRateLimiter() {
  const buckets = new Map();
  const loginFailures = new Map();

  function checkLimit(bucketKey, maxHits, windowMs) {
    const now = Date.now();
    const cutoff = now - windowMs;
    let stamps = buckets.get(bucketKey);
    if (!stamps) {
      stamps = [];
      buckets.set(bucketKey, stamps);
    }
    while (stamps.length > 0 && stamps[0] <= cutoff) {
      stamps.shift();
    }
    if (stamps.length >= maxHits) {
      const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    stamps.push(now);
    return { allowed: true, remaining: maxHits - stamps.length, retryAfterSec: 0 };
  }

  function isAccountLocked(accountKey) {
    const rec = loginFailures.get(accountKey);
    if (!rec) return { locked: false, retryAfterSec: 0 };
    if (rec.lockedUntil && rec.lockedUntil > Date.now()) {
      return { locked: true, retryAfterSec: Math.ceil((rec.lockedUntil - Date.now()) / 1000) };
    }
    if (rec.lockedUntil && rec.lockedUntil <= Date.now()) {
      loginFailures.delete(accountKey);
    }
    return { locked: false, retryAfterSec: 0 };
  }

  function recordLoginFailure(accountKey) {
    const now = Date.now();
    const rec = loginFailures.get(accountKey) || { count: 0, firstAt: now, lockedUntil: 0 };
    if (now - rec.firstAt > 15 * 60_000) {
      rec.count = 0;
      rec.firstAt = now;
      rec.lockedUntil = 0;
    }
    rec.count += 1;
    if (rec.count >= 5) {
      rec.lockedUntil = now + 15 * 60_000;
    }
    loginFailures.set(accountKey, rec);
    return rec;
  }

  function clearLoginFailures(accountKey) {
    loginFailures.delete(accountKey);
  }

  return {
    checkLimit,
    isAccountLocked,
    recordLoginFailure,
    clearLoginFailures
  };
}
