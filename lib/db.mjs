import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { calculateDealPricing, createCryptographicSeal } from './engine.mjs';
import { sha256Hex, randomToken, generateStrongPassword } from './security.mjs';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

// Precomputed dummy hash to ensure constant-time login checks on unknown emails
export const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));

export function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      severity TEXT NOT NULL DEFAULT 'info',
      event_type TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL DEFAULT 'user_owner_demo',
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      seller_name TEXT NOT NULL,
      seller_company TEXT NOT NULL,
      seller_email TEXT NOT NULL DEFAULT '',
      payment_instructions TEXT NOT NULL DEFAULT '',
      client_name TEXT NOT NULL DEFAULT '',
      client_company TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'TRY',
      min_margin_floor REAL NOT NULL DEFAULT 0,
      deliverables_json TEXT NOT NULL,
      speed_tiers_json TEXT NOT NULL,
      payment_plans_json TEXT NOT NULL,
      guardrails_json TEXT NOT NULL,
      unlocked_offer_json TEXT,
      internal_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'live',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'summary',
      dwell_ms INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS seals (
      seal_id TEXT PRIMARY KEY,
      deal_id TEXT NOT NULL,
      canonical_payload_json TEXT NOT NULL,
      sha256_hash TEXT NOT NULL,
      buyer_name TEXT NOT NULL,
      buyer_email TEXT NOT NULL,
      buyer_company TEXT NOT NULL DEFAULT '',
      buyer_note TEXT NOT NULL DEFAULT '',
      final_total REAL NOT NULL,
      currency TEXT NOT NULL,
      sealed_at TEXT NOT NULL,
      verified_count INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL DEFAULT 'genel',
      message TEXT NOT NULL,
      kvkk_accepted INTEGER NOT NULL DEFAULT 1,
      ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      unsubscribe_token TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      kvkk_accepted INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      unsubscribed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      report_type TEXT NOT NULL DEFAULT 'copyright',
      target_url TEXT NOT NULL DEFAULT '',
      target_deal_slug TEXT NOT NULL DEFAULT '',
      media_filename TEXT NOT NULL DEFAULT '',
      reporter_name TEXT NOT NULL,
      reporter_email TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_deal_id ON telemetry_events(deal_id);
    CREATE INDEX IF NOT EXISTS idx_seals_deal_id ON seals(deal_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created_at ON security_audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_reports_status ON content_reports(status);
  `);

  // Safe migrations for existing databases
  const dealColumns = db.prepare('PRAGMA table_info(deals)').all();
  if (!dealColumns.some((c) => c.name === 'owner_user_id')) {
    db.exec(`ALTER TABLE deals ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT 'user_owner_demo';`);
  }
  if (!dealColumns.some((c) => c.name === 'media_url')) {
    db.exec(`ALTER TABLE deals ADD COLUMN media_url TEXT NOT NULL DEFAULT '';`);
  }
  if (!dealColumns.some((c) => c.name === 'media_alt')) {
    db.exec(`ALTER TABLE deals ADD COLUMN media_alt TEXT NOT NULL DEFAULT '';`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_deals_owner_user_id ON deals(owner_user_id);');

  const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all();
  if (!sessionColumns.some((c) => c.name === 'last_seen_at')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT '';`);
  }

  seedCommercialDefaults(db);
  seedDemoData(db);
  return db;
}

