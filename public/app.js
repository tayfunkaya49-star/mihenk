import { I18N } from '/assets/i18n.js';
import {
  FAQ_DATA,
  renderDalaLogoSvg,
  renderKvkkPurposeNotice,
  renderTurkishRenewalTerms,
  renderGlobalFooter,
  renderCookieConsentUi,
  renderPrivacyView,
  renderTermsView,
  renderFaqView,
  renderContactView,
  renderReportView,
  renderUnsubscribeView,
  renderNotFoundView,
  initConstellationCanvas
} from '/assets/compliance-views.js';

function loadSavedCookieConsent() {
  try {
    const raw = localStorage.getItem('mihenk_cookie_consent_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      return { decided: true, modalOpen: false, analytics: Boolean(parsed.analytics) };
    }
  } catch {
    // ignore
  }
  return { decided: false, modalOpen: false, analytics: false };
}

const state = {
  lang: localStorage.getItem('mihenk_lang') || 'tr',
  view: 'landing',
  routeParam: null,
  resetTokenParam: '',
  isDemo: false,
  sseConnected: false,
  user: null,
  csrfToken: '',
  authChecked: false,
  publicPricing: null,
  dashboard: null,
  adminData: null,
  securityLogs: [],
  forgotResult: null,
  selectedXrayId: null,
  xrayData: null,
  liveFeed: [],
  buyerData: null,
  buyerSelection: { selectedIds: [], speedTierId: 'standard', paymentPlanId: 'split50' },
  buyerPricing: null,
  buyerModalOpen: false,
  upgradeModal: null,
  upgradeTermsAccepted: false,
  verifyData: null,
  tamperResult: null,
  tamperText: '',
  forgeForm: null,
  sim: { sellers: 25, dealsPerSeller: 8, viralRate: 4, proPriceTry: 890 },
  cookie: loadSavedCookieConsent(),
  contactState: { contactResult: null, newsletterResult: null },
  reportState: { targetUrl: '', targetSlug: '', result: null },
  unsubState: { loading: false, result: null, error: null },
  toast: null
};

let sseSource = null;
let buyerDwellTimer = null;
let buyerCountdownTimer = null;
let activeBuyerSection = 'scope';
let buyerExitSent = false;

