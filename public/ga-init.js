(() => {
  const meta = document.querySelector('meta[name="ga-measurement-id"]');
  const id = meta ? String(meta.getAttribute('content') || '').trim() : '';
  if (!id || !/^G-[A-Z0-9]{6,20}$/.test(id)) return;
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;
  gtag('js', new Date());
  gtag('config', id);
})();
