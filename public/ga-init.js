(() => {
  const STORAGE_KEY = 'mihenk_cookie_consent_v1';
  const meta = document.querySelector('meta[name="ga-measurement-id"]');
  const id = meta ? String(meta.getAttribute('content') || '').trim() : '';
  let loaded = false;

  function loadGa() {
    if (loaded || !id || !/^G-[A-Z0-9]{6,20}$/.test(id)) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    function gtag() {
      window.dataLayer.push(arguments);
    }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', id, { anonymize_ip: true });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(s);
  }

  function applyConsent(consent) {
    if (consent && consent.analytics === true) {
      loadGa();
    }
  }

  window.__mihenkApplyCookieConsent = applyConsent;
  window.__mihenkGaStatus = () => ({ id, loaded });

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      applyConsent(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
})();