function t(key) {
  return I18N[state.lang]?.[key] ?? I18N.tr[key] ?? key;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpsHref(url) {
  const s = String(url || '').trim();
  return /^https:\/\/[^\s]+$/i.test(s) ? s : '';
}

function getCookieValue(name) {
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function getCsrfToken() {
  return state.csrfToken || getCookieValue('mihenk_csrf') || '';
}

function formatMoney(amount, currency = 'TRY') {
  const num = Math.round(Number(amount || 0));
  const locale = state.lang === 'tr' ? 'tr-TR' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(num);
  } catch {
    return `${num.toLocaleString(locale)} ${currency}`;
  }
}

function formatCurrencyMap(mapObj) {
  const entries = Object.entries(mapObj || {}).filter(([, v]) => Number(v) > 0);
  if (!entries.length) return formatMoney(0, 'TRY');
  return entries.map(([cur, val]) => formatMoney(val, cur)).join(' + ');
}

function showToast(msg) {
  state.toast = msg;
  render();
  setTimeout(() => {
    if (state.toast === msg) {
      state.toast = null;
      render();
    }
  }, 3400);
}

async function apiFetch(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const res = await fetch(url, { ...options, method, headers });
  const data = await res.json().catch(() => ({}));
  if (data.csrfToken) state.csrfToken = data.csrfToken;
  if (!res.ok) {
    const err = new Error(data.message || data.error || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function parseRoute() {
  const p = window.location.pathname;
  const search = new URLSearchParams(window.location.search);
  state.isDemo = search.get('demo') === '1';
  state.resetTokenParam = search.get('token') || '';

  const dealMatch = p.match(/^\/deal\/([^/]+)$/);
  if (dealMatch) {
    state.view = 'buyer';
    state.routeParam = decodeURIComponent(dealMatch[1]);
    return;
  }
  const verifyMatch = p.match(/^\/verify(?:\/([^/]+))?$/);
  if (verifyMatch) {
    state.view = 'verify';
    state.routeParam = verifyMatch[1] ? decodeURIComponent(verifyMatch[1]) : null;
    return;
  }
  const unsubMatch = p.match(/^\/unsubscribe(?:\/([^/]+))?$/);
  if (unsubMatch) {
    state.view = 'unsubscribe';
    state.routeParam = unsubMatch[1] ? decodeURIComponent(unsubMatch[1]) : (search.get('token') || null);
    return;
  }
  if (p === '/login') { state.view = 'login'; state.routeParam = null; return; }
  if (p === '/register') { state.view = 'register'; state.routeParam = null; return; }
  if (p === '/forgot-password') { state.view = 'forgot'; state.routeParam = null; return; }
  if (p === '/reset-password') { state.view = 'reset'; state.routeParam = null; return; }
  if (p === '/' || p === '/landing') { state.view = p === '/' && state.user ? 'dashboard' : 'landing'; state.routeParam = null; return; }
  if (p === '/app') { state.view = 'dashboard'; state.routeParam = null; return; }
  if (p === '/forge') { state.view = 'forge'; state.routeParam = null; return; }
  if (p === '/admin') { state.view = 'admin'; state.routeParam = null; return; }
  if (p === '/business') { state.view = 'business'; state.routeParam = null; return; }
  if (p === '/privacy') { state.view = 'privacy'; state.routeParam = null; return; }
  if (p === '/terms') { state.view = 'terms'; state.routeParam = null; return; }
  if (p === '/faq') { state.view = 'faq'; state.routeParam = null; return; }
  if (p === '/contact') { state.view = 'contact'; state.routeParam = null; return; }
  if (p === '/report') {
    state.view = 'report';
    state.routeParam = null;
    state.reportState.targetUrl = search.get('target') || state.reportState.targetUrl || '';
    state.reportState.targetSlug = search.get('slug') || state.reportState.targetSlug || '';
    return;
  }

  state.view = 'not_found';
  state.routeParam = p;
}

function navigate(url) {
  if (window.location.pathname + window.location.search !== url) {
    window.history.pushState({}, '', url);
  }
  cleanupBuyerTimers();
  parseRoute();
  loadCurrentView();
}

function cleanupBuyerTimers() {
  if (buyerDwellTimer) { clearInterval(buyerDwellTimer); buyerDwellTimer = null; }
  if (buyerCountdownTimer) { clearInterval(buyerCountdownTimer); buyerCountdownTimer = null; }
}

function initSse() {
  if (sseSource) return;
  try {
    sseSource = new EventSource('/api/events');
    sseSource.addEventListener('connected', () => { state.sseConnected = true; render(); });
    sseSource.addEventListener('telemetry', (e) => {
      const data = JSON.parse(e.data);
      pushLiveFeed({ type: data.eventType, title: data.dealTitle, detail: `${data.section} • %${data.closeProbability}`, ts: new Date().toLocaleTimeString() });
      if (state.view === 'dashboard' && state.user) refreshDashboard(false);
    });
    sseSource.addEventListener('offer_unlocked', (e) => {
      const data = JSON.parse(e.data);
      pushLiveFeed({ type: 'shield', title: data.dealTitle, detail: data.offer?.title_tr || 'Autonomous Shield Unlocked', ts: new Date().toLocaleTimeString() });
      if (state.view === 'dashboard' && state.user) refreshDashboard(false);
    });
    sseSource.addEventListener('deal_sealed', (e) => {
      const data = JSON.parse(e.data);
      pushLiveFeed({ type: 'seal', title: data.dealTitle, detail: `${data.sealId} • ${formatMoney(data.finalTotal, data.currency)}`, ts: new Date().toLocaleTimeString() });
      if (state.view === 'dashboard' && state.user) refreshDashboard(false);
    });
    sseSource.onerror = () => { state.sseConnected = false; render(); };
  } catch {
    state.sseConnected = false;
  }
}

function pushLiveFeed(item) {
  state.liveFeed = [item, ...state.liveFeed].slice(0, 20);
}

async function ensureAuthAndPricing() {
  if (!state.authChecked) {
    const [me, pricing] = await Promise.all([
      apiFetch('/api/auth/me').catch(() => ({ user: null })),
      apiFetch('/api/public/pricing').catch(() => null)
    ]);
    state.user = me.user || null;
    if (me.csrfToken) state.csrfToken = me.csrfToken;
    state.publicPricing = pricing;
    state.authChecked = true;
    parseRoute();
  } else if (!state.publicPricing) {
    state.publicPricing = await apiFetch('/api/public/pricing').catch(() => null);
  }
}

async function refreshDashboard(resetSelection = true) {
  if (!state.user) {
    navigate('/login');
    return;
  }
  const data = await apiFetch('/api/dashboard');
  state.dashboard = data;
  if (state.liveFeed.length === 0 && Array.isArray(data.recentEvents)) {
    state.liveFeed = data.recentEvents.slice(0, 12).map((ev) => ({
      type: ev.event_type,
      title: ev.deal_title,
      detail: `${ev.section}${ev.dwell_ms ? ` (${Math.round(ev.dwell_ms / 1000)}s)` : ''}`,
      ts: new Date(ev.created_at).toLocaleTimeString()
    }));
  }
  if (resetSelection && !state.selectedXrayId && data.deals.length) {
    const preferred = data.deals.find((d) => d.status === 'negotiating') || data.deals[0];
    await loadXray(preferred.id, false);
  } else if (state.selectedXrayId) {
    await loadXray(state.selectedXrayId, false);
  }
  render();
}

async function loadXray(dealId, shouldRender = true) {
  state.selectedXrayId = dealId;
  try {
    state.xrayData = await apiFetch(`/api/deals/${encodeURIComponent(dealId)}/xray`);
  } catch {
    state.xrayData = null;
  }
  if (shouldRender) render();
}

async function loadAdmin() {
  if (!state.user || state.user.role !== 'owner') {
    navigate(state.user ? '/app' : '/login');
    return;
  }
  const [overview, secLogs] = await Promise.all([
    apiFetch('/api/admin/overview'),
    apiFetch('/api/admin/security-logs').catch(() => ({ logs: [] }))
  ]);
  state.adminData = overview;
  state.securityLogs = secLogs.logs || [];
  render();
}

async function openUpgradeModal(plan = 'pro', reasonMessage = null) {
  if (!state.user) {
    navigate('/register');
    return;
  }
  try {
    const checkout = await apiFetch('/api/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan })
    });
    state.upgradeModal = { ...checkout, reasonMessage };
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadBuyerRoom(slug) {
  buyerExitSent = false;
  const data = await apiFetch(`/api/public/deals/${encodeURIComponent(slug)}`);
  state.buyerData = data;
  state.buyerPricing = data.pricing;
  state.buyerSelection = {
    selectedIds: [...data.pricing.selectedIds],
    speedTierId: data.pricing.speedTier.id,
    paymentPlanId: data.pricing.paymentPlan.id
  };
  state.buyerModalOpen = false;
  render();

  if (data.deal.status !== 'sealed') {
    sendBuyerTelemetry('view', 'scope', 0, { demo: state.isDemo });
    buyerDwellTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && state.view === 'buyer' && state.buyerData?.deal?.status !== 'sealed') {
        sendBuyerTelemetry('dwell', activeBuyerSection, 10000, {});
      }
    }, 10000);
    buyerCountdownTimer = setInterval(() => {
      const el = document.getElementById('offer-countdown');
      if (el && state.buyerData?.deal?.unlocked_offer?.expiresAt) {
        el.textContent = formatCountdown(state.buyerData.deal.unlocked_offer.expiresAt);
      }
    }, 1000);
  }
}

function formatCountdown(isoDate) {
  const diff = Math.max(0, Date.parse(isoDate) - Date.now());
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function sendBuyerTelemetry(eventType, section, dwellMs = 0, payload = {}) {
  const slug = state.buyerData?.deal?.slug;
  if (!slug) return;
  try {
    const resp = await apiFetch(`/api/public/deals/${encodeURIComponent(slug)}/telemetry`, {
      method: 'POST',
      body: JSON.stringify({ eventType, section, dwellMs, payload })
    });
    if (resp.unlockedOffer && !state.buyerData.deal.unlocked_offer) {
      state.buyerData.deal.unlocked_offer = resp.unlockedOffer;
      await recalcBuyerPrice();
      showToast(state.lang === 'tr' ? 'Özel Hızlı Karar Ayrıcalığı Açıldı!' : 'Fast-Decision Privilege Unlocked!');
    }
  } catch { /* non-fatal */ }
}

async function recalcBuyerPrice() {
  const slug = state.buyerData?.deal?.slug;
  if (!slug) return;
  const resp = await apiFetch(`/api/public/deals/${encodeURIComponent(slug)}/price`, {
    method: 'POST',
    body: JSON.stringify(state.buyerSelection)
  });
  state.buyerPricing = resp.pricing;
  if (resp.unlockedOffer) state.buyerData.deal.unlocked_offer = resp.unlockedOffer;
  render();
}

async function loadVerifier(sealId) {
  if (!state.dashboard && state.user) {
    state.dashboard = await apiFetch('/api/dashboard').catch(() => null);
  }
  const targetId = sealId || state.dashboard?.seals?.[0]?.seal_id || null;
  if (!targetId) {
    state.verifyData = null;
    render();
    return;
  }
  try {
    const data = await apiFetch(`/api/verify/${encodeURIComponent(targetId)}`);
    state.verifyData = data;
    state.tamperText = JSON.stringify(data.seal.payload, null, 2);
    state.tamperResult = null;
  } catch (err) {
    state.verifyData = { error: err.message };
  }
  render();
}

async function loadCurrentView() {
  await ensureAuthAndPricing();
  if (['landing', 'login', 'register', 'forgot', 'reset', 'business', 'privacy', 'terms', 'faq', 'contact', 'report', 'not_found'].includes(state.view)) {
    render();
  } else if (state.view === 'unsubscribe') {
    if (state.routeParam) {
      state.unsubState = { loading: true, result: null, error: null };
      render();
      try {
        const res = await apiFetch(`/api/unsubscribe/${encodeURIComponent(state.routeParam)}`);
        state.unsubState = { loading: false, result: res, error: null };
      } catch (err) {
        state.unsubState = { loading: false, result: null, error: err.message };
      }
    } else {
      state.unsubState = { loading: false, result: null, error: 'Geçerli bir abonelik çıkış bağlantısı belirtilmedi.' };
    }
    render();
  } else if (state.view === 'dashboard') {
    await refreshDashboard(true);
  } else if (state.view === 'forge') {
    if (!state.user) { navigate('/login'); return; }
    if (!state.forgeForm) initForgeTemplate('ai');
    render();
  } else if (state.view === 'admin') {
    await loadAdmin();
  } else if (state.view === 'buyer') {
    await loadBuyerRoom(state.routeParam);
  } else if (state.view === 'verify') {
    await loadVerifier(state.routeParam);
  }
}

function initForgeTemplate(kind) {
  const templates = {
    ai: {
      title: 'Yapay Zeka Satış & Müşteri Operasyon Otomasyonu',
      subtitle: '7/24 sipariş kapatan LLM asistanı, CRM senkronizasyonu ve otomatik teklif akışı.',
      currency: 'TRY',
      min_margin_floor: 62000,
      deliverables: [
        { id: 'ai_core', title: 'Özel Bilgi Tabanlı AI Satış Ajanı', description: 'Katalog ve SSS verisiyle eğitilmiş çok kanallı yapay zeka çekirdeği.', price: 48000, days: 10, required: true },
        { id: 'crm_hook', title: 'CRM & WhatsApp Otomatik Lead Akışı', description: 'Gelen talepleri skorlayıp otomatik randevu/ödeme linkine bağlama.', price: 22000, days: 5, required: false },
        { id: 'analytics', title: 'Dönüşüm & Kâr Analitik Paneli', description: 'Haftalık otomatik ROI raporu ve darboğaz uyarıları.', price: 14000, days: 4, required: false }
      ]
    },
    saas: {
      title: 'Production-Ready B2B SaaS Platform & Abonelik Altyapısı',
      subtitle: 'Çok kiracılı mimari, rol bazlı yetkilendirme ve otomatik faturalandırma motoru.',
      currency: 'USD',
      min_margin_floor: 11500,
      deliverables: [
        { id: 'core_app', title: 'Multi-Tenant SaaS Core & Auth', description: 'Workspace isolation, RBAC, audit logs, and REST API layer.', price: 9500, days: 14, required: true },
        { id: 'billing', title: 'Stripe / Iyzico Abonelik Motoru', description: 'Plan yükseltme, fatura portalı ve otomatik yenileme webhookları.', price: 3200, days: 5, required: false },
        { id: 'onboarding', title: 'İnteraktif Kurulum & Admin Kokpiti', description: 'Kullanıcı aktivasyon akışları ve canlı metrik paneli.', price: 2800, days: 4, required: false }
      ]
    },
    agency: {
      title: 'Yüksek Dönüşümlü Marka Yenileme & Performans Büyüme Paketi',
      subtitle: 'Landing sayfası, reklam kreatifleri ve dönüşüm hunisi optimizasyonu.',
      currency: 'TRY',
      min_margin_floor: 42000,
      deliverables: [
        { id: 'brand_lp', title: 'Dönüşüm Odaklı Web & Mesaj Mimarisi', description: 'A/B testine hazır yüksek hızlı web vitrini.', price: 35000, days: 8, required: true },
        { id: 'creatives', title: '12 Adet Performans Reklam Kreatifi', description: 'Meta & TikTok için hook testli video/görsel seti.', price: 15000, days: 5, required: false },
        { id: 'cro', title: '30 Gün CRO & Piksel Takip Optimizasyonu', description: 'Isı haritası analizi ve haftalık dönüşüm iyileştirme.', price: 11000, days: 6, required: false }
      ]
    },
    consulting: {
      title: '90 Günlük B2B Gelir Operasyonları (RevOps) Dönüşüm Programı',
      subtitle: 'Satış hunisi yeniden tasarımı, fiyatlandırma mimarisi ve ekip koçluğu.',
      currency: 'TRY',
      min_margin_floor: 55000,
      deliverables: [
        { id: 'audit', title: 'Gelir Kaçağı & Fiyatlandırma Denetimi', description: 'Mevcut satış süreçlerinin analizi ve yeni fiyat matrisi.', price: 42000, days: 7, required: true },
        { id: 'playbook', title: 'Satış Playbook & İtiraz Karşılama Kiti', description: 'Ekibin kullanacağı hazır senaryo ve takip şablonları.', price: 19000, days: 6, required: false },
        { id: 'coaching', title: 'Haftalık Yönetici & Ekip Koçluğu (4 Hafta)', description: 'Canlı anlaşma incelemeleri ve kapanış koçluğu.', price: 18000, days: 10, required: false }
      ]
    }
  };

  const tpl = templates[kind] || templates.ai;
  const isPaid = state.user && state.user.plan !== 'free';
  state.forgeForm = {
    title: tpl.title,
    subtitle: tpl.subtitle,
    seller_name: state.user?.name || 'Tayfun Kaya',
    seller_company: state.user?.company || 'Mihenk Partner Studio',
    seller_email: state.user?.email || 'hello@mihenklabs.io',
    client_name: '',
    client_company: '',
    currency: tpl.currency,
    min_margin_floor: tpl.min_margin_floor,
    payment_instructions: 'Kurumsal IBAN veya kredi kartı ödeme linki mühürleme sonrası otomatik iletilir.',
    deliverables: tpl.deliverables.map((d) => ({ ...d })),
    guardrails: {
      enabled: Boolean(isPaid),
      onExitIntent: true,
      minToggleFlips: 3,
      minHesitationSeconds: 45,
      discountPercent: 6,
      waivePaymentFee: true,
      bonusLabel_tr: 'Öncelikli Destek Garantisi'
    }
  };
}

function renderTopbar() {
  const isBuyer = state.view === 'buyer';
  const u = state.user;
  return `
    <header class="topbar no-print" role="banner">
      <div class="topbar-inner">
        <a class="brand" href="${u ? '/app' : '/'}" data-nav="${u ? '/app' : '/'}" aria-label="MIHENK Ana Sayfa">
          ${renderDalaLogoSvg(24)}
          <span class="brand-wordmark">MIHENK</span>
        </a>

        ${isBuyer ? `
          <nav class="nav-pills" aria-label="Alıcı gezinme">
            <button class="nav-pill" data-nav="${u ? '/app' : '/'}">${escapeHtml(u ? t('buyerBackToDash') : t('navLanding'))}</button>
            <button class="nav-pill" data-nav="/verify">${escapeHtml(t('navVerify'))}</button>
            <button class="nav-pill" data-nav="/faq">SSS</button>
          </nav>
        ` : `
          <nav class="nav-pills" aria-label="Ana menü">
            <button class="nav-pill ${state.view === 'landing' ? 'active' : ''}" data-nav="/landing">${escapeHtml(t('navLanding'))}</button>
            ${u ? `<button class="nav-pill ${state.view === 'dashboard' ? 'active' : ''}" data-nav="/app">${escapeHtml(t('navDashboard'))}</button>` : ''}
            ${u ? `<button class="nav-pill ${state.view === 'forge' ? 'active' : ''}" data-nav="/forge">${escapeHtml(t('navForge'))}</button>` : ''}
            <button class="nav-pill ${state.view === 'verify' ? 'active' : ''}" data-nav="/verify">${escapeHtml(t('navVerify'))}</button>
            <button class="nav-pill ${state.view === 'business' ? 'active' : ''}" data-nav="/business">${escapeHtml(t('navBusiness'))}</button>
            <button class="nav-pill ${state.view === 'faq' ? 'active' : ''}" data-nav="/faq">SSS</button>
            <button class="nav-pill ${state.view === 'contact' ? 'active' : ''}" data-nav="/contact">İletişim</button>
            ${u?.role === 'owner' ? `<button class="nav-pill ${state.view === 'admin' ? 'active' : ''}" data-nav="/admin">${escapeHtml(t('navAdmin'))}</button>` : ''}
          </nav>
        `}

        <div class="topbar-right">
          ${!isBuyer && u ? `
            <span class="badge badge-iris">${escapeHtml(u.name)} · ${escapeHtml(String(u.plan || 'free').toUpperCase())}</span>
            ${u.plan !== 'agency' ? `<button class="btn-nav-iris" id="top-upgrade-btn">${escapeHtml(t('upgradeBtn'))}</button>` : ''}
            <button class="btn btn-sm" id="logout-btn">${escapeHtml(t('logoutBtn'))}</button>
          ` : !isBuyer ? `
            <button class="nav-pill" data-nav="/login">${escapeHtml(t('navLogin'))}</button>
            <button class="btn-nav-iris" data-nav="/register">${escapeHtml(t('navRegister'))}</button>
          ` : ''}
          <div class="lang-switch" role="group" aria-label="Dil seçimi">
            <button class="lang-btn ${state.lang === 'tr' ? 'active' : ''}" data-lang="tr">TR</button>
            <button class="lang-btn ${state.lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
          </div>
        </div>
      </div>
    </header>
  `;
}

function renderLanding() {
  const s = state.publicPricing?.settings || { pro_price_try: 890, agency_price_try: 2990 };
  return `
    <main class="container">
      <section class="dala-hero">
        <div>
          <span class="eyebrow">CANLI TEKLİF ODASI &amp; SHA-256 ANLAŞMA MOTORU</span>
          <h1 class="hero-display">Teklif gönderme. Anlaşmayı mühürle.</h1>
          <p class="hero-subtext">
            Statik PDF dosyalarında müşteri kaybetmeyi bitirin. MIHENK, kapsam ve ödeme planını canlı deneyimletir,
            alıcı tereddütlerini X-Ray ile ölçer ve mutabakatı SHA-256 ile kilitler.
          </p>
          <div class="hero-actions">
            <button class="btn-iris" data-nav="${state.user ? '/app' : '/register'}">
              ${state.user ? 'Komuta Merkezini Aç' : 'Ücretsiz Başla'} →
            </button>
            <button class="btn-ghost" data-nav="/deal/ai-ticaret-buyume-2026?demo=1">
              Canlı Demo Odasını Aç
            </button>
          </div>
        </div>

        <div class="constellation-stage">
          <canvas
            id="constellation-canvas"
            class="constellation-canvas"
            role="img"
            aria-label="MIHENK canlı teklif ve anlaşma zekâsı takımyıldızı görselleştirmesi"
          ></canvas>
        </div>
      </section>

      <section class="metric-strip" aria-label="Temel performans göstergeleri">
        <div>
          <div class="metric-value">100/100</div>
          <div class="metric-label">Yerel yazı tipi, sıfır yurt dışı IP aktarımı ve WCAG AAA erişilebilirlik.</div>
        </div>
        <div>
          <div class="metric-value">SHA-256</div>
          <div class="metric-label">Her onaylanan kapsam kurcalanamaz kriptografik parmak iziyle mühürlenir.</div>
        </div>
        <div>
          <div class="metric-value">&lt;60sn</div>
          <div class="metric-label">İlk etkileşimli canlı anlaşma odanızı kurup müşterinize paylaşma süresi.</div>
        </div>
      </section>

      <section class="dala-section">
        <div class="dala-split">
          <div>
            <span class="eyebrow">01 · X-RAY TEREDDÜT RADARI</span>
            <h2 class="dala-heading-lg">Müşterinin nerede duraksadığını görün.</h2>
          </div>
          <div>
            <p class="dala-body">
              PDF teklif gönderdiğinizde müşteri fiyat tablosunda mı yoksa teslimat süresinde mi kararsız kaldı asla bilemezsiniz.
              MIHENK, alıcının açıp kapattığı modülleri, bekleme süresini ve çıkış niyetini canlı olarak satıcı kokpitine aktarır.
            </p>
            <div class="constellation-dots" aria-hidden="true">
              <span class="dot-iris"></span><span class="dot-muted"></span><span class="dot-muted"></span>
            </div>
          </div>
        </div>
      </section>

      <section class="dala-section" style="border-top:1px solid var(--hairline)">
        <div class="dala-split">
          <div>
            <p class="dala-body">
              Alıcıya asla görünmeyen Gizli Taban Marj Kalkanı, tereddüt eşiği aşıldığında yalnızca sizin belirlediğiniz taban kârın üzerinde kalarak 24 saatlik süreli koruma teklifi açar.
            </p>
            <button class="btn-ghost" data-nav="/verify">SHA-256 Doğrulama Laboratuvarını Dene →</button>
          </div>
          <div>
            <span class="eyebrow">02 · GİZLİ TABAN MARJ KALKANI</span>
            <h2 class="dala-heading-lg">Kâr marjınızı kaybetmeden anlaşma kapatın.</h2>
          </div>
        </div>
      </section>

      <section class="dala-section" style="border-top:1px solid var(--hairline)">
        <span class="eyebrow">03 · ŞEFFAF FİYATLANDIRMA (KDV DAHİL)</span>
        <h2 class="dala-heading-lg">Ücretsiz başlayın, büyüdükçe ölçekleyin.</h2>
        <p class="dala-body">6502 sayılı TKHK uyarınca tüm ücretler KDV dahildir; gizli ücret veya cayma cezası yoktur.</p>

        <div class="pricing-grid">
          <div class="panel">
            <span class="badge">Başlangıç</span>
            <div class="price-figure">₺0 <span class="price-period">/ ay</span></div>
            <ul class="feature-list">
              <li>3 adet canlı anlaşma odası</li>
              <li>Modüler kapsam ve hız seçimi</li>
              <li>SHA-256 kriptografik mühür</li>
              <li>KVKK uyumlu yerel altyapı</li>
            </ul>
            <button class="btn" style="width:100%" data-nav="${state.user ? '/app' : '/register'}">Ücretsiz Başla</button>
          </div>

          <div class="panel panel-highlight">
            <span class="badge badge-iris">En Popüler · Pro</span>
            <div class="price-figure">${escapeHtml(formatMoney(s.pro_price_try, 'TRY'))} <span class="price-period">/ ay (KDV Dahil)</span></div>
            <ul class="feature-list">
              <li>Sınırsız canlı anlaşma odası</li>
              <li>X-Ray tereddüt radarı ve canlı bildirim</li>
              <li>Otonom 24 saatlik taban marj kalkanı</li>
              <li>Tek tıkla cezasız iptal garantisi</li>
            </ul>
            <button class="btn-iris" style="width:100%" data-choose-plan="pro">Pro Planı Seç →</button>
          </div>

          <div class="panel">
            <span class="badge badge-saffron">Ajans &amp; Ekip</span>
            <div class="price-figure">${escapeHtml(formatMoney(s.agency_price_try, 'TRY'))} <span class="price-period">/ ay (KDV Dahil)</span></div>
            <ul class="feature-list">
              <li>Pro plandaki tüm özellikler</li>
              <li>Çoklu ekip ve özel marka odaları</li>
              <li>Öncelikli destek ve webhook entegrasyonu</li>
              <li>Kurumsal faturalama &amp; SLA</li>
            </ul>
            <button class="btn" style="width:100%" data-choose-plan="agency">Ajans Planını Seç</button>
          </div>
        </div>

        ${renderTurkishRenewalTerms('Pro / Ajans Planları', `${formatMoney(s.pro_price_try, 'TRY')} – ${formatMoney(s.agency_price_try, 'TRY')} / ay`)}
      </section>

      <section class="dala-section" style="border-top:1px solid var(--hairline)">
        <div class="dala-split" style="align-items:end;margin-bottom:24px">
          <div>
            <span class="eyebrow">04 · SIK SORULAN SORULAR</span>
            <h2 class="dala-heading-lg" style="margin-bottom:0">Merak edilenler.</h2>
          </div>
          <div style="text-align:right">
            <button class="btn-ghost" data-nav="/faq">Tüm Soruları Gör →</button>
          </div>
        </div>
        <div class="faq-list">
          ${FAQ_DATA.slice(0, 4).map((item, idx) => `
            <details class="faq-item" ${idx === 0 ? 'open' : ''}>
              <summary>${escapeHtml(item.q)}</summary>
              <div class="faq-answer">${escapeHtml(item.a)}</div>
            </details>
          `).join('')}
        </div>
      </section>

      <section class="dala-section" style="border-top:1px solid var(--hairline)">
        <div class="dala-split" style="align-items:center">
          <div>
            <span class="eyebrow">HEMEN DENEYİN</span>
            <h2 class="dala-heading-lg">İlk canlı teklifinizi 60 saniyede mühürleyin.</h2>
          </div>
          <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:center">
            <button class="btn-iris" data-nav="/register">Ücretsiz Hesap Oluştur →</button>
            <button class="btn-ghost" data-nav="/contact">İletişim &amp; Bülten</button>
          </div>
        </div>
      </section>
    </main>
  `;
}

function renderAuthForm(mode) {
  const isReg = mode === 'register';
  return `
    <main class="container" style="max-width:480px;padding-top:2.5rem">
      <div class="card card-gold">
        <div class="badge badge-emerald" style="margin-bottom:0.6rem">🔒 Güvenli Kimlik Doğrulama (Scrypt + CSRF)</div>
        <h1 style="margin:0 0 0.35rem;font-size:1.4rem">${isReg ? 'Ücretsiz MIHENK Hesabı Oluştur' : 'MIHENK Komuta Merkezine Giriş'}</h1>
        <p style="margin:0 0 1.2rem;font-size:0.85rem;color:var(--text-muted)">
          ${isReg ? 'Güçlü şifre kuralı: en az 10 karakter, 1 büyük harf, 1 küçük harf ve 1 rakam.' : 'Tekliflerinizi, canlı X-Ray radarını ve gelir yönetiminizi açın.'}
        </p>

        <form id="auth-form" data-auth-mode="${mode}">
          ${isReg ? `
            <div class="field"><label>Ad Soyad *</label><input class="input" name="name" required placeholder="Örn: Ahmet Yılmaz" /></div>
            <div class="field"><label>Şirket / Ajans</label><input class="input" name="company" placeholder="Örn: Nova Dijital" /></div>
          ` : ''}
          <div class="field"><label>E-Posta *</label><input class="input" type="email" name="email" required placeholder="ad@sirket.com" /></div>
          <div class="field"><label>Şifre *</label><input class="input" type="password" name="password" required minlength="${isReg ? '10' : '6'}" placeholder="••••••••••" /></div>
          <div style="margin:12px 0">
            ${renderKvkkPurposeNotice(isReg
              ? 'Ad-soyad, şirket ve e-posta bilgileriniz yalnızca MIHENK hesabınızı oluşturmak, teklif odalarınızı yönetmek ve oturum güvenliğinizi sağlamak amacıyla işlenir.'
              : 'E-posta adresiniz yalnızca kimlik doğrulama ve yetkisiz erişim koruması amacıyla işlenir.')}
          </div>
          <button class="btn-iris" type="submit" style="width:100%">
            ${isReg ? 'Hesabı Oluştur ve Başla' : 'Güvenli Giriş Yap'}
          </button>
        </form>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:1rem;font-size:0.82rem;color:var(--text-muted);flex-wrap:wrap;gap:0.5rem">
          ${isReg
            ? `<a href="/login" data-nav="/login">Zaten hesabınız var mı? Giriş Yap</a>`
            : `<a href="/register" data-nav="/register">Ücretsiz Kayıt Ol</a><a href="/forgot-password" data-nav="/forgot-password">Şifremi Unuttum</a>`}
        </div>
      </div>
    </main>
  `;
}

function renderForgotForm() {
  return `
    <main class="container" style="max-width:480px;padding-top:2.5rem">
      <div class="card card-gold">
        <h1 style="margin:0 0 0.35rem;font-size:1.35rem">Süreli Şifre Sıfırlama Talebi</h1>
        <p style="margin:0 0 1rem;font-size:0.84rem;color:var(--text-muted)">
          E-posta adresinizi girin. 15 dakika geçerli, tek kullanımlık sıfırlama bağlantısı oluşturulur.
        </p>
        <form id="forgot-form">
          <div class="field"><label>Kayıtlı E-Posta *</label><input class="input" type="email" name="email" required placeholder="ad@sirket.com" /></div>
          <button class="btn btn-gold" type="submit" style="width:100%">Sıfırlama Bağlantısı Oluştur</button>
        </form>
        ${state.forgotResult ? `
          <div class="feed-item" style="margin-top:1rem;border-color:var(--emerald)">
            <div>${escapeHtml(state.forgotResult.message)}</div>
            ${state.forgotResult.devResetToken ? `
              <div style="margin-top:0.5rem">
                <button class="btn btn-emerald btn-sm" data-nav="/reset-password?token=${encodeURIComponent(state.forgotResult.devResetToken)}">
                  Sıfırlama Sayfasına Git (15 dk geçerli) →
                </button>
              </div>
            ` : ''}
          </div>
        ` : ''}
        <div style="margin-top:1rem;text-align:center;font-size:0.82rem"><a href="/login" data-nav="/login">← Girişe Dön</a></div>
      </div>
    </main>
  `;
}

function renderResetForm() {
  return `
    <main class="container" style="max-width:480px;padding-top:2.5rem">
      <div class="card card-gold">
        <h1 style="margin:0 0 0.35rem;font-size:1.35rem">Yeni Güçlü Şifre Belirle</h1>
        <p style="margin:0 0 1rem;font-size:0.84rem;color:var(--text-muted)">
          Şifreniz en az 10 karakter, 1 büyük harf, 1 küçük harf ve 1 rakam içermelidir. Sıfırlama sonrası tüm eski oturumlar iptal edilir.
        </p>
        <form id="reset-form">
          <div class="field"><label>Sıfırlama Token *</label><input class="input mono" name="token" value="${escapeHtml(state.resetTokenParam)}" required /></div>
          <div class="field"><label>Yeni Şifre *</label><input class="input" type="password" name="newPassword" required minlength="10" /></div>
          <button class="btn btn-gold" type="submit" style="width:100%">Şifreyi Güncelle</button>
        </form>
      </div>
    </main>
  `;
}

function renderAdmin() {
  const data = state.adminData;
  if (!data) return `<main class="container"><div class="card">Yönetim verileri yükleniyor...</div></main>`;
  const { kpis, users, settings } = data;

  return `
    <main class="container">
      <div class="card card-gold" style="margin-bottom:1.25rem">
        <h1 style="margin:0 0 0.3rem;font-size:1.4rem">Platform Sahibi Gelir, Tahsilat & Güvenlik Merkezi</h1>
        <p style="margin:0;font-size:0.88rem;color:var(--text-muted)">
          Yalnızca HTTPS ödeme linkleri (<code class="mono">https://</code>) kabul edilir. Tüm şüpheli XSS/SQLi/CSRF/Brute-Force denemeleri altta canlı izlenir.
        </p>
      </div>

      <section class="kpi-grid">
        <div class="card card-gold"><div class="kpi-label">Gerçek Aylık SaaS Geliri (MRR)</div><div class="kpi-value mono" style="color:var(--emerald)">${escapeHtml(formatMoney(kpis.platformMrrTry, 'TRY'))}</div><div class="kpi-sub">${kpis.proUsers} Pro + ${kpis.agencyUsers} Ajans Abonesi</div></div>
        <div class="card"><div class="kpi-label">Toplam Kayıtlı Kullanıcı</div><div class="kpi-value mono">${kpis.totalUsers}</div><div class="kpi-sub">${kpis.freeUsers} Ücretsiz Kullanıcı</div></div>
        <div class="card"><div class="kpi-label">Platformdaki Toplam Teklif</div><div class="kpi-value mono">${kpis.totalDeals}</div></div>
        <div class="card"><div class="kpi-label">Mühürlenen Anlaşma</div><div class="kpi-value mono" style="color:var(--gold-bright)">${kpis.totalSeals}</div></div>
      </section>

      <div class="dash-layout" style="margin-bottom:1.25rem">
        <div class="card">
          <h2 class="section-title" style="margin-bottom:0.85rem">Kayıtlı Kullanıcılar & Abonelik Aktivasyonu</h2>
          <div style="overflow-x:auto">
            <table class="data-table">
              <thead><tr><th>Kullanıcı</th><th>Teklif / Mühür</th><th>Plan</th><th>Yönet</th></tr></thead>
              <tbody>
                ${users.map((u) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(u.name)}</strong> ${u.role === 'owner' ? '<span class="badge badge-gold">SAHİP</span>' : ''}<br />
                      <span style="font-size:0.76rem;color:var(--text-muted)">${escapeHtml(u.email)}</span>
                    </td>
                    <td class="mono">${u.deal_count} / ${u.sealed_count}</td>
                    <td><span class="badge ${u.plan === 'agency' ? 'badge-emerald' : u.plan === 'pro' ? 'badge-gold' : ''}">${escapeHtml(u.plan.toUpperCase())}</span></td>
                    <td>
                      <div style="display:flex;gap:0.35rem;flex-wrap:wrap">
                        <button class="btn btn-sm" data-set-plan="${escapeHtml(u.id)}" data-plan-val="free">Free</button>
                        <button class="btn btn-gold btn-sm" data-set-plan="${escapeHtml(u.id)}" data-plan-val="pro">Pro</button>
                        <button class="btn btn-emerald btn-sm" data-set-plan="${escapeHtml(u.id)}" data-plan-val="agency">Agency</button>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <aside class="side-stack">
          <div class="card card-gold">
            <h2 class="section-title" style="margin-bottom:0.85rem">Ödeme Linkleri, SEO & Analytics Ayarları</h2>
            <form id="admin-settings-form">
              <div class="field"><label>Pro Plan Ödeme Linki (Yalnızca https://)</label><input class="input" name="pro_checkout_url" value="${escapeHtml(settings.pro_checkout_url)}" placeholder="https://www.shopier.com/..." /></div>
              <div class="field"><label>Ajans Plan Ödeme Linki (Yalnızca https://)</label><input class="input" name="agency_checkout_url" value="${escapeHtml(settings.agency_checkout_url)}" placeholder="https://www.shopier.com/..." /></div>
              <div class="field"><label>Havale / EFT IBAN</label><input class="input mono" name="owner_iban" value="${escapeHtml(settings.owner_iban)}" placeholder="TR00 0000 ..." /></div>
              <div class="field"><label>WhatsApp Onay Hattı (Yalnızca https://wa.me/...)</label><input class="input" name="support_whatsapp" value="${escapeHtml(settings.support_whatsapp)}" placeholder="https://wa.me/90..." /></div>
              <div class="grid-2">
                <div class="field"><label>Pro Fiyatı (TRY)</label><input class="input mono" type="number" name="pro_price_try" value="${escapeHtml(settings.pro_price_try)}" /></div>
                <div class="field"><label>Ajans Fiyatı (TRY)</label><input class="input mono" type="number" name="agency_price_try" value="${escapeHtml(settings.agency_price_try)}" /></div>
              </div>
              <div class="field"><label>Google Analytics 4 Ölçüm Kimliği (GA4)</label><input class="input mono" name="ga_measurement_id" value="${escapeHtml(settings.ga_measurement_id || '')}" placeholder="G-XXXXXXXXXX" /></div>
              <div class="field"><label>Google Search Console Doğrulama Kodu (content=...)</label><input class="input mono" name="google_site_verification" value="${escapeHtml(settings.google_site_verification || '')}" placeholder="google-site-verification kodu" /></div>
              <div class="field"><label>Bing Webmaster Doğrulama Kodu (msvalidate.01)</label><input class="input mono" name="bing_site_verification" value="${escapeHtml(settings.bing_site_verification || '')}" placeholder="Bing doğrulama kodu" /></div>
              <div style="display:flex;gap:0.65rem;flex-wrap:wrap;font-size:0.78rem;margin-bottom:0.8rem">
                <a href="/robots.txt" target="_blank" rel="noopener">robots.txt Görüntüle →</a>
                <a href="/sitemap.xml" target="_blank" rel="noopener">sitemap.xml Görüntüle →</a>
              </div>
              <button type="submit" class="btn btn-gold" style="width:100%">Ayarları Kaydet ve Canlı Yayınla</button>
            </form>
          </div>

          <div class="card">
            <h2 class="section-title" style="margin-bottom:0.75rem">Yönetici Şifresini Güncelle</h2>
            <form id="change-password-form">
              <div class="field"><label>Mevcut Şifre</label><input class="input" type="password" name="currentPassword" required /></div>
              <div class="field"><label>Yeni Güçlü Şifre (min 10 karakter)</label><input class="input" type="password" name="newPassword" required minlength="10" /></div>
              <button type="submit" class="btn btn-emerald" style="width:100%">Şifreyi Güvenle Değiştir</button>
            </form>
          </div>
        </aside>
      </div>

      <div class="card" style="margin-top:24px">
        <div class="section-header">
          <h2 class="section-title">⚖️ Telif (5846 FSEK) &amp; Kullanıcı İçeriği Bildirimleri</h2>
          <span class="badge badge-saffron">${(state.adminData?.reports || []).filter((r) => r.status === 'open').length} Açık Bildirim</span>
        </div>
        ${(state.adminData?.reports || []).length === 0 ? `<p style="color:var(--text-muted);font-size:14px">Henüz telif veya kullanıcı içeriği bildirimi bulunmuyor.</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Kod</th><th>Tür</th><th>Hedef</th><th>Bildiren</th><th>Durum</th><th>İşlem</th></tr></thead>
              <tbody>
                ${(state.adminData?.reports || []).map((r) => `
                  <tr>
                    <td class="mono">${escapeHtml(r.id)}</td>
                    <td><span class="badge badge-saffron">${escapeHtml(r.report_type)}</span></td>
                    <td class="mono" style="font-size:12px">${escapeHtml(r.target_deal_slug || r.target_url || '-')}</td>
                    <td>${escapeHtml(r.reporter_name)} (${escapeHtml(r.reporter_email)})<div style="font-size:12px;color:var(--color-ash-gray)">${escapeHtml(r.reason)}</div></td>
                    <td><span class="badge ${r.status === 'open' ? 'badge-danger' : 'badge-verdant'}">${escapeHtml(r.status)}</span></td>
                    <td>
                      ${r.status === 'open' ? `
                        <div style="display:flex;gap:6px;flex-wrap:wrap">
                          <button class="btn btn-danger btn-sm" data-report-action="takedown" data-report-id="${escapeHtml(r.id)}">İçeriği Kaldır</button>
                          <button class="btn btn-sm" data-report-action="dismiss" data-report-id="${escapeHtml(r.id)}">Reddet</button>
                        </div>
                      ` : `<span style="font-size:12px;color:var(--color-ash-gray)">${escapeHtml(r.admin_note || 'Tamamlandı')}</span>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="card" style="margin-top:24px">
        <div class="section-header">
          <h2 class="section-title">🛡️ Güvenlik &amp; Şüpheli Hareket İzleyici (Audit Log)</h2>
          <span class="badge badge-emerald">Son ${state.securityLogs.length} Olay</span>
        </div>
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead><tr><th>Önem</th><th>Olay</th><th>IP</th><th>Yol</th><th>Zaman</th></tr></thead>
            <tbody>
              ${state.securityLogs.slice(0, 25).map((log) => `
                <tr>
                  <td><span class="badge ${log.severity === 'high' ? 'badge-crimson' : log.severity === 'medium' ? 'badge-amber' : 'badge-emerald'}">${escapeHtml(log.severity.toUpperCase())}</span></td>
                  <td class="mono">${escapeHtml(log.event_type)}</td>
                  <td class="mono">${escapeHtml(log.ip)}</td>
                  <td class="mono" style="font-size:0.76rem">${escapeHtml(log.path)}</td>
                  <td class="mono" style="font-size:0.74rem;color:var(--text-muted)">${escapeHtml(log.created_at)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  `;
}

function renderProbRing(pct, status) {
  const r = 25; const c = 2 * Math.PI * r;
  const offset = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
  const color = status === 'sealed' ? '#000000' : pct >= 70 ? '#101828' : '#e42b0c';
  return `
    <div class="prob-ring">
      <svg width="64" height="64" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="${r}" stroke="#e5e7eb" stroke-width="5" fill="none" />
        <circle cx="32" cy="32" r="${r}" stroke="${color}" stroke-width="5" fill="none" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 32 32)" />
      </svg>
      <span class="mono" style="color:${color}">${pct}%</span>
    </div>
  `;
}

function renderDashboard() {
  const dash = state.dashboard;
  if (!dash) return `<main class="container"><div class="card">Yükleniyor / Loading...</div></main>`;
  const { kpis, deals } = dash;
  const xray = state.xrayData;

  return `
    <main class="container">
      <section class="kpi-grid">
        <div class="card card-gold"><div class="kpi-label">${escapeHtml(t('kpiSealed'))}</div><div class="kpi-value mono">${escapeHtml(formatCurrencyMap(kpis.sealedRevenueByCurrency))}</div><div class="kpi-sub">${kpis.sealedCount} / ${kpis.totalDeals} ${escapeHtml(t('status_sealed'))}</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('kpiPipeline'))}</div><div class="kpi-value mono">${escapeHtml(formatCurrencyMap(kpis.activePipelineByCurrency))}</div><div class="kpi-sub">${kpis.activeCount} ${escapeHtml(t('status_live'))}</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('kpiCloseProb'))}</div><div class="kpi-value mono" style="color:var(--emerald)">%${kpis.avgCloseProbability}</div><div class="kpi-sub">X-Ray Behavioral Score</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('kpiProtected'))}</div><div class="kpi-value mono" style="color:var(--gold-bright)">${kpis.guardrailProtectedCount}</div><div class="kpi-sub">Margin Floor Locked</div></div>
      </section>

      <div class="dash-layout">
        <div>
          <div class="section-header">
            <h2 class="section-title">${escapeHtml(t('dealsHeading'))}</h2>
            <button class="btn btn-gold" data-nav="/forge">${escapeHtml(t('newDealBtn'))}</button>
          </div>
          ${deals.length === 0 ? `
            <div class="card card-gold"><p style="margin:0 0 0.8rem">Henüz bir canlı teklif odanız yok.</p><button class="btn btn-gold" data-nav="/forge">${escapeHtml(t('newDealBtn'))}</button></div>
          ` : `
            <div class="deal-list">
              ${deals.map((d) => {
                const statusBadgeClass = d.status === 'sealed' ? 'badge-emerald' : d.status === 'negotiating' ? 'badge-gold' : 'badge';
                const tempClass = d.telemetry.temperature === 'hot' || d.telemetry.temperature === 'sealed' ? 'badge-emerald' : d.telemetry.temperature === 'warm' ? 'badge-amber' : 'badge-crimson';
                return `
                  <article class="deal-card ${state.selectedXrayId === d.id ? 'selected' : ''}">
                    <div class="deal-card-top">
                      <div>
                        <h3 class="deal-title">${escapeHtml(d.title)}</h3>
                        <div class="deal-meta">${escapeHtml(d.client_company || d.client_name || 'B2B Müşteri')} • <span class="mono">${escapeHtml(formatMoney(d.pricingRange.minTotal, d.currency))} – ${escapeHtml(formatMoney(d.pricingRange.maxTotal, d.currency))}</span> • Floor: <span class="mono" style="color:var(--gold)">${escapeHtml(formatMoney(d.min_margin_floor, d.currency))}</span></div>
                        <div class="badge-row">
                          <span class="badge ${statusBadgeClass}">${escapeHtml(t(`status_${d.status}`))}</span>
                          <span class="badge ${tempClass}">${escapeHtml(t(`temp_${d.telemetry.temperature}`))}</span>
                          ${d.unlocked_offer ? `<span class="badge badge-emerald">Shield Active</span>` : ''}
                          ${d.latestSealId ? `<span class="badge badge-gold mono">${escapeHtml(d.latestSealId)}</span>` : ''}
                        </div>
                      </div>
                      ${renderProbRing(d.telemetry.closeProbability, d.status)}
                    </div>
                    <div class="deal-actions">
                      <button class="btn btn-gold btn-sm" data-nav="/deal/${escapeHtml(d.slug)}">${escapeHtml(t('openBuyerRoom'))}</button>
                      <button class="btn btn-sm" data-nav="/deal/${escapeHtml(d.slug)}?demo=1">${escapeHtml(t('openDemoRoom'))}</button>
                      <button class="btn btn-sm" data-xray="${escapeHtml(d.id)}">${escapeHtml(t('inspectXray'))}</button>
                      <button class="btn btn-sm" data-copy="/deal/${escapeHtml(d.slug)}">${escapeHtml(t('copyLink'))}</button>
                      ${d.latestSealId ? `<button class="btn btn-emerald btn-sm" data-nav="/verify/${escapeHtml(d.latestSealId)}">${escapeHtml(t('viewSeal'))}</button>` : ''}
                      <button class="btn btn-danger btn-sm" data-delete-deal="${escapeHtml(d.id)}">${escapeHtml(t('deleteDeal'))}</button>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <aside class="side-stack">
          <div class="card card-gold"><h2 class="section-title" style="margin-bottom:0.85rem">${escapeHtml(t('xrayTitle'))}</h2>${!xray ? `<p style="color:var(--text-muted);font-size:0.86rem">${escapeHtml(t('xraySelectHint'))}</p>` : renderXrayPanel(xray)}</div>
          <div class="card">
            <h2 class="section-title" style="margin-bottom:0.75rem">${escapeHtml(t('feedHeading'))}</h2>
            <div class="feed-list">
              ${state.liveFeed.length === 0 ? `<div style="color:var(--text-muted);font-size:0.84rem">${escapeHtml(t('feedEmpty'))}</div>` : state.liveFeed.map((ev) => `<div class="feed-item"><div class="feed-item-top"><span style="color:var(--gold-bright)">${escapeHtml(ev.type.toUpperCase())}</span><span class="mono" style="color:var(--text-dim);font-size:0.74rem">${escapeHtml(ev.ts)}</span></div><div style="margin-top:0.2rem">${escapeHtml(ev.title)}</div><div style="color:var(--text-muted);font-size:0.76rem">${escapeHtml(ev.detail)}</div></div>`).join('')}
            </div>
          </div>
        </aside>
      </div>
    </main>
  `;
}

function renderXrayPanel(xray) {
  const { deal, telemetry } = xray;
  const maxDwell = Math.max(1000, ...Object.values(telemetry.sectionDwell || {}));
  const sectionLabels = { scope: state.lang === 'tr' ? 'Kapsam Modülleri' : 'Scope Modules', timeline: state.lang === 'tr' ? 'Teslimat Hızı' : 'Delivery Speed', payment: state.lang === 'tr' ? 'Ödeme Planı' : 'Payment Plan', summary: state.lang === 'tr' ? 'Fiyat Özeti' : 'Deal Summary' };
  return `
    <div style="font-weight:700;margin-bottom:0.65rem">${escapeHtml(deal.title)}</div>
    <div class="grid-2" style="gap:0.6rem;margin-bottom:1rem">
      <div class="feed-item"><div style="font-size:0.72rem;color:var(--text-muted)">${escapeHtml(t('closeProbLabel'))}</div><div class="mono" style="font-size:1.2rem;font-weight:800;color:var(--emerald)">%${telemetry.closeProbability}</div></div>
      <div class="feed-item"><div style="font-size:0.72rem;color:var(--text-muted)">${escapeHtml(t('hesitationLabel'))}</div><div class="mono" style="font-size:1.2rem;font-weight:800;color:var(--amber)">${telemetry.hesitationScore}/100</div></div>
      <div class="feed-item"><div style="font-size:0.72rem;color:var(--text-muted)">${escapeHtml(t('dwellLabel'))}</div><div class="mono" style="font-weight:700">${telemetry.totalDwellSec}s</div></div>
      <div class="feed-item"><div style="font-size:0.72rem;color:var(--text-muted)">${escapeHtml(t('togglesLabel'))} / ${escapeHtml(t('exitsLabel'))}</div><div class="mono" style="font-weight:700">${telemetry.toggleFlips} / ${telemetry.exitIntents}</div></div>
    </div>
    <div style="margin-bottom:1rem">
      ${['scope', 'payment', 'timeline', 'summary'].map((sec) => {
        const ms = telemetry.sectionDwell?.[sec] || 0;
        const pct = Math.round((ms / maxDwell) * 100);
        return `<div class="dwell-bar-row"><div class="dwell-bar-head"><span>${escapeHtml(sectionLabels[sec])}</span><span class="mono">${Math.round(ms / 1000)}s</span></div><div class="dwell-track"><div class="dwell-fill" style="width:${pct}%"></div></div></div>`;
      }).join('')}
    </div>
    <div style="font-size:0.8rem;font-weight:700;margin-bottom:0.45rem">${escapeHtml(t('objectionsHeading'))}</div>
    ${telemetry.objections.length === 0 ? `<p style="font-size:0.8rem;color:var(--text-muted);margin-top:0">${escapeHtml(t('noObjections'))}</p>` : telemetry.objections.map((ob) => `<div class="feed-item" style="margin-bottom:0.45rem;border-color:${ob.severity === 'high' ? 'rgba(244,91,105,0.4)' : 'rgba(227,184,102,0.3)'}"><div style="font-weight:700;color:${ob.severity === 'high' ? 'var(--crimson)' : 'var(--gold-bright)'}">${escapeHtml(state.lang === 'tr' ? ob.title_tr : ob.title_en)}</div><div style="font-size:0.76rem;color:var(--text-muted)">${escapeHtml(state.lang === 'tr' ? ob.detail_tr : ob.detail_en)}</div></div>`).join('')}
    <div style="margin-top:0.85rem;padding:0.75rem;border-radius:var(--radius-sm);background:var(--emerald-soft);border:1px solid rgba(47,211,154,0.3)"><div style="font-size:0.73rem;font-weight:700;color:var(--emerald);text-transform:uppercase">${escapeHtml(t('recommendedHeading'))}</div><div style="font-size:0.82rem;margin-top:0.25rem">${escapeHtml(state.lang === 'tr' ? telemetry.recommendedAction.tr : telemetry.recommendedAction.en)}</div></div>
  `;
}

function renderForge() {
  if (!state.forgeForm) initForgeTemplate('ai');
  const f = state.forgeForm;
  const isFree = state.user?.plan === 'free';
  const reqSum = f.deliverables.filter((d) => d.required).reduce((s, d) => s + Number(d.price || 0), 0);
  const allSum = f.deliverables.reduce((s, d) => s + Number(d.price || 0), 0);

  return `
    <main class="container" style="max-width:1040px">
      <div class="card card-gold" style="margin-bottom:1.25rem">
        <h1 style="margin:0 0 0.35rem;font-size:1.45rem">${escapeHtml(t('forgeTitle'))}</h1>
        <p style="margin:0 0 1rem;color:var(--text-muted);font-size:0.9rem">${escapeHtml(t('forgeSubtitle'))}</p>
        <div style="font-size:0.8rem;font-weight:700;margin-bottom:0.45rem;color:var(--gold-bright)">${escapeHtml(t('templatesLabel'))}</div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap">
          <button class="btn btn-sm" data-tpl="ai">${escapeHtml(t('tplAi'))}</button>
          <button class="btn btn-sm" data-tpl="saas">${escapeHtml(t('tplSaas'))}</button>
          <button class="btn btn-sm" data-tpl="agency">${escapeHtml(t('tplAgency'))}</button>
          <button class="btn btn-sm" data-tpl="consulting">${escapeHtml(t('tplConsulting'))}</button>
        </div>
      </div>

      <form id="forge-form">
        <div class="card" style="margin-bottom:1.1rem">
          <h2 class="section-title" style="margin-bottom:0.9rem">${escapeHtml(t('dealBasics'))}</h2>
          <div class="field"><label>${escapeHtml(t('fieldTitle'))}</label><input class="input" data-forge="title" value="${escapeHtml(f.title)}" required /></div>
          <div class="field"><label>${escapeHtml(t('fieldSubtitle'))}</label><input class="input" data-forge="subtitle" value="${escapeHtml(f.subtitle)}" /></div>
          <div class="grid-2">
            <div class="field"><label>${escapeHtml(t('fieldSellerName'))}</label><input class="input" data-forge="seller_name" value="${escapeHtml(f.seller_name)}" required /></div>
            <div class="field"><label>${escapeHtml(t('fieldSellerCompany'))}</label><input class="input" data-forge="seller_company" value="${escapeHtml(f.seller_company)}" required /></div>
            <div class="field"><label>${escapeHtml(t('fieldClientName'))}</label><input class="input" data-forge="client_name" value="${escapeHtml(f.client_name)}" placeholder="Örn: Ahmet Yılmaz" /></div>
            <div class="field"><label>${escapeHtml(t('fieldClientCompany'))}</label><input class="input" data-forge="client_company" value="${escapeHtml(f.client_company)}" placeholder="Örn: Nova Teknoloji A.Ş." /></div>
            <div class="field"><label>${escapeHtml(t('fieldCurrency'))}</label><select class="select" data-forge="currency"><option value="TRY" ${f.currency === 'TRY' ? 'selected' : ''}>TRY (₺)</option><option value="USD" ${f.currency === 'USD' ? 'selected' : ''}>USD ($)</option><option value="EUR" ${f.currency === 'EUR' ? 'selected' : ''}>EUR (€)</option></select></div>
            <div class="field"><label style="color:var(--gold-bright)">${escapeHtml(t('fieldFloor'))}</label><input class="input mono" type="number" min="0" data-forge="min_margin_floor" value="${escapeHtml(f.min_margin_floor)}" required /></div>
          </div>
          <div class="field"><label>${escapeHtml(t('fieldPaymentInfo'))}</label><input class="input" data-forge="payment_instructions" value="${escapeHtml(f.payment_instructions)}" /></div>
        </div>

        <div class="card" style="margin-bottom:1.1rem">
          <div class="section-header"><h2 class="section-title">${escapeHtml(t('deliverablesTitle'))}</h2><button type="button" class="btn btn-sm" id="add-module-btn">${escapeHtml(t('addModuleBtn'))}</button></div>
          ${f.deliverables.map((m, idx) => `
            <div class="module-editor-row">
              <div><input class="input" placeholder="${escapeHtml(t('modTitle'))}" data-mod="${idx}" data-mod-field="title" value="${escapeHtml(m.title)}" required /><input class="input" style="margin-top:0.35rem;font-size:0.8rem" placeholder="${escapeHtml(t('modDesc'))}" data-mod="${idx}" data-mod-field="description" value="${escapeHtml(m.description)}" /></div>
              <input class="input mono" type="number" min="0" placeholder="${escapeHtml(t('modPrice'))}" data-mod="${idx}" data-mod-field="price" value="${escapeHtml(m.price)}" required />
              <input class="input mono" type="number" min="1" placeholder="${escapeHtml(t('modDays'))}" data-mod="${idx}" data-mod-field="days" value="${escapeHtml(m.days)}" required />
              <label style="display:flex;align-items:center;gap:0.35rem;font-size:0.78rem;white-space:nowrap"><input type="checkbox" data-mod="${idx}" data-mod-field="required" ${m.required ? 'checked' : ''} /> ${escapeHtml(t('modRequired'))}</label>
              <button type="button" class="btn btn-danger btn-sm" data-remove-mod="${idx}">✕</button>
            </div>
          `).join('')}
          <div style="margin-top:0.75rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;font-size:0.84rem;color:var(--text-muted)">
            <span>Min Core: <strong class="mono" style="color:var(--text)">${escapeHtml(formatMoney(reqSum, f.currency))}</strong> • Max Scope: <strong class="mono" style="color:var(--gold-bright)">${escapeHtml(formatMoney(allSum, f.currency))}</strong></span>
            <span>Taban Marj Koruması: <strong class="mono" style="color:var(--emerald)">${escapeHtml(formatMoney(f.min_margin_floor, f.currency))}</strong></span>
          </div>
        </div>

        <div class="card card-gold" style="margin-bottom:1.1rem">
          <div class="section-header" style="margin-bottom:0.35rem"><h2 class="section-title">${escapeHtml(t('guardrailTitle'))}</h2>${isFree ? `<span class="badge badge-amber">PRO ÖZELLİK</span>` : ''}</div>
          <p style="margin:0 0 0.9rem;font-size:0.84rem;color:var(--text-muted)">${escapeHtml(t('guardrailDesc'))}</p>
          <div style="display:flex;gap:1.25rem;flex-wrap:wrap;margin-bottom:0.85rem">
            <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.86rem;font-weight:600"><input type="checkbox" data-guard="enabled" ${f.guardrails.enabled ? 'checked' : ''} /> ${escapeHtml(t('guardrailEnable'))}</label>
            <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.86rem"><input type="checkbox" data-guard="onExitIntent" ${f.guardrails.onExitIntent ? 'checked' : ''} /> ${escapeHtml(t('guardrailExit'))}</label>
            <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.86rem"><input type="checkbox" data-guard="waivePaymentFee" ${f.guardrails.waivePaymentFee ? 'checked' : ''} /> ${escapeHtml(t('guardrailWaiveFee'))}</label>
          </div>
          <div class="grid-2">
            <div class="field"><label>${escapeHtml(t('guardrailFlips'))}</label><input class="input mono" type="number" min="1" data-guard="minToggleFlips" value="${escapeHtml(f.guardrails.minToggleFlips)}" /></div>
            <div class="field"><label>${escapeHtml(t('guardrailSeconds'))}</label><input class="input mono" type="number" min="10" data-guard="minHesitationSeconds" value="${escapeHtml(f.guardrails.minHesitationSeconds)}" /></div>
            <div class="field"><label>${escapeHtml(t('guardrailDiscount'))}</label><input class="input mono" type="number" min="0" max="20" data-guard="discountPercent" value="${escapeHtml(f.guardrails.discountPercent)}" /></div>
            <div class="field"><label>${escapeHtml(t('guardrailBonus'))}</label><input class="input" data-guard="bonusLabel_tr" value="${escapeHtml(f.guardrails.bonusLabel_tr)}" /></div>
          </div>
        </div>
        <button type="submit" class="btn btn-gold" style="width:100%;padding:0.9rem;font-size:1rem">${escapeHtml(t('publishDealBtn'))}</button>
      </form>
    </main>
  `;
}

function renderBuyerRoom() {
  const data = state.buyerData;
  if (!data) return `<main class="buyer-shell"><div class="card">Anlaşma odası yükleniyor...</div></main>`;
  const { deal, seal } = data;
  const pricing = state.buyerPricing;
  const isSealed = deal.status === 'sealed' && seal;

  if (isSealed) {
    const buyerNote = seal.payload?.buyer?.note || '';
    return `
      <main class="buyer-shell">
        <div class="seal-certificate">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1rem">
            <div>
              <div class="badge badge-emerald" style="margin-bottom:0.65rem">${escapeHtml(t('verifyValidBanner'))}</div>
              <h1 style="margin:0 0 0.3rem;font-size:1.45rem">${escapeHtml(deal.title)}</h1>
              <div style="color:var(--text-muted);font-size:0.88rem">${escapeHtml(deal.seller_company)} ↔ ${escapeHtml(seal.buyerCompany || seal.buyerName)}</div>
            </div>
            <div style="text-align:right">
              <div class="mono" style="font-size:1.55rem;font-weight:800;color:var(--emerald)">${escapeHtml(formatMoney(seal.finalTotal, seal.currency))}</div>
              <div class="mono" style="font-size:0.8rem;color:var(--gold-bright)">${escapeHtml(seal.sealId)}</div>
            </div>
          </div>
          ${buyerNote ? `<div class="feed-item" style="margin-top:0.85rem"><strong>Alıcı Notu:</strong> ${escapeHtml(buyerNote)}</div>` : ''}
          <div style="margin:1.25rem 0"><div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:0.35rem">SHA-256 Kriptografik Parmak İzi</div><div class="hash-box">${escapeHtml(seal.sha256Hash)}</div></div>
          <div class="grid-2" style="margin-bottom:1.2rem">
            <div class="card"><div style="font-weight:700;margin-bottom:0.5rem">Mühürlenen Kapsam</div>${(seal.payload?.deliverables || []).map((item) => `<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:0.3rem 0;border-bottom:1px solid var(--border)"><span>${escapeHtml(item.title)}</span><span class="mono">${escapeHtml(formatMoney(item.price, seal.currency))}</span></div>`).join('')}</div>
            <div class="card"><div style="font-weight:700;margin-bottom:0.5rem">${escapeHtml(t('buyerScheduleHeading'))}</div>${(seal.payload?.paymentSchedule || []).map((step) => `<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:0.3rem 0;border-bottom:1px solid var(--border)"><span>${escapeHtml(state.lang === 'tr' ? step.timing_tr : step.timing_en)} (${step.percent}%)</span><span class="mono">${escapeHtml(formatMoney(step.amount, seal.currency))}</span></div>`).join('')}</div>
          </div>
          <div style="display:flex;gap:0.65rem;flex-wrap:wrap" class="no-print"><button class="btn btn-gold" id="print-contract-btn">${escapeHtml(t('printBtn'))}</button><button class="btn btn-emerald" data-nav="/verify/${escapeHtml(seal.sealId)}">${escapeHtml(t('viewSeal'))}</button></div>
        </div>
        <div class="user-content-notice no-print">
          <span>Bu anlaşma odası içeriği ilgili satıcı kullanıcı (<strong>${escapeHtml(deal.seller_company)}</strong>) tarafından oluşturulmuştur.</span>
          <a href="/report?slug=${encodeURIComponent(deal.slug)}&target=${encodeURIComponent(window.location.href)}" data-nav="/report?slug=${encodeURIComponent(deal.slug)}">Telif (5846 FSEK) / İçeriği Bildir →</a>
        </div>
        <div class="viral-footer no-print"><a href="/register" data-nav="/register">${escapeHtml(t('poweredBy'))} →</a></div>
      </main>
    `;
  }

  const selectedSet = new Set(state.buyerSelection.selectedIds);
  const offer = deal.unlocked_offer;

  return `
    <main class="buyer-shell">
      ${state.isDemo ? `
        <div class="demo-console no-print">
          <div><strong style="color:var(--gold-bright)">${escapeHtml(t('demoBarTitle'))}:</strong> <span style="color:var(--text-muted)">Otonom kalkanı ve X-Ray sinyallerini canlı tetikleyin.</span></div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap"><button class="btn btn-gold btn-sm" id="demo-exit-btn">${escapeHtml(t('demoTriggerExit'))}</button><button class="btn btn-sm" id="demo-toggle-btn">${escapeHtml(t('demoTriggerToggle'))}</button></div>
        </div>
      ` : ''}

      <section class="buyer-hero">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1rem">
          <div>
            <div class="badge badge-gold" style="margin-bottom:0.6rem">${escapeHtml(deal.seller_company)} • ${escapeHtml(deal.seller_name)}</div>
            <h1 style="margin:0 0 0.4rem;font-size:1.55rem">${escapeHtml(deal.title)}</h1>
            <p style="margin:0;color:var(--text-muted);max-width:740px">${escapeHtml(deal.subtitle)}</p>
          </div>
          ${deal.client_company || deal.client_name ? `<div class="badge" style="padding:0.45rem 0.85rem">${escapeHtml(deal.client_company || deal.client_name)}</div>` : ''}
        </div>
      </section>

      ${offer ? `
        <div class="offer-banner">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem">
            <div><div style="font-weight:800;color:var(--emerald)">⚡ ${escapeHtml(state.lang === 'tr' ? offer.title_tr : offer.title_en)}</div><div style="font-size:0.86rem;margin-top:0.2rem">${escapeHtml(state.lang === 'tr' ? offer.description_tr : offer.description_en)}</div></div>
            <div class="mono" style="font-size:1.05rem;font-weight:800;color:var(--gold-bright)" id="offer-countdown">${escapeHtml(formatCountdown(offer.expiresAt))}</div>
          </div>
        </div>
      ` : ''}

      <div class="buyer-grid">
        <div class="side-stack">
          <section class="card" data-track-section="scope">
            <h2 class="section-title" style="margin-bottom:0.25rem">${escapeHtml(t('buyerScopeHeading'))}</h2>
            <p style="margin:0 0 0.9rem;font-size:0.84rem;color:var(--text-muted)">${escapeHtml(t('buyerScopeSub'))}</p>
            ${deal.deliverables.map((mod) => {
              const active = mod.required || selectedSet.has(mod.id);
              return `
                <div class="deliverable-item ${active ? 'active' : ''} ${mod.required ? 'locked' : ''}" data-toggle-mod="${escapeHtml(mod.id)}" data-required="${mod.required ? '1' : '0'}">
                  <div>
                    <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap"><strong>${escapeHtml(mod.title)}</strong>${mod.required ? `<span class="badge badge-gold">${escapeHtml(t('modRequired'))}</span>` : `<span class="badge">${active ? '✓ Seçili' : '+ Ekle'}</span>`}</div>
                    <div style="font-size:0.82rem;color:var(--text-muted);margin-top:0.25rem">${escapeHtml(mod.description)}</div>
                  </div>
                  <div style="text-align:right;white-space:nowrap"><div class="mono" style="font-weight:700">${escapeHtml(formatMoney(mod.price, deal.currency))}</div><div class="mono" style="font-size:0.75rem;color:var(--text-dim)">+${mod.days} ${escapeHtml(t('buyerDays'))}</div></div>
                </div>
              `;
            }).join('')}
          </section>

          <section class="card" data-track-section="timeline">
            <h2 class="section-title" style="margin-bottom:0.85rem">${escapeHtml(t('buyerSpeedHeading'))}</h2>
            <div class="option-grid">${deal.speed_tiers.map((tier) => `<button type="button" class="option-pill ${state.buyerSelection.speedTierId === tier.id ? 'active' : ''}" data-speed="${escapeHtml(tier.id)}"><div style="font-weight:700;font-size:0.88rem">${escapeHtml(state.lang === 'tr' ? tier.label_tr : tier.label_en)}</div><div class="mono" style="font-size:0.76rem;color:var(--text-muted);margin-top:0.25rem">×${tier.daysFactor} ${escapeHtml(t('buyerDays'))}</div></button>`).join('')}</div>
          </section>

          <section class="card" data-track-section="payment">
            <h2 class="section-title" style="margin-bottom:0.85rem">${escapeHtml(t('buyerPaymentHeading'))}</h2>
            <div class="option-grid">${deal.payment_plans.map((plan) => `<button type="button" class="option-pill ${state.buyerSelection.paymentPlanId === plan.id ? 'active' : ''}" data-plan="${escapeHtml(plan.id)}"><div style="font-weight:700;font-size:0.88rem">${escapeHtml(state.lang === 'tr' ? plan.label_tr : plan.label_en)}</div><div class="mono" style="font-size:0.76rem;color:var(--text-muted);margin-top:0.25rem">${plan.splits.join(' / ')}%</div></button>`).join('')}</div>
          </section>
        </div>

        <aside class="card card-gold sticky-summary" data-track-section="summary">
          <h2 class="section-title" style="margin-bottom:0.85rem">${escapeHtml(t('buyerSummaryHeading'))}</h2>
          <div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:0.4rem"><span style="color:var(--text-muted)">${escapeHtml(t('buyerEstimatedDelivery'))}</span><span class="mono"><strong>${pricing.estimatedDays} ${escapeHtml(t('buyerDays'))}</strong> (${escapeHtml(pricing.estimatedDeliveryDate)})</span></div>
          <div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:0.4rem"><span style="color:var(--text-muted)">Modül Ara Toplam</span><span class="mono">${escapeHtml(formatMoney(pricing.baseSubtotal, pricing.currency))}</span></div>
          ${pricing.speedAdjustment !== 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:0.4rem"><span style="color:var(--text-muted)">Takvim Ayarı</span><span class="mono">${pricing.speedAdjustment > 0 ? '+' : ''}${escapeHtml(formatMoney(pricing.speedAdjustment, pricing.currency))}</span></div>` : ''}
          ${pricing.netSavings > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:0.4rem;color:var(--emerald)"><span>Avantaj / İndirim</span><span class="mono">-${escapeHtml(formatMoney(pricing.netSavings, pricing.currency))}</span></div>` : ''}
          <div style="border-top:1px solid var(--border);margin:0.85rem 0;padding-top:0.85rem;display:flex;justify-content:space-between;align-items:baseline"><span style="font-weight:700">Toplam Anlaşma</span><span class="mono" style="font-size:1.75rem;font-weight:800;color:var(--gold-bright)">${escapeHtml(formatMoney(pricing.finalTotal, pricing.currency))}</span></div>
          <div style="font-size:0.8rem;font-weight:700;margin-bottom:0.45rem">${escapeHtml(t('buyerScheduleHeading'))}</div>
          <div style="margin-bottom:1.1rem">${pricing.paymentSchedule.map((step) => `<div style="display:flex;justify-content:space-between;font-size:0.82rem;padding:0.35rem 0;border-bottom:1px solid var(--border)"><span style="color:var(--text-muted)">${escapeHtml(state.lang === 'tr' ? step.timing_tr : step.timing_en)} (${step.percent}%)</span><span class="mono">${escapeHtml(formatMoney(step.amount, pricing.currency))}</span></div>`).join('')}</div>
          ${deal.payment_instructions ? `<div style="font-size:0.76rem;color:var(--text-muted);padding:0.6rem;border-radius:var(--radius-sm);background:var(--bg-elev);margin-bottom:1rem">${escapeHtml(deal.payment_instructions)}</div>` : ''}
          <button type="button" class="btn btn-gold" id="open-seal-modal-btn" style="width:100%;padding:0.88rem;font-size:0.96rem">🔐 ${escapeHtml(t('buyerSealCta'))}</button>
        </aside>
      </div>

      <div class="user-content-notice no-print">
        <span>Bu anlaşma odası içeriği ilgili satıcı kullanıcı (<strong>${escapeHtml(deal.seller_company)}</strong>) tarafından oluşturulmuştur.</span>
        <a href="/report?slug=${encodeURIComponent(deal.slug)}" data-nav="/report?slug=${encodeURIComponent(deal.slug)}">Telif (5846 FSEK) / İçeriği Bildir →</a>
      </div>

      <div class="viral-footer no-print"><a href="/register" data-nav="/register">${escapeHtml(t('poweredBy'))} →</a></div>

      ${state.buyerModalOpen ? `
        <div class="modal-backdrop">
          <div class="modal-card">
            <h2 style="margin:0 0 0.3rem">${escapeHtml(t('buyerModalTitle'))}</h2>
            <p style="margin:0 0 1rem;font-size:0.84rem;color:var(--text-muted)">${escapeHtml(t('buyerModalSub'))}</p>
            <form id="seal-confirm-form">
              <div class="field"><label>${escapeHtml(t('buyerNameLabel'))}</label><input class="input" name="name" value="${escapeHtml(deal.client_name)}" required /></div>
              <div class="field"><label>${escapeHtml(t('buyerEmailLabel'))}</label><input class="input" type="email" name="email" placeholder="ad@sirket.com" required /></div>
              <div class="field"><label>${escapeHtml(t('buyerCompanyLabel'))}</label><input class="input" name="company" value="${escapeHtml(deal.client_company)}" /></div>
              <div class="field"><label>${escapeHtml(t('buyerNoteLabel'))}</label><textarea class="textarea" name="note" rows="2" maxlength="500"></textarea></div>
              <div style="margin:12px 0">${renderKvkkPurposeNotice('Ad-soyad, e-posta, şirket ve onay notu bilgileriniz yalnızca SHA-256 anlaşma mührünü oluşturmak ve taraflara sözleşme belgesi sunmak amacıyla işlenir.')}</div>
              <div style="display:flex;gap:0.65rem;justify-content:flex-end;margin-top:1rem">
                <button type="button" class="btn" id="close-seal-modal-btn">${escapeHtml(t('buyerCancel'))}</button>
                <button type="submit" class="btn-iris">${escapeHtml(t('buyerConfirmSeal'))}</button>
              </div>
            </form>
          </div>
        </div>
      ` : ''}
    </main>
  `;
}

function renderVerify() {
  const v = state.verifyData;
  const sealsList = state.dashboard?.seals || [];

  return `
    <main class="container" style="max-width:1040px">
      <div class="card card-gold no-print" style="margin-bottom:1.2rem">
        <h1 style="margin:0 0 0.35rem;font-size:1.4rem">${escapeHtml(t('verifyTitle'))}</h1>
        <p style="margin:0 0 1rem;font-size:0.88rem;color:var(--text-muted)">${escapeHtml(t('verifySubtitle'))}</p>
        <form id="verify-lookup-form" style="display:flex;gap:0.6rem;flex-wrap:wrap">
          <input class="input mono" id="verify-id-input" style="flex:1;min-width:220px" placeholder="${escapeHtml(t('verifyPlaceholder'))}" value="${escapeHtml(state.routeParam || v?.seal?.sealId || '')}" />
          <button class="btn btn-gold" type="submit">${escapeHtml(t('verifyBtn'))}</button>
        </form>
        ${sealsList.length ? `<div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-top:0.75rem;align-items:center"><span style="font-size:0.76rem;color:var(--text-muted)">Kayıtlı Mühürler:</span>${sealsList.map((s) => `<button class="btn btn-sm mono" data-nav="/verify/${escapeHtml(s.seal_id)}">${escapeHtml(s.seal_id)}</button>`).join('')}</div>` : ''}
      </div>

      ${v?.error ? `<div class="card" style="border-color:var(--crimson);color:var(--crimson)">${escapeHtml(v.error)}</div>` : ''}

      ${v?.seal ? `
        <div class="seal-certificate" style="margin-bottom:1.25rem">
          <div class="badge ${v.verification?.valid ? 'badge-emerald' : 'badge-crimson'}" style="margin-bottom:0.75rem">${escapeHtml(v.verification?.valid ? t('verifyValidBanner') : t('verifyInvalidBanner'))}</div>
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:1rem">
            <div>
              <h2 style="margin:0 0 0.25rem">${escapeHtml(v.seal.payload.title)}</h2>
              <div style="color:var(--text-muted);font-size:0.86rem">${escapeHtml(v.seal.payload.seller.company)} ↔ ${escapeHtml(v.seal.buyerCompany || v.seal.buyerName)} (${escapeHtml(v.seal.buyerEmail)})</div>
              <div class="mono" style="font-size:0.78rem;color:var(--text-dim);margin-top:0.25rem">Mühür: ${escapeHtml(v.seal.sealId)} • Tarih: ${escapeHtml(v.seal.sealedAt)} • Doğrulama: #${v.seal.verifiedCount}</div>
              ${v.seal.buyerNote ? `<div style="font-size:0.84rem;margin-top:0.45rem"><strong>Not:</strong> ${escapeHtml(v.seal.buyerNote)}</div>` : ''}
            </div>
            <div class="mono" style="font-size:1.5rem;font-weight:800;color:var(--emerald)">${escapeHtml(formatMoney(v.seal.finalTotal, v.seal.currency))}</div>
          </div>
          <div style="margin:1rem 0"><div class="hash-box">${escapeHtml(v.seal.sha256Hash)}</div></div>
          <div class="no-print"><button class="btn btn-gold" id="print-contract-btn">${escapeHtml(t('printBtn'))}</button></div>
        </div>

        <div class="card no-print">
          <h2 class="section-title" style="margin-bottom:0.35rem">${escapeHtml(t('tamperLabTitle'))}</h2>
          <p style="margin:0 0 0.85rem;font-size:0.84rem;color:var(--text-muted)">${escapeHtml(t('tamperLabDesc'))}</p>
          <textarea class="textarea mono" id="tamper-json-area" rows="10" style="font-size:0.76rem">${escapeHtml(state.tamperText)}</textarea>
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;margin-top:0.75rem">
            <button class="btn btn-gold" id="run-tamper-btn">${escapeHtml(t('tamperVerifyBtn'))}</button>
            ${state.tamperResult ? `<span class="badge ${state.tamperResult.valid ? 'badge-emerald' : 'badge-crimson'}">${escapeHtml(state.tamperResult.valid ? t('verifyValidBanner') : t('verifyInvalidBanner'))}</span>` : ''}
          </div>
          ${state.tamperResult?.computedHash ? `<div class="hash-box" style="margin-top:0.75rem;color:${state.tamperResult.valid ? 'var(--emerald)' : 'var(--crimson)'}">Computed: ${escapeHtml(state.tamperResult.computedHash)}</div>` : ''}
        </div>
      ` : ''}
    </main>
  `;
}

function renderBusiness() {
  const { sellers, dealsPerSeller, viralRate, proPriceTry } = state.sim;
  const kFactor = (dealsPerSeller * (viralRate / 100)) * 0.65;
  const monthlyChurn = 0.035;
  const months = [];
  let active = sellers;
  for (let m = 1; m <= 12; m++) {
    if (m > 1) {
      const viralNew = active * Math.min(0.45, kFactor * 0.25);
      const organic = 8 + m * 2;
      active = Math.round(active * (1 - monthlyChurn) + viralNew + organic);
    }
    months.push({ m, active, mrr: active * proPriceTry });
  }
  const end = months[months.length - 1];
  const arr = end.mrr * 12;
  const maxMrr = Math.max(...months.map((x) => x.mrr), 1);

  return `
    <main class="container" style="max-width:1160px">
      <div class="card card-gold" style="margin-bottom:1.25rem"><h1 style="margin:0 0 0.35rem;font-size:1.45rem">${escapeHtml(t('businessTitle'))}</h1><p style="margin:0;color:var(--text-muted);font-size:0.9rem">${escapeHtml(t('businessSubtitle'))}</p></div>
      <div class="kpi-grid">
        <div class="card card-gold"><div class="kpi-label">${escapeHtml(t('simMrrEnd'))}</div><div class="kpi-value mono" style="color:var(--gold-bright)">${escapeHtml(formatMoney(end.mrr, 'TRY'))}</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('simArrEnd'))}</div><div class="kpi-value mono" style="color:var(--emerald)">${escapeHtml(formatMoney(arr, 'TRY'))}</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('simTotalUsers'))}</div><div class="kpi-value mono">${end.active}</div></div>
        <div class="card"><div class="kpi-label">${escapeHtml(t('simGrossMargin'))}</div><div class="kpi-value mono" style="color:var(--emerald)">%94.5</div></div>
      </div>

      <div class="dash-layout">
        <div class="card">
          <h2 class="section-title" style="margin-bottom:0.9rem">Büyüme Parametreleri</h2>
          <div class="field"><label>${escapeHtml(t('simSellers'))}: <strong class="mono">${sellers}</strong></label><input type="range" min="5" max="250" value="${sellers}" data-sim="sellers" /></div>
          <div class="field"><label>${escapeHtml(t('simDealsPerSeller'))}: <strong class="mono">${dealsPerSeller}</strong></label><input type="range" min="2" max="25" value="${dealsPerSeller}" data-sim="dealsPerSeller" /></div>
          <div class="field"><label>${escapeHtml(t('simViralRate'))}: <strong class="mono">%${viralRate}</strong></label><input type="range" min="1" max="15" value="${viralRate}" data-sim="viralRate" /></div>
          <div class="field"><label>${escapeHtml(t('simProPrice'))}: <strong class="mono">${escapeHtml(formatMoney(proPriceTry, 'TRY'))}</strong></label><input type="range" min="490" max="2990" step="100" value="${proPriceTry}" data-sim="proPriceTry" /></div>
          <h3 style="margin:1.25rem 0 0.6rem;font-size:0.98rem">12 Aylık MRR Projeksiyonu</h3>
          <svg viewBox="0 0 600 180" role="img" aria-label="12 aylık SaaS gelir projeksiyonu çubuk grafiği" style="width:100%;height:auto;background:#000000;border:1px solid rgba(255,255,255,0.14);border-radius:18px;padding:8px">
            ${months.map((pt, i) => {
              const barW = 34; const gap = 14; const x = 18 + i * (barW + gap);
              const h = Math.max(8, Math.round((pt.mrr / maxMrr) * 135));
              const fill = i === months.length - 1 ? '#ffb829' : '#8052ff';
              return `<rect x="${x}" y="${152 - h}" width="${barW}" height="${h}" rx="6" fill="${fill}" opacity="${i === months.length - 1 ? 1 : 0.35 + (i / 18)}" /><text x="${x + barW / 2}" y="170" text-anchor="middle" fill="#9a9a9a" font-size="10">A${pt.m}</text>`;
            }).join('')}
          </svg>
        </div>

        <aside class="side-stack"><div class="card card-gold"><h2 class="section-title" style="margin-bottom:0.75rem">Para Kazanma Özeti</h2><p style="font-size:0.84rem;color:var(--text-muted);margin:0">Platform sahibi olarak müşterilerinizin <strong>Pro</strong> ve <strong>Ajans</strong> aboneliklerinden düzenli aylık gelir kazanırsınız. Ödeme linkinizi <strong>Gelir & Yönetim</strong> sekmesine yapıştırdığınız anda sistem yeni kayıt olan kullanıcıları otomatik ödeme duvarına yönlendirir.</p></div></aside>
      </div>
    </main>
  `;
}

function renderUpgradeModal() {
  const m = state.upgradeModal;
  if (!m) return '';
  const safeCheckout = safeHttpsHref(m.checkoutUrl);
  const safeWa = safeHttpsHref(m.whatsapp);
  const planLabel = m.plan === 'agency' ? 'Ajans Planı' : 'Pro Plan';
  const priceText = `${formatMoney(m.amountTry, 'TRY')} / ay`;
  return `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Abonelik Yükseltme">
      <div class="modal-card">
        <span class="eyebrow" style="margin-bottom:8px">6502 TKHK UYUMLU ABONELİK ONAYI</span>
        <h2 style="margin:0 0 0.35rem;font-weight:400">${m.plan === 'agency' ? 'Ajans Planına Yükselt' : 'Pro Plana Yükselt'}</h2>
        ${m.reasonMessage ? `<div class="badge badge-amber" style="margin-bottom:0.75rem;white-space:normal">${escapeHtml(m.reasonMessage)}</div>` : ''}
        <div class="mono" style="font-size:1.65rem;font-weight:400;color:var(--gold-bright);margin-bottom:0.85rem">${escapeHtml(formatMoney(m.amountTry, 'TRY'))} <span style="font-size:0.85rem;color:var(--text-muted)">/ ay (KDV Dahil)</span></div>

        ${renderTurkishRenewalTerms(planLabel, priceText)}

        <label class="checkbox-row" style="margin:16px 0">
          <input type="checkbox" id="upgrade-terms-check" ${state.upgradeTermsAccepted ? 'checked' : ''} />
          <span>Ön Bilgilendirme Formu, Mesafeli Satış Sözleşmesi ve aylık otomatik yenileme / tek tıkla iptal koşullarını okudum, onaylıyorum.</span>
        </label>

        ${m.mode === 'external_checkout' && safeCheckout ? `
          <a href="${state.upgradeTermsAccepted ? escapeHtml(safeCheckout) : '#'}" ${state.upgradeTermsAccepted ? 'target="_blank" rel="noopener noreferrer"' : 'aria-disabled="true"'} class="btn-iris" id="upgrade-checkout-link" style="width:100%;margin-bottom:0.6rem;${state.upgradeTermsAccepted ? '' : 'opacity:0.45;pointer-events:none'}">Güvenli Ödeme Sayfasına Git →</a>
        ` : `
          <div class="feed-item" style="margin-bottom:0.85rem">
            <div style="font-weight:600;margin-bottom:0.3rem">Sipariş Referans Kodu: <span class="mono" style="color:var(--gold-bright)">${escapeHtml(m.orderRef)}</span></div>
            <div style="font-size:0.82rem;color:var(--text-muted)">
              ${m.iban ? `IBAN: <strong class="mono">${escapeHtml(m.iban)}</strong><br/>` : 'Ödeme linki veya IBAN henüz yönetici tarafından tanımlanmamış.<br/>'}
              Açıklama kısmına <strong>${escapeHtml(m.orderRef)}</strong> yazıp dekontu iletin.
            </div>
          </div>
          ${safeWa ? `<a href="${state.upgradeTermsAccepted ? escapeHtml(safeWa) : '#'}" ${state.upgradeTermsAccepted ? 'target="_blank" rel="noopener noreferrer"' : 'aria-disabled="true"'} class="btn btn-emerald" style="width:100%;margin-bottom:0.6rem;${state.upgradeTermsAccepted ? '' : 'opacity:0.45;pointer-events:none'}">WhatsApp ile Dekont Gönder</a>` : ''}
        `}
        <button type="button" class="btn" id="close-upgrade-modal-btn" style="width:100%">Kapat</button>
      </div>
    </div>
  `;
}

function updateClientMeta() {
  let title = 'MIHENK — Canlı Teklif Odası, Tereddüt Radarı & SHA-256 Anlaşma Motoru';
  let desc = 'Statik PDF tekliflerle müşteri kaybetmeyi bitirin. Canlı kapsam, teslimat hızı, X-Ray tereddüt radarı ve SHA-256 kriptografik anlaşma mührü.';
  if (state.view === 'buyer' && state.buyerData?.deal) {
    title = `${state.buyerData.deal.title} — ${state.buyerData.deal.seller_company} | MIHENK`;
    desc = state.buyerData.deal.subtitle || desc;
  } else if (state.view === 'verify') {
    title = state.verifyData?.seal ? `Mühür Doğrulama (${state.verifyData.seal.sealId}) | MIHENK` : 'SHA-256 Kriptografik Mühür Doğrulama | MIHENK';
    desc = 'Anlaşmaların SHA-256 bütünlüğünü doğrulayın ve resmi PDF sözleşme çıktısı alın.';
  } else if (state.view === 'business') {
    title = 'SaaS Gelir Modeli & Viral Büyüme Simülatörü | MIHENK';
    desc = '12 aylık MRR/ARR projeksiyonu ve viral K-faktör simülatörü.';
  } else if (state.view === 'privacy') {
    title = 'Gizlilik Politikası ve KVKK Aydınlatma Metni | MIHENK';
    desc = '6698 sayılı KVKK kapsamında kişisel veri işleme amaçları ve yerel font gizliliği.';
  } else if (state.view === 'terms') {
    title = 'Kullanım Şartları ve Abonelik Koşulları | MIHENK';
    desc = '6502 sayılı TKHK ve 5846 sayılı FSEK uyumlu kullanım şartları ve abonelik yenileme koşulları.';
  } else if (state.view === 'faq') {
    title = 'Sık Sorulan Sorular (SSS) | MIHENK';
    desc = 'MIHENK hakkında sık sorulan sorular.';
  } else if (state.view === 'contact') {
    title = 'İletişim, Demo Talebi ve E-posta Bülteni | MIHENK';
    desc = 'MIHENK ekibiyle iletişime geçin veya tek tıkla çıkılabilir bültene abone olun.';
  } else if (state.view === 'report') {
    title = 'Telif Hakkı (5846 FSEK) ve İçerik Bildirim Merkezi | MIHENK';
    desc = 'Telifli görsel veya kullanıcı içeriği bildirin.';
  } else if (state.view === 'unsubscribe') {
    title = 'E-posta Aboneliğinden Çıkış | MIHENK';
  } else if (state.view === 'not_found') {
    title = '404 — Sayfa Bulunamadı | MIHENK';
  } else if (state.view === 'register') {
    title = 'Ücretsiz Hesap Oluştur | MIHENK';
    desc = 'İlk 3 canlı teklif odanızı ücretsiz kurun.';
  } else if (state.view === 'login') {
    title = 'Satıcı & Yönetici Girişi | MIHENK';
    desc = 'MIHENK Komuta Merkezi hesabınıza güvenli giriş yapın.';
  } else if (state.view === 'admin') {
    title = 'Platform Gelir, Tahsilat & SEO Merkezi | MIHENK';
  } else if (state.view === 'forge') {
    title = 'Canlı Teklif Ocağı | MIHENK';
  } else if (state.view === 'dashboard') {
    title = 'Komuta Merkezi & X-Ray Radarı | MIHENK';
  }
  document.title = title;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', desc);
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  updateClientMeta();

  let bodyHtml = '';
  if (state.view === 'landing') bodyHtml = renderLanding();
  else if (state.view === 'login') bodyHtml = renderAuthForm('login');
  else if (state.view === 'register') bodyHtml = renderAuthForm('register');
  else if (state.view === 'forgot') bodyHtml = renderForgotForm();
  else if (state.view === 'reset') bodyHtml = renderResetForm();
  else if (state.view === 'dashboard') bodyHtml = renderDashboard();
  else if (state.view === 'forge') bodyHtml = renderForge();
  else if (state.view === 'admin') bodyHtml = renderAdmin();
  else if (state.view === 'buyer') bodyHtml = renderBuyerRoom();
  else if (state.view === 'verify') bodyHtml = renderVerify();
  else if (state.view === 'business') bodyHtml = renderBusiness();
  else if (state.view === 'privacy') bodyHtml = renderPrivacyView();
  else if (state.view === 'terms') bodyHtml = renderTermsView(state.publicPricing?.settings);
  else if (state.view === 'faq') bodyHtml = renderFaqView();
  else if (state.view === 'contact') bodyHtml = renderContactView(state.contactState);
  else if (state.view === 'report') bodyHtml = renderReportView(state.reportState);
  else if (state.view === 'unsubscribe') bodyHtml = renderUnsubscribeView(state.unsubState);
  else bodyHtml = renderNotFoundView();

  root.innerHTML = `${renderTopbar()}${bodyHtml}${renderGlobalFooter()}${renderUpgradeModal()}${renderCookieConsentUi(state.cookie)}${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ''}`;
  attachHandlers();
  if (state.view === 'landing') {
    initConstellationCanvas();
  }
}

function attachHandlers() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => { e.preventDefault(); navigate(el.getAttribute('data-nav')); });
  });
  document.querySelectorAll('[data-lang]').forEach((el) => {
    el.addEventListener('click', () => { state.lang = el.getAttribute('data-lang'); localStorage.setItem('mihenk_lang', state.lang); render(); });
  });

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    state.user = null; state.dashboard = null; state.adminData = null;
    navigate('/');
  });
  document.getElementById('top-upgrade-btn')?.addEventListener('click', () => openUpgradeModal('pro'));
  document.getElementById('close-upgrade-modal-btn')?.addEventListener('click', () => { state.upgradeModal = null; render(); });
  document.querySelectorAll('[data-choose-plan]').forEach((el) => {
    el.addEventListener('click', () => {
      const plan = el.getAttribute('data-choose-plan');
      if (!state.user) navigate('/register'); else openUpgradeModal(plan);
    });
  });

  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = e.target.getAttribute('data-auth-mode');
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const resp = await apiFetch(mode === 'register' ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST', body: JSON.stringify(payload)
      });
      state.user = resp.user;
      state.authChecked = true;
      showToast(mode === 'register' ? 'Hoş geldiniz!' : 'Giriş başarılı!');
      navigate(resp.user?.role === 'owner' ? '/admin' : '/app');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('forgot-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      state.forgotResult = await apiFetch('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify(payload) });
      render();
    } catch (err) { showToast(err.message); }
  });

  document.getElementById('reset-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiFetch('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Şifreniz güncellendi, giriş yapabilirsiniz.');
      navigate('/login');
    } catch (err) { showToast(err.message); }
  });

  document.getElementById('change-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify(payload) });
      e.target.reset();
      showToast('Yönetici şifresi güncellendi!');
    } catch (err) { showToast(err.message); }
  });

  document.querySelectorAll('[data-set-plan]').forEach((el) => {
    el.addEventListener('click', async () => {
      const uid = el.getAttribute('data-set-plan');
      const plan = el.getAttribute('data-plan-val');
      await apiFetch(`/api/admin/users/${encodeURIComponent(uid)}/plan`, { method: 'POST', body: JSON.stringify({ plan }) });
      showToast(`Kullanıcı planı ${plan.toUpperCase()} yapıldı.`);
      await loadAdmin();
    });
  });

  document.getElementById('admin-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
      state.publicPricing = await apiFetch('/api/public/pricing');
      showToast('Ödeme ve fiyat ayarları kaydedildi!');
      await loadAdmin();
    } catch (err) { showToast(err.message); }
  });

  document.querySelectorAll('[data-xray]').forEach((el) => {
    el.addEventListener('click', () => loadXray(el.getAttribute('data-xray'), true));
  });
  document.querySelectorAll('[data-copy]').forEach((el) => {
    el.addEventListener('click', async () => {
      const fullUrl = window.location.origin + el.getAttribute('data-copy');
      await navigator.clipboard?.writeText(fullUrl).catch(() => {});
      showToast(t('copiedToast'));
    });
  });
  document.querySelectorAll('[data-delete-deal]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-delete-deal');
      await apiFetch(`/api/deals/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (state.selectedXrayId === id) { state.selectedXrayId = null; state.xrayData = null; }
      await refreshDashboard(true);
    });
  });

  document.querySelectorAll('[data-tpl]').forEach((el) => {
    el.addEventListener('click', () => { initForgeTemplate(el.getAttribute('data-tpl')); render(); });
  });
  document.querySelectorAll('[data-forge]').forEach((el) => {
    el.addEventListener('input', () => { const k = el.getAttribute('data-forge'); state.forgeForm[k] = el.type === 'number' ? Number(el.value) : el.value; });
  });
  document.querySelectorAll('[data-mod]').forEach((el) => {
    const h = () => {
      const idx = Number(el.getAttribute('data-mod')); const field = el.getAttribute('data-mod-field');
      state.forgeForm.deliverables[idx][field] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    };
    el.addEventListener('input', h); el.addEventListener('change', h);
  });
  document.querySelectorAll('[data-remove-mod]').forEach((el) => {
    el.addEventListener('click', () => { if (state.forgeForm.deliverables.length <= 1) return; state.forgeForm.deliverables.splice(Number(el.getAttribute('data-remove-mod')), 1); render(); });
  });
  document.getElementById('add-module-btn')?.addEventListener('click', () => {
    state.forgeForm.deliverables.push({ id: `mod_${Date.now().toString(36)}`, title: 'Yeni Opsiyonel Modül', description: 'Ek teslimat kapsamı', price: 12000, days: 4, required: false });
    render();
  });
  document.querySelectorAll('[data-guard]').forEach((el) => {
    const h = () => { const k = el.getAttribute('data-guard'); state.forgeForm.guardrails[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value; };
    el.addEventListener('input', h); el.addEventListener('change', h);
  });
  document.getElementById('forge-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/deals', { method: 'POST', body: JSON.stringify(state.forgeForm) });
      showToast('Canlı Anlaşma Odası yayınlandı!');
      navigate(`/deal/${res.deal.slug}?demo=1`);
    } catch (err) {
      if (err.status === 402) openUpgradeModal('pro', err.message);
      else showToast(err.message);
    }
  });

  document.querySelectorAll('[data-track-section]').forEach((el) => {
    el.addEventListener('mouseenter', () => { activeBuyerSection = el.getAttribute('data-track-section'); });
  });
  document.querySelectorAll('[data-toggle-mod]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (el.getAttribute('data-required') === '1') return;
      const modId = el.getAttribute('data-toggle-mod');
      const set = new Set(state.buyerSelection.selectedIds);
      const active = !set.has(modId);
      if (active) set.add(modId); else set.delete(modId);
      state.buyerSelection.selectedIds = [...set];
      activeBuyerSection = 'scope';
      await Promise.all([recalcBuyerPrice(), sendBuyerTelemetry('toggle', 'scope', 1200, { moduleId: modId, active })]);
    });
  });
  document.querySelectorAll('[data-speed]').forEach((el) => {
    el.addEventListener('click', async () => {
      const speedTierId = el.getAttribute('data-speed');
      state.buyerSelection.speedTierId = speedTierId;
      activeBuyerSection = 'timeline';
      await Promise.all([recalcBuyerPrice(), sendBuyerTelemetry('speed_change', 'timeline', 1000, { speedTierId })]);
    });
  });
  document.querySelectorAll('[data-plan]').forEach((el) => {
    el.addEventListener('click', async () => {
      const paymentPlanId = el.getAttribute('data-plan');
      state.buyerSelection.paymentPlanId = paymentPlanId;
      activeBuyerSection = 'payment';
      await Promise.all([recalcBuyerPrice(), sendBuyerTelemetry('plan_change', 'payment', 1000, { paymentPlanId })]);
    });
  });
  document.getElementById('demo-exit-btn')?.addEventListener('click', () => sendBuyerTelemetry('exit_intent', 'summary', 2000, { source: 'demo_console' }));
  document.getElementById('demo-toggle-btn')?.addEventListener('click', async () => {
    for (let i = 0; i < 3; i++) await sendBuyerTelemetry('toggle', 'scope', 1500, { source: 'demo_console', step: i + 1 });
  });
  document.getElementById('open-seal-modal-btn')?.addEventListener('click', () => { state.buyerModalOpen = true; render(); });
  document.getElementById('close-seal-modal-btn')?.addEventListener('click', () => { state.buyerModalOpen = false; render(); });
  document.getElementById('seal-confirm-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const buyer = Object.fromEntries(new FormData(e.target).entries());
    const slug = state.buyerData.deal.slug;
    try {
      const result = await apiFetch(`/api/public/deals/${encodeURIComponent(slug)}/seal`, {
        method: 'POST', body: JSON.stringify({ selection: state.buyerSelection, buyer })
      });
      state.buyerData.deal.status = 'sealed';
      state.buyerData.seal = result.seal;
      state.buyerModalOpen = false;
      cleanupBuyerTimers();
      showToast(`Anlaşma Mühürlendi: ${result.seal.sealId}`);
      render();
    } catch (err) { showToast(err.message); }
  });
  document.getElementById('print-contract-btn')?.addEventListener('click', () => window.print());

  document.getElementById('verify-lookup-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('verify-id-input')?.value?.trim();
    if (id) navigate(`/verify/${encodeURIComponent(id)}`);
  });
  document.getElementById('run-tamper-btn')?.addEventListener('click', async () => {
    const raw = document.getElementById('tamper-json-area')?.value || '';
    state.tamperText = raw;
    const expectedHash = state.verifyData?.seal?.sha256Hash || '';
    const resp = await apiFetch('/api/verify/raw', { method: 'POST', body: JSON.stringify({ payload: raw, expectedHash }) });
    state.tamperResult = resp.verification;
    render();
  });
  document.querySelectorAll('[data-sim]').forEach((el) => {
    el.addEventListener('input', () => { state.sim[el.getAttribute('data-sim')] = Number(el.value); render(); });
  });

  // Upgrade Turkish Law Renewal Checkbox
  document.getElementById('upgrade-terms-check')?.addEventListener('change', (e) => {
    state.upgradeTermsAccepted = Boolean(e.target.checked);
    render();
  });

  // Cookie Consent Banner & Modal Handlers
  function saveCookieChoice(analytics) {
    state.cookie = { decided: true, modalOpen: false, analytics: Boolean(analytics) };
    try {
      localStorage.setItem('mihenk_cookie_consent_v1', JSON.stringify({ necessary: true, analytics: Boolean(analytics), savedAt: new Date().toISOString() }));
    } catch { /* ignore */ }
    if (typeof window.__mihenkApplyCookieConsent === 'function') {
      window.__mihenkApplyCookieConsent({ analytics: Boolean(analytics) });
    }
    showToast(analytics ? 'Çerez tercihleri kaydedildi (Analitik aktif).' : 'Yalnızca zorunlu çerezler aktif.');
    render();
  }
  document.getElementById('cookie-accept-all-btn')?.addEventListener('click', () => saveCookieChoice(true));
  document.getElementById('cookie-reject-btn')?.addEventListener('click', () => saveCookieChoice(false));
  document.getElementById('cookie-settings-btn')?.addEventListener('click', () => { state.cookie.modalOpen = true; render(); });
  document.getElementById('open-cookie-prefs-btn')?.addEventListener('click', () => { state.cookie.modalOpen = true; render(); });
  document.getElementById('cookie-modal-close-btn')?.addEventListener('click', () => { state.cookie.modalOpen = false; render(); });
  document.getElementById('cookie-modal-save-btn')?.addEventListener('click', () => {
    const checked = Boolean(document.getElementById('cookie-analytics-toggle')?.checked);
    saveCookieChoice(checked);
  });

  // Contact Form (#13, #5)
  document.getElementById('contact-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get('name'),
      email: fd.get('email'),
      company: fd.get('company'),
      topic: fd.get('topic'),
      message: fd.get('message'),
      kvkkAccepted: fd.get('kvkkAccepted') === 'on'
    };
    try {
      const resp = await apiFetch('/api/contact', { method: 'POST', body: JSON.stringify(payload) });
      state.contactState.contactResult = resp;
      showToast('Mesajınız başarıyla kaydedildi.');
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Newsletter Form (#2, #5, #13)
  document.getElementById('newsletter-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get('name'),
      email: fd.get('email'),
      kvkkAccepted: fd.get('kvkkAccepted') === 'on'
    };
    try {
      const resp = await apiFetch('/api/newsletter/subscribe', { method: 'POST', body: JSON.stringify(payload) });
      state.contactState.newsletterResult = resp;
      showToast('Bülten aboneliğiniz aktif edildi.');
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Copyright & User Content Report Form (#3, #4, #5)
  document.getElementById('report-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const resp = await apiFetch('/api/reports', { method: 'POST', body: JSON.stringify(payload) });
      state.reportState.result = resp;
      showToast(`Bildirim kaydedildi: ${resp.reportId}`);
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Admin Copyright / Content Takedown Actions (#3, #4)
  document.querySelectorAll('[data-report-action]').forEach((el) => {
    el.addEventListener('click', async () => {
      const reportId = el.getAttribute('data-report-id');
      const action = el.getAttribute('data-report-action');
      try {
        await apiFetch(`/api/admin/reports/${encodeURIComponent(reportId)}/action`, {
          method: 'POST',
          body: JSON.stringify({ action })
        });
        showToast(action === 'takedown' ? 'İçerik kaldırıldı ve bildirim kapatıldı.' : 'Bildirim reddedildi.');
        await loadAdmin();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

document.addEventListener('mouseleave', (e) => {
  if (e.clientY <= 0 && state.view === 'buyer' && !buyerExitSent && state.buyerData?.deal?.status !== 'sealed') {
    buyerExitSent = true;
    sendBuyerTelemetry('exit_intent', activeBuyerSection, 0, { source: 'viewport_exit' });
  }
});

window.addEventListener('popstate', () => {
  cleanupBuyerTimers();
  parseRoute();
  loadCurrentView();
});

parseRoute();
initSse();
loadCurrentView();