function seedCommercialDefaults(db) {
  const now = new Date().toISOString();
  const ownerEmail = String(process.env.ADMIN_EMAIL || 'tayfun@mihenklabs.io').trim().toLowerCase();
  const envPass = String(process.env.ADMIN_PASSWORD || '').trim();
  const effectivePass = envPass || generateStrongPassword(20);

  const existingOwner = db.prepare('SELECT * FROM users WHERE id = ? OR email = ?').get('user_owner_demo', ownerEmail);
  if (!existingOwner) {
    db.prepare(`
      INSERT INTO users (id, email, name, company, password_hash, role, plan, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'user_owner_demo',
      ownerEmail,
      'Tayfun Kaya',
      'Mihenk Digital Labs',
      hashPassword(effectivePass),
      'owner',
      'agency',
      now
    );
  } else if (verifyPassword('mihenk2026', existingOwner.password_hash) || (envPass && process.env.SYNC_ADMIN_PASSWORD === 'true')) {
    // Revoke compromised legacy default password & clear existing owner sessions
    db.prepare('UPDATE users SET password_hash = ?, email = ? WHERE id = ?')
      .run(hashPassword(effectivePass), ownerEmail, existingOwner.id);
    revokeAllUserSessions(db, existingOwner.id);
  }

  const defaults = {
    pro_price_try: '890',
    agency_price_try: '2990',
    pro_price_usd: '29',
    agency_price_usd: '99',
    pro_checkout_url: '',
    agency_checkout_url: '',
    owner_iban: '',
    support_whatsapp: '',
    google_site_verification: '',
    bing_site_verification: '',
    ga_measurement_id: ''
  };
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO site_settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);
  for (const [k, v] of Object.entries(defaults)) {
    stmt.run(k, v, now);
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    company: user.company,
    role: user.role,
    plan: user.plan,
    created_at: user.created_at
  };
}

export function createUser(db, { email, name, company = '', password, role = 'user', plan = 'free' }) {
  const now = new Date().toISOString();
  const id = `usr_${crypto.randomBytes(5).toString('hex')}`;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  db.prepare(`
    INSERT INTO users (id, email, name, company, password_hash, role, plan, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, normalizedEmail, String(name || '').trim(), String(company || '').trim(), hashPassword(password), role, plan, now);
  return findUserById(db, id);
}

export function findUserByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase()) || null;
}

export function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

export function updateUserPassword(db, userId, newPassword) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
}

export function updateUserPlan(db, userId, plan) {
  db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan, userId);
  return sanitizeUser(findUserById(db, userId));
}

export function listUsersWithStats(db) {
  return db.prepare(`
    SELECT u.id, u.email, u.name, u.company, u.role, u.plan, u.created_at,
           COUNT(DISTINCT d.id) AS deal_count,
           SUM(CASE WHEN d.status = 'sealed' THEN 1 ELSE 0 END) AS sealed_count
    FROM users u
    LEFT JOIN deals d ON d.owner_user_id = u.id
    GROUP BY u.id
    ORDER BY u.created_at DESC
  `).all().map((row) => ({
    ...row,
    deal_count: Number(row.deal_count || 0),
    sealed_count: Number(row.sealed_count || 0)
  }));
}

export function createSession(db, userId) {
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 86400_000).toISOString();
  const nowIso = now.toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at, last_seen_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, nowIso, nowIso);
  return rawToken;
}

export function getSessionUser(db, rawToken) {
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const row = db.prepare(`
    SELECT s.token, s.expires_at, s.last_seen_at, s.created_at AS session_created_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(tokenHash);
  if (!row) return null;

  const nowMs = Date.now();
  const absExp = Date.parse(row.expires_at);
  const lastSeen = Date.parse(row.last_seen_at || row.session_created_at);
  const idleExpired = Number.isFinite(lastSeen) && (nowMs - lastSeen > 24 * 3600_000);

  if (absExp <= nowMs || idleExpired) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash);
    return null;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token = ?').run(new Date(nowMs).toISOString(), tokenHash);
  return sanitizeUser(row);
}

export function deleteSession(db, rawToken) {
  if (!rawToken) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(sha256Hex(rawToken));
}

export function revokeAllUserSessions(db, userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function createPasswordResetToken(db, userId, ttlMs = 15 * 60_000) {
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  db.prepare(`
    INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, used_at, created_at)
    VALUES (?, ?, ?, NULL, ?)
  `).run(tokenHash, userId, expiresAt, now.toISOString());
  return { rawToken, expiresAt };
}

export function consumePasswordResetToken(db, rawToken, newPassword) {
  const tokenHash = sha256Hex(rawToken);
  const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(tokenHash);
  if (!row) {
    return { ok: false, reason: 'invalid_token' };
  }
  if (row.used_at) {
    return { ok: false, reason: 'token_already_used' };
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return { ok: false, reason: 'token_expired' };
  }

  const nowIso = new Date().toISOString();
  db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ?').run(nowIso, tokenHash);
  updateUserPassword(db, row.user_id, newPassword);
  revokeAllUserSessions(db, row.user_id);
  return { ok: true, userId: row.user_id };
}

export function logSecurityEvent(db, { severity = 'info', eventType, ip = '', userAgent = '', userId = '', path: reqPath = '', details = {} }) {
  try {
    db.prepare(`
      INSERT INTO security_audit_logs (severity, event_type, ip, user_agent, user_id, path, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(severity).slice(0, 16),
      String(eventType || 'unknown').slice(0, 64),
      String(ip).slice(0, 64),
      String(userAgent).slice(0, 200),
      String(userId).slice(0, 64),
      String(reqPath).slice(0, 200),
      JSON.stringify(details || {}),
      new Date().toISOString()
    );
  } catch {
    // Audit logging must never crash request handling
  }
}

