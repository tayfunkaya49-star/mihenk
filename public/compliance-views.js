export const LEGAL_SENDER_ADDRESS = 'Tayfun Kaya — Mihenk Digital Labs, Levent Mah. Büyükdere Cad. No:185, Şişli / İstanbul, Türkiye · tayfun@mihenklabs.io';

export const FAQ_DATA = [
  {
    q: 'MIHENK nedir ve statik PDF tekliflerden farkı nedir?',
    a: 'MIHENK, B2B teklifleri etkileşimli canlı anlaşma odalarına dönüştüren, alıcı tereddütlerini X-Ray ile ölçen ve mutabakatı SHA-256 kriptografik mühürle kilitleyen web platformudur. Müşteri kapsam, hız ve ödeme planını canlı deneyimler.'
  },
  {
    q: 'Abonelik yenileme ve iptal şartları Türkiye yasalarına uygun mu?',
    a: 'Evet. 6502 sayılı Tüketicinin Korunması Hakkında Kanun, Mesafeli Sözleşmeler Yönetmeliği ve Abonelik Sözleşmeleri Yönetmeliği uyarınca tüm ücretler KDV dahil şeffaf biçimde gösterilir. Otomatik yenileme dönem bitiminden önce tek tıkla ve cezasız iptal edilebilir.'
  },
  {
    q: 'Yazı tipleri veya takip kodları IP adresimi yurt dışına gönderir mi?',
    a: 'Hayır. MIHENK, Google Fonts veya başka herhangi bir yurt dışı font CDN sunucusu kullanmaz; yazı tipleri tamamen yerel sistem/sunucu kaynaklarından sunulur. Google Analytics (GA4) ise yalnızca çerez onay bandında "Analitik Çerezler" iznini açıkça verdiğinizde etkinleştirilir.'
  },
  {
    q: 'Telif hakkı ihlali içeren bir görsel veya kullanıcı içeriği nasıl bildirilir ve kaldırılır?',
    a: 'Her anlaşma odasının altındaki "İçeriği / Telif İhlalini Bildir" bağlantısından veya /report sayfasından 5846 sayılı FSEK kapsamında bildirim yapabilirsiniz. Bildirim anında yönetici paneline düşer ve tek tıkla kaldırma (takedown) işlemi uygulanır.'
  },
  {
    q: 'E-posta bülteninden nasıl çıkabilirim?',
    a: 'Gönderilen her abonelik e-postasında 6563 sayılı ETK uyumlu tek tıkla "Abonelikten Çık" bağlantısı ve açık gönderici adresi yer alır. Çıkış bağlantısına tıkladığınızda kaydınız anında pasif hale getirilir.'
  },
  {
    q: 'SHA-256 kriptografik mühür nasıl doğrulanır?',
    a: 'Mühürlenen her anlaşma için benzersiz bir MIH-... kodu üretilir. /verify sayfasına bu kodu girerek sözleşmenin tek bir karakterinin dahi değiştirilmediğini matematiksel olarak doğrulayabilir ve resmi PDF çıktısı alabilirsiniz.'
  }
];

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderDalaLogoSvg(size = 24) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" role="img" aria-label="MIHENK marka logosu" style="display:block;flex-shrink:0">
    <defs>
      <linearGradient id="mihenk-tri-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#8052ff"/>
        <stop offset="100%" stop-color="#15846e"/>
      </linearGradient>
    </defs>
    <polygon points="16,3 29,27 3,27" fill="none" stroke="url(#mihenk-tri-grad)" stroke-width="2.6" stroke-linejoin="round"/>
    <polygon points="16,11 22,23 10,23" fill="#8052ff"/>
  </svg>`;
}

export function renderKvkkPurposeNotice(purposeText) {
  return `
    <div class="kvkk-notice">
      <strong>Veri Kullanım Amacı (6698 sayılı KVKK Madde 10):</strong>
      ${esc(purposeText)}
      Verileriniz yalnızca belirtilen amaçla sınırlı olarak işlenir, üçüncü taraflara satılmaz ve dilediğiniz zaman silinmesini talep edebilirsiniz.
      Detaylar: <a href="/privacy" data-nav="/privacy">Gizlilik ve KVKK Politikası</a>.
    </div>
  `;
}

export function renderTurkishRenewalTerms(planLabel = 'Pro Plan', priceText = '₺890 / ay') {
  return `
    <div class="legal-renewal-box">
      <h3>Türkiye Yasalarına Uygun Abonelik ve Yenileme Şartları (6502 sayılı TKHK)</h3>
      <ul style="margin:8px 0 0 18px;padding:0;display:grid;gap:6px">
        <li><strong>Toplam Ücret (KDV Dahil):</strong> ${esc(planLabel)} için aylık <strong>${esc(priceText)}</strong> (gizli ücret veya ek komisyon yoktur).</li>
        <li><strong>Otomatik Yenileme:</strong> Aboneliğiniz, dönem bitiminden en az 24 saat önce iptal edilmediği sürece her ay aynı tutar üzerinden otomatik olarak yenilenir.</li>
        <li><strong>Tek Tıkla Cezasız İptal:</strong> Hesap ayarlarından veya <a href="/contact" data-nav="/contact">İletişim</a> üzerinden herhangi bir cayma bedeli olmaksızın istediğiniz zaman iptal edebilirsiniz.</li>
        <li><strong>14 Günlük Cayma Hakkı:</strong> Mesafeli Sözleşmeler Yönetmeliği uyarınca 14 gün içinde cayma hakkınız saklıdır; dijital hizmetin anında ifasına başlanması durumunda kullanım onayı alınır.</li>
        <li><strong>Yasal Sözleşmeler:</strong> <a href="/terms" data-nav="/terms">Kullanım Şartları &amp; Mesafeli Satış</a> · <a href="/privacy" data-nav="/privacy">KVKK Aydınlatma Metni</a>.</li>
      </ul>
    </div>
  `;
}

export function renderGlobalFooter() {
  return `
    <footer class="site-footer no-print" role="contentinfo">
      <div class="footer-inner">
        <div>
          <div class="brand" data-nav="/" style="margin-bottom:14px">
            ${renderDalaLogoSvg(24)}
            <span class="brand-wordmark">MIHENK</span>
          </div>
          <p style="margin:0 0 12px;font-size:14px;font-weight:200;color:var(--color-silver-mist);max-width:340px">
            Canlı teklif odaları, X-Ray tereddüt radarı ve SHA-256 kriptografik mühürleme platformu.
            Harici font sunucusu kullanılmaz; IP adresiniz yurt dışına aktarılmaz.
          </p>
          <p style="margin:0;font-size:12px;color:var(--color-ash-gray)">${esc(LEGAL_SENDER_ADDRESS)}</p>
        </div>

        <div class="footer-col">
          <h4>Platform</h4>
          <div class="footer-links">
            <button class="footer-link" data-nav="/">Ana Sayfa</button>
            <button class="footer-link" data-nav="/deal/ai-ticaret-buyume-2026?demo=1">Canlı Demo Odası</button>
            <button class="footer-link" data-nav="/verify">SHA-256 Mühür Doğrulama</button>
            <button class="footer-link" data-nav="/business">Gelir Simülatörü</button>
            <button class="footer-link" data-nav="/faq">Sık Sorulan Sorular (SSS)</button>
          </div>
        </div>

        <div class="footer-col">
          <h4>Yasal &amp; Gizlilik</h4>
          <div class="footer-links">
            <button class="footer-link" data-nav="/privacy">Gizlilik Politikası &amp; KVKK</button>
            <button class="footer-link" data-nav="/terms">Kullanım Şartları &amp; Yenileme</button>
            <button class="footer-link" data-nav="/report">Telif (5846 FSEK) / İçerik Bildir</button>
            <button class="footer-link" id="open-cookie-prefs-btn">Çerez Tercihleri</button>
          </div>
        </div>

        <div class="footer-col">
          <h4>İletişim &amp; Dizin</h4>
          <div class="footer-links">
            <button class="footer-link" data-nav="/contact">İletişim &amp; Bülten</button>
            <a class="footer-link" href="/sitemap.xml" target="_blank" rel="noopener">sitemap.xml</a>
            <a class="footer-link" href="/robots.txt" target="_blank" rel="noopener">robots.txt</a>
            <a class="footer-link" href="/llms.txt" target="_blank" rel="noopener">llms.txt</a>
          </div>
        </div>
      </div>

      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} MIHENK. Tüm hakları saklıdır.</span>
        <span>6698 KVKK · 6502 TKHK · 6563 ETK · 5846 FSEK Uyumlu</span>
      </div>
    </footer>
  `;
}

export function renderCookieConsentUi(cookieState) {
  const { decided, modalOpen, analytics } = cookieState;
  const banner = !decided && !modalOpen ? `
    <aside class="cookie-banner no-print" role="dialog" aria-label="Çerez Onayı">
      <div>
        <strong style="color:#ffffff;font-size:15px">Çerez Tercihleriniz (KVKK Uyumlu)</strong>
        <p>
          Oturum güvenliği için zorunlu çerezler kullanılır. Google Analytics (GA4) yalnızca açık onayınızla yüklenir.
          Yazı tipleri yerel sunulur; yurt dışına IP aktarımı yapılmaz.
          <a href="/privacy" data-nav="/privacy">Gizlilik Politikası</a>
        </p>
      </div>
      <div class="cookie-actions">
        <button type="button" class="btn btn-sm" id="cookie-reject-btn">Sadece Zorunlu</button>
        <button type="button" class="btn btn-sm" id="cookie-settings-btn">Tercihler</button>
        <button type="button" class="btn-iris btn-sm" id="cookie-accept-all-btn">Tümünü Kabul Et</button>
      </div>
    </aside>
  ` : '';

  const modal = modalOpen ? `
    <div class="modal-backdrop no-print" role="dialog" aria-modal="true" aria-label="Çerez Tercihleri">
      <div class="modal-box">
        <span class="eyebrow" style="margin-bottom:8px">KVKK &amp; ÇEREZ YÖNETİMİ</span>
        <h2 class="dala-heading-sm" style="margin-bottom:12px">Çerez Tercihleri</h2>
        <p class="dala-body" style="font-size:15px">
          Hangi çerez kategorilerine izin vereceğinizi aşağıdan seçebilirsiniz. Tercihinizi dilediğiniz zaman sayfa altındaki "Çerez Tercihleri" bağlantısından değiştirebilirsiniz.
        </p>
        <div class="form-grid" style="margin:18px 0 24px">
          <div class="panel" style="padding:16px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>Zorunlu Güvenlik &amp; Oturum Çerezleri</strong>
              <span class="badge badge-verdant">Her Zaman Aktif</span>
            </div>
            <p style="margin:8px 0 0;font-size:13px;color:var(--color-ash-gray)">CSRF koruması, oturum doğrulaması ve dil seçimi için gereklidir.</p>
          </div>
          <label class="panel checkbox-row" style="padding:16px">
            <input type="checkbox" id="cookie-analytics-toggle" ${analytics ? 'checked' : ''} />
            <div>
              <strong style="color:#ffffff">Analitik Çerezler (Google Analytics 4)</strong>
              <p style="margin:6px 0 0;font-size:13px;color:var(--color-ash-gray)">Anonimleştirilmiş ziyaret ve performans ölçümü (yalnızca onayınızla yüklenir).</p>
            </div>
          </label>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:flex-end">
          <button type="button" class="btn btn-sm" id="cookie-modal-close-btn">İptal</button>
          <button type="button" class="btn-iris btn-sm" id="cookie-modal-save-btn">Tercihleri Kaydet</button>
        </div>
      </div>
    </div>
  ` : '';

  return `${banner}${modal}`;
}

export function renderPrivacyView() {
  return `
    <main class="container-narrow">
      <span class="eyebrow">6698 SAYILI KVKK AYDINLATMA METNİ</span>
      <h1 class="dala-heading-lg">Gizlilik Politikası</h1>
      <p class="dala-body">Son güncelleme: ${new Date().toLocaleDateString('tr-TR')}. Veri Sorumlusu: ${esc(LEGAL_SENDER_ADDRESS)}.</p>

      <div class="form-grid" style="margin-top:32px;gap:24px">
        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">1. Hangi Verileri Neden Topluyoruz?</h2>
          <p class="dala-body" style="font-size:15px">
            <strong>Ad-Soyad, E-posta, Şirket Bilgisi:</strong> Hesap oluşturma, canlı teklif odalarını yönetme, SHA-256 anlaşma mührü üretme, iletişim taleplerinizi yanıtlama ve (yalnızca açık onayınızla) ürün bülteni gönderme amacıyla işlenir.
            <strong>Güvenlik Kayıtları (IP &amp; Zaman Damgası):</strong> 5651 sayılı Kanun ve siber güvenlik (rate-limit, yetkisiz erişim önleme) kapsamında saklanır.
          </p>
        </section>

        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">2. Yerel Yazı Tipleri — Yurt Dışına Sıfır IP Aktarımı</h2>
          <p class="dala-body" style="font-size:15px">
            MIHENK, Google Fonts, Adobe Typekit veya herhangi bir yurt dışı font CDN sunucusu kullanmaz. Sayfayı açtığınız anda IP adresiniz üçüncü taraf yazı tipi sunucularına aktarılmaz; tüm tipografi yerel olarak sunulur.
          </p>
        </section>

        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">3. Çerezler ve Analitik (GA4)</h2>
          <p class="dala-body" style="font-size:15px">
            Yalnızca oturum ve CSRF güvenliği için zorunlu çerezler varsayılan olarak aktiftir. Google Analytics (GA4) analitik çerezleri, çerez onay bandında açık rıza vermediğiniz sürece yüklenmez ve veri toplamaz.
          </p>
        </section>

        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">4. KVKK Madde 11 Kapsamındaki Haklarınız</h2>
          <p class="dala-body" style="font-size:15px">
            Kişisel verilerinizin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini talep etme ve veri işleme itirazında bulunma haklarınız için <a href="/contact" data-nav="/contact">İletişim</a> sayfamızdan veya <strong>tayfun@mihenklabs.io</strong> adresinden başvurabilirsiniz.
          </p>
        </section>
      </div>
    </main>
  `;
}

export function renderTermsView(settings) {
  const proPrice = Number(settings?.pro_price_try || 890);
  const agencyPrice = Number(settings?.agency_price_try || 2990);
  return `
    <main class="container-narrow">
      <span class="eyebrow">6502 TKHK &amp; 5846 FSEK UYUMLU</span>
      <h1 class="dala-heading-lg">Kullanım Şartları ve Abonelik Koşulları</h1>
      <p class="dala-body">Platformu kullanarak aşağıdaki şartları ve Türkiye Cumhuriyeti mevzuatına uygun abonelik kurallarını kabul etmiş sayılırsınız.</p>

      ${renderTurkishRenewalTerms('Pro / Ajans Abonelikleri', `₺${proPrice} / ₺${agencyPrice} (KDV Dahil)`)}

      <div class="form-grid" style="margin-top:24px;gap:24px">
        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">1. Hizmet Tanımı ve Sorumluluk</h2>
          <p class="dala-body" style="font-size:15px">
            MIHENK, satıcıların etkileşimli teklif odaları oluşturmasını ve SHA-256 bütünlük mührü üretmesini sağlayan teknik bir yazılım platformudur. Teklif odalarındaki metin, fiyat ve görseller ilgili satıcı kullanıcı tarafından oluşturulur.
          </p>
        </section>

        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">2. Telif Hakkı (5846 FSEK) ve İçerik Kaldırma</h2>
          <p class="dala-body" style="font-size:15px">
            Kullanıcılar yalnızca telif hakkına sahip oldukları veya lisanslı görsel ve içerikleri yükleyebilir. Telif ihlali tespit edildiğinde <a href="/report" data-nav="/report">Telif / İçerik Bildirim Merkezi</a> üzerinden yapılan başvurular anında yöneticiye iletilir ve ihlal eden içerik derhal kaldırılır.
          </p>
        </section>

        <section class="panel">
          <h2 style="margin:0 0 10px;font-weight:400">3. E-posta İletişimi ve Çıkış Hakkı (6563 ETK)</h2>
          <p class="dala-body" style="font-size:15px">
            Ticari ve bilgilendirme amaçlı bülten e-postaları yalnızca açık onayınızla gönderilir; her e-postada tek tıkla çıkış bağlantısı ve açık gönderici adresi yer alır.
          </p>
        </section>
      </div>
    </main>
  `;
}

export function renderFaqView() {
  return `
    <main class="container-narrow">
      <span class="eyebrow">SIK SORULAN SORULAR</span>
      <h1 class="dala-heading-lg">Aklınızdaki tüm soruların net yanıtları.</h1>
      <p class="dala-body">MIHENK canlı teklif motoru, KVKK gizliliği, abonelik yenileme şartları ve telif koruma süreçleri hakkında en sık sorulan sorular.</p>
      <div class="faq-list">
        ${FAQ_DATA.map((item, idx) => `
          <details class="faq-item" ${idx === 0 ? 'open' : ''}>
            <summary>${esc(item.q)}</summary>
            <div class="faq-answer">${esc(item.a)}</div>
          </details>
        `).join('')}
      </div>
      <div style="margin-top:36px;display:flex;gap:16px;flex-wrap:wrap">
        <button class="btn-iris" data-nav="/contact">Bize Soru Sorun →</button>
        <button class="btn-ghost" data-nav="/deal/ai-ticaret-buyume-2026?demo=1">Canlı Demo Odasını İncele</button>
      </div>
    </main>
  `;
}

export function renderContactView(contactState) {
  const { contactResult, newsletterResult } = contactState;
  return `
    <main class="container">
      <div style="max-width:760px;margin-bottom:40px">
        <span class="eyebrow">İLETİŞİM, DEMO &amp; BÜLTEN</span>
        <h1 class="dala-heading-lg">Ekibimizle doğrudan bağlantı kurun.</h1>
        <p class="dala-body">Sorularınız, kurumsal demo talepleriniz veya KVKK başvurularınız için formu doldurun; tüm formlar canlı sunucumuz tarafından doğrulanır ve kaydedilir.</p>
      </div>

      <div class="dala-split">
        <section class="panel">
          <h2 class="dala-heading-sm" style="margin-bottom:18px">İletişim &amp; Demo Formu</h2>
          ${contactResult ? `<div class="alert alert-ok"><strong>Gönderildi (${esc(contactResult.id)}):</strong> ${esc(contactResult.message)}</div>` : ''}
          <form id="contact-form" class="form-grid">
            <div class="form-row-2">
              <div class="field">
                <label for="contact-name">Ad Soyad *</label>
                <input id="contact-name" name="name" type="text" required placeholder="Adınız Soyadınız" />
              </div>
              <div class="field">
                <label for="contact-email">E-posta *</label>
                <input id="contact-email" name="email" type="email" required placeholder="ornek@sirketiniz.com" />
              </div>
            </div>
            <div class="form-row-2">
              <div class="field">
                <label for="contact-company">Şirket / Ajans</label>
                <input id="contact-company" name="company" type="text" placeholder="Şirket adınız (opsiyonel)" />
              </div>
              <div class="field">
                <label for="contact-topic">Konu</label>
                <select id="contact-topic" name="topic">
                  <option value="demo">Canlı Demo Talebi</option>
                  <option value="destek">Teknik Destek</option>
                  <option value="abonelik">Abonelik &amp; Fatura / İptal</option>
                  <option value="kvkk">KVKK Veri Talebi</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="contact-message">Mesajınız *</label>
              <textarea id="contact-message" name="message" rows="4" required placeholder="İhtiyacınızı kısaca yazın..."></textarea>
            </div>
            ${renderKvkkPurposeNotice('Ad-soyad, e-posta, şirket ve mesaj bilgileriniz yalnızca talebinize yanıt vermek ve destek sürecini yürütmek amacıyla işlenir.')}
            <label class="checkbox-row">
              <input type="checkbox" name="kvkkAccepted" required />
              <span>Kişisel verilerimin yukarıdaki amaçla işlenmesine ilişkin <a href="/privacy" data-nav="/privacy">KVKK Aydınlatma Metni</a>'ni okudum ve onaylıyorum.</span>
            </label>
            <button type="submit" class="btn-iris">Mesajı Gönder →</button>
          </form>
        </section>

        <section class="panel">
          <h2 class="dala-heading-sm" style="margin-bottom:14px">Ürün Bülteni (6563 ETK Uyumlu)</h2>
          <p class="dala-body" style="font-size:15px">
            Yeni özellikler ve B2B satış içgörüleri için abone olun. Her bülten e-postasında tek tıkla <strong>Abonelikten Çık</strong> bağlantısı ve açık gönderici adresimiz bulunur.
          </p>
          <form id="newsletter-form" class="form-grid" style="margin-top:16px">
            <div class="field">
              <label for="nl-name">Adınız</label>
              <input id="nl-name" name="name" type="text" placeholder="Adınız (opsiyonel)" />
            </div>
            <div class="field">
              <label for="nl-email">E-posta Adresiniz *</label>
              <input id="nl-email" name="email" type="email" required placeholder="bulten@sirketiniz.com" />
            </div>
            ${renderKvkkPurposeNotice('E-posta adresiniz yalnızca MIHENK ürün güncellemeleri ve bülten gönderimi için kullanılır; istediğiniz an tek tıkla çıkabilirsiniz.')}
            <label class="checkbox-row">
              <input type="checkbox" name="kvkkAccepted" required />
              <span>6563 sayılı ETK ve KVKK kapsamında bülten e-postası almayı onaylıyorum.</span>
            </label>
            <button type="submit" class="btn-iris">Bültene Abone Ol →</button>
          </form>

          ${newsletterResult ? `
            <div class="alert alert-ok" style="margin-top:20px">
              <strong>Aboneliğiniz Aktif Edildi (${esc(newsletterResult.email)})</strong>
              <div style="margin-top:10px;padding:12px;border:1px solid var(--hairline);border-radius:12px;font-size:12px;background:#000">
                <div style="color:var(--color-saffron-spark);font-weight:600;margin-bottom:6px">ABONELİK E-POSTASI ALT BİLGİ ÖNİZLEMESİ:</div>
                <div>Gönderici Adresi: ${esc(newsletterResult.senderAddress)}</div>
                <div style="margin-top:6px">
                  Bu e-postaları almak istemiyorsanız tek tıkla çıkış yapabilirsiniz:
                  <a href="${esc(newsletterResult.unsubscribeUrl)}" data-nav="${esc(new URL(newsletterResult.unsubscribeUrl).pathname)}">Abonelikten Çık (${esc(new URL(newsletterResult.unsubscribeUrl).pathname)})</a>
                </div>
              </div>
            </div>
          ` : ''}
        </section>
      </div>
    </main>
  `;
}

export function renderReportView(reportState) {
  const { targetUrl, targetSlug, result } = reportState;
  return `
    <main class="container-narrow">
      <span class="eyebrow">5846 SAYILI FSEK &amp; KULLANICI İÇERİĞİ MODERASYONU</span>
      <h1 class="dala-heading-lg">Telif Hakkı veya İçerik Bildirimi</h1>
      <p class="dala-body">
        Bir kullanıcının yüklediği görselin telif hakkınızı ihlal ettiğini veya uygunsuz bir kullanıcı içeriği barındırdığını düşünüyorsanız bu formu gönderin.
        Bildirim anında yönetici paneline düşer ve içerik hızlıca kaldırılır.
      </p>

      ${result ? `
        <div class="alert alert-ok" style="margin-top:20px">
          <strong>Bildiriminiz Kaydedildi — Takip Kodu: ${esc(result.reportId)}</strong><br/>
          ${esc(result.message)}
        </div>
      ` : ''}

      <section class="panel" style="margin-top:24px">
        <form id="report-form" class="form-grid">
          <div class="form-row-2">
            <div class="field">
              <label for="rep-type">Bildirim Türü *</label>
              <select id="rep-type" name="reportType">
                <option value="copyright">Telif Hakkı İhlali / İzinsiz Görsel (5846 FSEK)</option>
                <option value="user_content">Uygunsuz veya Yanıltıcı Kullanıcı İçeriği</option>
              </select>
            </div>
            <div class="field">
              <label for="rep-slug">İlgili Anlaşma Kodu (Slug)</label>
              <input id="rep-slug" name="targetDealSlug" type="text" value="${esc(targetSlug || '')}" placeholder="ör. ai-ticaret-buyume-2026" />
            </div>
          </div>
          <div class="field">
            <label for="rep-url">İhlal İçeren Sayfa veya Görsel URL'si</label>
            <input id="rep-url" name="targetUrl" type="text" value="${esc(targetUrl || '')}" placeholder="https://mihenk-deal-engine.onrender.com/deal/..." />
          </div>
          <div class="form-row-2">
            <div class="field">
              <label for="rep-name">Ad Soyad / Hak Sahibi *</label>
              <input id="rep-name" name="reporterName" type="text" required placeholder="Adınız Soyadınız" />
            </div>
            <div class="field">
              <label for="rep-email">E-posta Adresiniz *</label>
              <input id="rep-email" name="reporterEmail" type="email" required placeholder="hak-sahibi@ornek.com" />
            </div>
          </div>
          <div class="field">
            <label for="rep-reason">İhlal Açıklaması ve Kaldırma Talebi *</label>
            <textarea id="rep-reason" name="reason" rows="4" required placeholder="Telifli görsel veya içerik hakkında kısa bilgi ve kaldırma talebinizi yazın..."></textarea>
          </div>
          ${renderKvkkPurposeNotice('Bildiren adı, e-posta ve açıklama bilgileriniz yalnızca 5846 sayılı FSEK telif/içerik inceleme sürecini yürütmek ve sonucu size bildirmek amacıyla işlenir.')}
          <button type="submit" class="btn-iris">Bildirimi Yöneticiye İlet →</button>
        </form>
      </section>
    </main>
  `;
}

export function renderUnsubscribeView(unsubState) {
  return `
    <main class="container-narrow">
      <span class="eyebrow">6563 SAYILI ETK · ABONELİK ÇIKIŞI</span>
      <h1 class="dala-heading-lg">E-posta Aboneliğinden Çıkış</h1>
      ${unsubState.loading ? `<p class="dala-body">Çıkış işleminiz doğrulanıyor...</p>` : unsubState.result ? `
        <div class="alert alert-ok" style="margin-top:20px">
          <strong>${esc(unsubState.result.email)}</strong> adresi bülten listesinden başarıyla çıkarıldı. Artık bülten e-postası almayacaksınız.
        </div>
        <p class="dala-body" style="font-size:14px">Gönderici Adresi: ${esc(unsubState.result.senderAddress || LEGAL_SENDER_ADDRESS)}</p>
      ` : `
        <div class="alert alert-warn" style="margin-top:20px">
          ${esc(unsubState.error || 'Geçerli bir abonelik çıkış bağlantısı kullanın veya İletişim sayfasından talepte bulunun.')}
        </div>
      `}
      <div style="margin-top:24px">
        <button class="btn-iris" data-nav="/">Ana Sayfaya Dön →</button>
      </div>
    </main>
  `;
}

export function renderNotFoundView() {
  return `
    <main class="container-narrow" style="text-align:left;padding-top:64px">
      <span class="eyebrow">HATA 404 · SAYFA BULUNAMADI</span>
      <h1 class="hero-display" style="margin-bottom:20px">404.</h1>
      <p class="dala-body">
        Aradığınız sayfa kaldırılmış, taşınmış veya adresi hatalı yazılmış olabilir.
        Aşağıdaki bağlantılardan canlı anlaşma motoruna hemen dönebilirsiniz.
      </p>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:28px;align-items:center">
        <button class="btn-iris" data-nav="/">Ana Sayfaya Dön →</button>
        <button class="btn-ghost" data-nav="/deal/ai-ticaret-buyume-2026?demo=1">Canlı Demo Odası</button>
        <button class="btn-ghost" data-nav="/faq">Sık Sorulan Sorular</button>
        <button class="btn-ghost" data-nav="/contact">İletişim</button>
      </div>
    </main>
  `;
}

let constellationRaf = null;

export function initConstellationCanvas() {
  if (constellationRaf) {
    cancelAnimationFrame(constellationRaf);
    constellationRaf = null;
  }
  const canvas = document.getElementById('constellation-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 560;
  const h = canvas.clientHeight || 440;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const palette = ['#8052ff', '#ffb829', '#15846e', '#c084fc', '#38bdf8', '#f472b6'];
  const particles = [];
  const cx = w * 0.52;
  const cy = h * 0.5;

  // Deterministic pseudo-random for crisp organic neural constellation
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 320; i++) {
    const isBrain = i < 250;
    let x, y;
    if (isBrain) {
      const lobe = i % 2 === 0 ? -1 : 1;
      const angle = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.58);
      x = cx + lobe * (w * 0.12) + Math.cos(angle) * (w * 0.24) * r;
      y = cy + Math.sin(angle) * (h * 0.34) * r + Math.sin(x * 0.02) * 14;
    } else {
      x = rand() * w;
      y = rand() * h;
    }
    particles.push({
      bx: x,
      by: y,
      size: isBrain ? 3 + rand() * 5 : 2.5 + rand() * 3.5,
      rot: rand() * Math.PI * 2,
      speed: (rand() - 0.5) * 0.014,
      phase: rand() * Math.PI * 2,
      color: palette[Math.floor(rand() * palette.length)],
      alpha: isBrain ? 0.55 + rand() * 0.45 : 0.2 + rand() * 0.3
    });
  }

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;

  function draw() {
    ctx.clearRect(0, 0, w, h);
    frame += 0.015;
    for (const p of particles) {
      const px = p.bx + Math.sin(frame + p.phase) * 3.5;
      const py = p.by + Math.cos(frame * 0.8 + p.phase) * 3.5;
      const rot = p.rot + frame * p.speed * 18;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.beginPath();
      const s = p.size;
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.86, s * 0.72);
      ctx.lineTo(-s * 0.86, s * 0.72);
      ctx.closePath();
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }
    if (!reduced && document.getElementById('constellation-canvas') === canvas) {
      constellationRaf = requestAnimationFrame(draw);
    }
  }

  draw();
}