export function listSecurityLogs(db, limit = 100) {
  return db.prepare(`
    SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT ?
  `).all(limit).map((r) => ({
    ...r,
    details: JSON.parse(r.details_json || '{}')
  }));
}

export function getSiteSettings(db) {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const map = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function updateSiteSettings(db, patch = {}) {
  const allowed = new Set([
    'pro_price_try',
    'agency_price_try',
    'pro_price_usd',
    'agency_price_usd',
    'pro_checkout_url',
    'agency_checkout_url',
    'owner_iban',
    'support_whatsapp',
    'google_site_verification',
    'bing_site_verification',
    'ga_measurement_id'
  ]);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO site_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  for (const [k, v] of Object.entries(patch)) {
    if (allowed.has(k) && v !== undefined && v !== null) {
      stmt.run(k, String(v).trim(), now);
    }
  }
  return getSiteSettings(db);
}

function hydrateDeal(row) {
  if (!row) return null;
  return {
    id: row.id,
    owner_user_id: row.owner_user_id || 'user_owner_demo',
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    seller_name: row.seller_name,
    seller_company: row.seller_company,
    seller_email: row.seller_email,
    payment_instructions: row.payment_instructions,
    client_name: row.client_name,
    client_company: row.client_company,
    currency: row.currency,
    min_margin_floor: Number(row.min_margin_floor),
    deliverables: JSON.parse(row.deliverables_json),
    speed_tiers: JSON.parse(row.speed_tiers_json),
    payment_plans: JSON.parse(row.payment_plans_json),
    guardrails: JSON.parse(row.guardrails_json),
    unlocked_offer: row.unlocked_offer_json ? JSON.parse(row.unlocked_offer_json) : null,
    internal_notes: row.internal_notes,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export function listDeals(db) {
  const rows = db.prepare('SELECT * FROM deals ORDER BY updated_at DESC').all();
  return rows.map(hydrateDeal);
}

export function listDealsByOwner(db, ownerUserId) {
  const rows = db.prepare('SELECT * FROM deals WHERE owner_user_id = ? ORDER BY updated_at DESC').all(ownerUserId);
  return rows.map(hydrateDeal);
}

export function countUserActiveDeals(db, ownerUserId) {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM deals WHERE owner_user_id = ? AND status != 'sealed'`).get(ownerUserId);
  return Number(row?.cnt || 0);
}

export function getDealById(db, id) {
  const row = db.prepare('SELECT * FROM deals WHERE id = ?').get(id);
  return hydrateDeal(row);
}

export function getDealBySlug(db, slug) {
  const row = db.prepare('SELECT * FROM deals WHERE slug = ?').get(slug);
  return hydrateDeal(row);
}

export function createDealRecord(db, data) {
  const now = new Date().toISOString();
  const id = data.id || `deal_${crypto.randomBytes(5).toString('hex')}`;
  db.prepare(`
    INSERT INTO deals (
      id, owner_user_id, slug, title, subtitle, seller_name, seller_company, seller_email,
      payment_instructions, client_name, client_company, currency, min_margin_floor,
      deliverables_json, speed_tiers_json, payment_plans_json, guardrails_json,
      unlocked_offer_json, internal_notes, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    data.owner_user_id || 'user_owner_demo',
    data.slug,
    data.title,
    data.subtitle || '',
    data.seller_name,
    data.seller_company,
    data.seller_email || '',
    data.payment_instructions || '',
    data.client_name || '',
    data.client_company || '',
    data.currency || 'TRY',
    Number(data.min_margin_floor || 0),
    JSON.stringify(data.deliverables),
    JSON.stringify(data.speed_tiers),
    JSON.stringify(data.payment_plans),
    JSON.stringify(data.guardrails),
    data.unlocked_offer ? JSON.stringify(data.unlocked_offer) : null,
    data.internal_notes || '',
    data.status || 'live',
    now,
    now
  );
  return getDealById(db, id);
}

export function deleteDealById(db, id) {
  const info = db.prepare('DELETE FROM deals WHERE id = ?').run(id);
  return info.changes > 0;
}

export function updateDealOfferAndStatus(db, dealId, { unlockedOffer, status }) {
  const now = new Date().toISOString();
  if (unlockedOffer !== undefined && status !== undefined) {
    db.prepare('UPDATE deals SET unlocked_offer_json = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(unlockedOffer ? JSON.stringify(unlockedOffer) : null, status, now, dealId);
  } else if (unlockedOffer !== undefined) {
    db.prepare('UPDATE deals SET unlocked_offer_json = ?, updated_at = ? WHERE id = ?')
      .run(unlockedOffer ? JSON.stringify(unlockedOffer) : null, now, dealId);
  } else if (status !== undefined) {
    db.prepare('UPDATE deals SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, dealId);
  }
  return getDealById(db, dealId);
}

export function insertTelemetryEvent(db, { dealId, eventType, section, dwellMs, payload, createdAt }) {
  const ts = createdAt || new Date().toISOString();
  db.prepare(`
    INSERT INTO telemetry_events (deal_id, event_type, section, dwell_ms, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(dealId, eventType, section || 'summary', Math.max(0, Math.round(Number(dwellMs || 0))), JSON.stringify(payload || {}), ts);
}

export function getTelemetryForDeal(db, dealId) {
  return db.prepare('SELECT * FROM telemetry_events WHERE deal_id = ? ORDER BY id ASC').all(dealId)
    .map((r) => ({ ...r, payload: JSON.parse(r.payload_json || '{}') }));
}

export function getRecentTelemetry(db, limit = 25, ownerUserId = null) {
  if (ownerUserId) {
    return db.prepare(`
      SELECT t.*, d.title AS deal_title, d.slug AS deal_slug
      FROM telemetry_events t
      JOIN deals d ON d.id = t.deal_id
      WHERE d.owner_user_id = ?
      ORDER BY t.id DESC
      LIMIT ?
    `).all(ownerUserId, limit).map((r) => ({ ...r, payload: JSON.parse(r.payload_json || '{}') }));
  }
  return db.prepare(`
    SELECT t.*, d.title AS deal_title, d.slug AS deal_slug
    FROM telemetry_events t
    JOIN deals d ON d.id = t.deal_id
    ORDER BY t.id DESC
    LIMIT ?
  `).all(limit).map((r) => ({ ...r, payload: JSON.parse(r.payload_json || '{}') }));
}

export function insertSealRecord(db, { sealId, dealId, canonicalJson, sha256Hash, buyerInfo, finalTotal, currency, sealedAt }) {
  db.prepare(`
    INSERT INTO seals (
      seal_id, deal_id, canonical_payload_json, sha256_hash,
      buyer_name, buyer_email, buyer_company, buyer_note,
      final_total, currency, sealed_at, verified_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    sealId,
    dealId,
    canonicalJson,
    sha256Hash,
    buyerInfo.name,
    buyerInfo.email,
    buyerInfo.company || '',
    buyerInfo.note || '',
    finalTotal,
    currency,
    sealedAt
  );
  return getSealById(db, sealId);
}

export function getSealById(db, sealId) {
  return db.prepare('SELECT * FROM seals WHERE seal_id = ?').get(sealId) || null;
}

export function getLatestSealForDeal(db, dealId) {
  return db.prepare('SELECT * FROM seals WHERE deal_id = ? ORDER BY sealed_at DESC LIMIT 1').get(dealId) || null;
}

export function incrementSealVerification(db, sealId) {
  db.prepare('UPDATE seals SET verified_count = verified_count + 1 WHERE seal_id = ?').run(sealId);
  return getSealById(db, sealId);
}

export function listAllSeals(db, ownerUserId = null) {
  if (ownerUserId) {
    return db.prepare(`
      SELECT s.*, d.title AS deal_title, d.slug AS deal_slug
      FROM seals s
      JOIN deals d ON d.id = s.deal_id
      WHERE d.owner_user_id = ?
      ORDER BY s.sealed_at DESC
    `).all(ownerUserId);
  }
  return db.prepare(`
    SELECT s.*, d.title AS deal_title, d.slug AS deal_slug
    FROM seals s
    JOIN deals d ON d.id = s.deal_id
    ORDER BY s.sealed_at DESC
  `).all();
}

function defaultSpeedTiers() {
  return [
    {
      id: 'flexible',
      label_tr: 'Esnek Takvim (%8 Avantaj)',
      label_en: 'Flexible Timeline (8% Value)',
      multiplier: 0.92,
      daysFactor: 1.35
    },
    {
      id: 'standard',
      label_tr: 'Standart Sprint',
      label_en: 'Standard Sprint',
      multiplier: 1.0,
      daysFactor: 1.0
    },
    {
      id: 'rush',
      label_tr: 'Ekspres Öncelik (+%22)',
      label_en: 'Express Priority (+22%)',
      multiplier: 1.22,
      daysFactor: 0.6
    }
  ];
}

function defaultPaymentPlans() {
  return [
    {
      id: 'upfront',
      label_tr: 'Tam Peşin (%5 İndirim)',
      label_en: '100% Upfront (5% Off)',
      adjustmentPercent: -5,
      splits: [100]
    },
    {
      id: 'split50',
      label_tr: '%50 Başlangıç / %50 Teslim',
      label_en: '50% Kickoff / 50% Delivery',
      adjustmentPercent: 0,
      splits: [50, 50]
    },
    {
      id: 'installments3',
      label_tr: '3 Fazlı Ödeme (+%4 Vade)',
      label_en: '3-Milestone Plan (+4% Fee)',
      adjustmentPercent: 4,
      splits: [40, 30, 30]
    }
  ];
}

function seedDemoData(db) {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM deals').get().cnt;
  if (count > 0) return;

  const now = Date.now();
  const isoAgo = (mins) => new Date(now - mins * 60_000).toISOString();

  const deal1 = createDealRecord(db, {
    id: 'deal_ai_ticaret_2026',
    owner_user_id: 'user_owner_demo',
    slug: 'ai-ticaret-buyume-2026',
    title: 'Yapay Zeka Destekli E-Ticaret Büyüme & Otomasyon Motoru',
    subtitle: 'Mevcut mağazanızı 7/24 sipariş kapatan otonom AI satış ve WhatsApp CRM hattına dönüştürün.',
    seller_name: 'Tayfun Kaya',
    seller_company: 'Mihenk Digital Labs',
    seller_email: 'tayfun@mihenklabs.io',
    payment_instructions: 'TR48 0006 2000 0000 1234 5678 90 • Fatura ve e-arşiv onayı mühür anında otomatik iletilir.',
    client_name: 'Selin Demir',
    client_company: 'Vela Kozmetik A.Ş.',
    currency: 'TRY',
    min_margin_floor: 74000,
    deliverables: [
      {
        id: 'core_ai',
        title: 'AI Satış Asistanı & Katalog Vektör Motoru',
        description: 'Ürün önerisi, stok kontrolü ve sepet kurtarma akışlarının kurulması.',
        price: 58000,
        days: 12,
        required: true
      },
      {
        id: 'whatsapp_crm',
        title: 'WhatsApp Business API & Sipariş Otomasyonu',
        description: 'Müşteri sorularını anında yanıtlayıp ödeme linkine yönlendiren akıllı akış.',
        price: 24000,
        days: 6,
        required: false
      },
      {
        id: 'bi_radar',
        title: 'Gerçek Zamanlı Kâr & ROAS Yönetim Paneli',
        description: 'Reklam harcaması, iade oranı ve net kârı tek ekranda izleme modülü.',
        price: 19500,
        days: 5,
        required: false
      },
      {
        id: 'team_training',
        title: 'Ekip Eğitimi & 60 Gün VIP SLA Desteği',
        description: 'Operasyon ekibi için canlı eğitim + öncelikli teknik destek hattı.',
        price: 12500,
        days: 3,
        required: false
      }
    ],
    speed_tiers: defaultSpeedTiers(),
    payment_plans: defaultPaymentPlans(),
    guardrails: {
      enabled: true,
      onExitIntent: true,
      minToggleFlips: 3,
      minHesitationSeconds: 45,
      discountPercent: 7,
      waivePaymentFee: true,
      fixedCredit: 0,
      title_tr: '24 Saatlik Hızlı Başlangıç Kalkanı Açıldı',
      title_en: '24h Fast-Launch Shield Unlocked',
      bonusLabel_tr: 'Ücretsiz 30 Gün Performans Optimizasyonu',
      bonusLabel_en: 'Free 30-Day Conversion Optimization'
    },
    internal_notes: 'Müşteri WhatsApp modülünde fiyat hassasiyeti gösterebilir. 74.000 TL taban marjın altına asla inilmemeli.',
    status: 'negotiating'
  });

  const seedEvents1 = [
    { eventType: 'view', section: 'scope', dwellMs: 4200, payload: { source: 'email' }, createdAt: isoAgo(18) },
    { eventType: 'dwell', section: 'scope', dwellMs: 16400, payload: {}, createdAt: isoAgo(16) },
    { eventType: 'toggle', section: 'scope', dwellMs: 2100, payload: { moduleId: 'bi_radar', active: false }, createdAt: isoAgo(14) },
    { eventType: 'toggle', section: 'scope', dwellMs: 1800, payload: { moduleId: 'bi_radar', active: true }, createdAt: isoAgo(12) },
    { eventType: 'plan_change', section: 'payment', dwellMs: 13500, payload: { paymentPlanId: 'installments3' }, createdAt: isoAgo(9) },
    { eventType: 'speed_change', section: 'timeline', dwellMs: 6500, payload: { speedTierId: 'standard' }, createdAt: isoAgo(6) }
  ];
  for (const ev of seedEvents1) {
    insertTelemetryEvent(db, { dealId: deal1.id, ...ev });
  }

  const deal2 = createDealRecord(db, {
    id: 'deal_saas_mvp_2026',
    owner_user_id: 'user_owner_demo',
    slug: 'saas-mvp-architecture-2026',
    title: 'Global B2B SaaS MVP & Multi-Tenant Billing Engine',
    subtitle: 'Production-grade SaaS core with Stripe metering, role-based access, and AI workflow orchestration.',
    seller_name: 'Tayfun Kaya',
    seller_company: 'Mihenk Digital Labs',
    seller_email: 'tayfun@mihenklabs.io',
    payment_instructions: 'SWIFT / Wise USD Wire or Corporate Stripe Settlement Link issued immediately upon cryptographic seal.',
    client_name: 'Marcus Vance',
    client_company: 'Northstar Logistics Inc.',
    currency: 'USD',
    min_margin_floor: 14500,
    deliverables: [
      {
        id: 'saas_core',
        title: 'Multi-Tenant Architecture & Auth Core',
        description: 'SSO-ready workspaces, audit trail, API keys, and tenant isolation.',
        price: 12000,
        days: 14,
        required: true
      },
      {
        id: 'billing_engine',
        title: 'Usage-Based Stripe Billing & Seat Metering',
        description: 'Automated proration, webhooks, dunning flows, and invoice portal.',
        price: 4500,
        days: 6,
        required: false
      },
      {
        id: 'ai_copilot',
        title: 'Embedded Domain AI Copilot Sidebar',
        description: 'Streaming assistant grounded in tenant documents with citation links.',
        price: 5500,
        days: 7,
        required: false
      }
    ],
    speed_tiers: defaultSpeedTiers(),
    payment_plans: defaultPaymentPlans(),
    guardrails: {
      enabled: true,
      onExitIntent: true,
      minToggleFlips: 3,
      minHesitationSeconds: 40,
      discountPercent: 8,
      waivePaymentFee: true,
      fixedCredit: 0,
      title_tr: 'Kurucu Ekip Hızlandırma Avantajı',
      title_en: 'Founder Launch Acceleration Grant',
      bonusLabel_tr: 'Ücretsiz SOC-2 Hazırlık Kontrolü',
      bonusLabel_en: 'Complimentary Security & Load Audit'
    },
    internal_notes: 'US enterprise prospect. Keep floor at $14,500.',
    status: 'live'
  });
  insertTelemetryEvent(db, {
    dealId: deal2.id,
    eventType: 'view',
    section: 'scope',
    dwellMs: 5100,
    payload: { source: 'direct' },
    createdAt: isoAgo(42)
  });

  const deal3 = createDealRecord(db, {
    id: 'deal_kurumsal_2026',
    owner_user_id: 'user_owner_demo',
    slug: 'kurumsal-platform-2026',
    title: 'Kurumsal B2B Bayi Portalı & Canlı ERP Entegrasyonu',
    subtitle: '450+ bayi için anlık stok, dinamik fiyat matrisi ve otomatik cari mutabakat platformu.',
    seller_name: 'Tayfun Kaya',
    seller_company: 'Mihenk Digital Labs',
    seller_email: 'tayfun@mihenklabs.io',
    payment_instructions: 'Garanti BBVA Kurumsal IBAN • Sözleşme mühür referans kodu açıklama alanına yazılmalıdır.',
    client_name: 'Kerem Yılmaz',
    client_company: 'Anadolu Endüstri Holding',
    currency: 'TRY',
    min_margin_floor: 110000,
    deliverables: [
      {
        id: 'b2b_portal',
        title: 'B2B Bayi Sipariş & Dinamik İskonto Portalı',
        description: 'Bayi bazlı kredi limiti, sepet onay akışı ve mobil uyumlu sipariş ekranı.',
        price: 92000,
        days: 18,
        required: true
      },
      {
        id: 'erp_sync',
        title: 'Çift Yönlü ERP Stok & Cari Entegrasyonu',
        description: 'Logo / SAP ile 5 dakikalık periyotlarla otonom veri senkronizasyonu.',
        price: 38000,
        days: 8,
        required: true
      },
      {
        id: 'dealer_analytics',
        title: 'Bölge Müdürü Hedef & Prim Radarı',
        description: 'İl/bölge bazlı ciro tahminleme ve tahsilat performans karnesi.',
        price: 22000,
        days: 5,
        required: false
      }
    ],
    speed_tiers: defaultSpeedTiers(),
    payment_plans: defaultPaymentPlans(),
    guardrails: {
      enabled: true,
      onExitIntent: true,
      minToggleFlips: 3,
      minHesitationSeconds: 45,
      discountPercent: 5,
      waivePaymentFee: true,
      fixedCredit: 0
    },
    internal_notes: 'Kriptografik mühürle kapatıldı.',
    status: 'sealed'
  });

  const selection3 = {
    selectedIds: ['b2b_portal', 'erp_sync', 'dealer_analytics'],
    speedTierId: 'standard',
    paymentPlanId: 'split50'
  };
  const pricing3 = calculateDealPricing(deal3, selection3, null);
  const seal3 = createCryptographicSeal(deal3, selection3, pricing3, {
    name: 'Kerem Yılmaz',
    email: 'kerem.yilmaz@anadoluendustri.com.tr',
    company: 'Anadolu Endüstri Holding',
    note: 'Q1 teslimat takvimi onaylanmıştır. Başlangıç ödemesi 48 saat içinde geçilecektir.'
  });
  insertSealRecord(db, {
    sealId: seal3.sealId,
    dealId: deal3.id,
    canonicalJson: seal3.canonicalJson,
    sha256Hash: seal3.sha256Hash,
    buyerInfo: {
      name: 'Kerem Yılmaz',
      email: 'kerem.yilmaz@anadoluendustri.com.tr',
      company: 'Anadolu Endüstri Holding',
      note: 'Q1 teslimat takvimi onaylanmıştır. Başlangıç ödemesi 48 saat içinde geçilecektir.'
    },
    finalTotal: pricing3.finalTotal,
    currency: pricing3.currency,
    sealedAt: seal3.sealedAt
  });
}

export function createContactMessage(db, { name, email, company = '', topic = 'genel', message, kvkkAccepted = true, ip = '' }) {
  const id = `MSG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO contact_messages (id, name, email, company, topic, message, kvkk_accepted, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, String(name || '').trim(), String(email || '').trim().toLowerCase(), String(company || '').trim(), String(topic || 'genel').trim(), String(message || '').trim(), kvkkAccepted ? 1 : 0, ip, now);
  return db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(id);
}

export function listContactMessages(db, limit = 50) {
  return db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT ?').all(limit);
}

export function subscribeNewsletter(db, { email, name = '', kvkkAccepted = true }) {
  const normalized = String(email || '').trim().toLowerCase();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM newsletter_subscribers WHERE email = ?').get(normalized);
  if (existing) {
    db.prepare(`
      UPDATE newsletter_subscribers
      SET name = ?, status = 'active', kvkk_accepted = ?, unsubscribed_at = NULL
      WHERE email = ?
    `).run(String(name || existing.name || '').trim(), kvkkAccepted ? 1 : 0, normalized);
    return db.prepare('SELECT * FROM newsletter_subscribers WHERE email = ?').get(normalized);
  }
  const id = `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const token = randomToken(24);
  db.prepare(`
    INSERT INTO newsletter_subscribers (id, email, name, unsubscribe_token, status, kvkk_accepted, created_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?)
  `).run(id, normalized, String(name || '').trim(), token, kvkkAccepted ? 1 : 0, now);
  return db.prepare('SELECT * FROM newsletter_subscribers WHERE id = ?').get(id);
}

export function unsubscribeNewsletterByToken(db, token) {
  const clean = String(token || '').trim();
  if (!clean) return null;
  const sub = db.prepare('SELECT * FROM newsletter_subscribers WHERE unsubscribe_token = ?').get(clean);
  if (!sub) return null;
  const now = new Date().toISOString();
  db.prepare(`UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE id = ?`).run(now, sub.id);
  return db.prepare('SELECT * FROM newsletter_subscribers WHERE id = ?').get(sub.id);
}

export function listNewsletterSubscribers(db, limit = 100) {
  return db.prepare('SELECT id, email, name, status, created_at, unsubscribed_at FROM newsletter_subscribers ORDER BY created_at DESC LIMIT ?').all(limit);
}

export function createContentReport(db, {
  reportType = 'copyright',
  targetUrl = '',
  targetDealSlug = '',
  mediaFilename = '',
  reporterName = '',
  reporterEmail = '',
  reason = ''
}) {
  const id = `RPT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO content_reports (id, report_type, target_url, target_deal_slug, media_filename, reporter_name, reporter_email, reason, status, admin_note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?)
  `).run(
    id,
    String(reportType || 'copyright').trim(),
    String(targetUrl || '').trim(),
    String(targetDealSlug || '').trim(),
    String(mediaFilename || '').trim(),
    String(reporterName || '').trim(),
    String(reporterEmail || '').trim().toLowerCase(),
    String(reason || '').trim(),
    now
  );
  return db.prepare('SELECT * FROM content_reports WHERE id = ?').get(id);
}

export function listContentReports(db, limit = 100) {
  return db.prepare('SELECT * FROM content_reports ORDER BY created_at DESC LIMIT ?').all(limit);
}

export function resolveContentReport(db, id, { status = 'removed', adminNote = '' }) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE content_reports
    SET status = ?, admin_note = ?, resolved_at = ?
    WHERE id = ?
  `).run(status, String(adminNote || '').trim(), now, id);
  return db.prepare('SELECT * FROM content_reports WHERE id = ?').get(id) || null;
}

export function takedownDealContent(db, slug) {
  const clean = String(slug || '').trim();
  if (!clean) return false;
  const deal = db.prepare('SELECT id FROM deals WHERE slug = ?').get(clean);
  if (!deal) return false;
  db.prepare(`UPDATE deals SET media_url = '', media_alt = '', status = 'suspended', updated_at = ? WHERE id = ?`)
    .run(new Date().toISOString(), deal.id);
  return true;
}
