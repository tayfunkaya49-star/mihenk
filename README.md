# MIHENK — Canlı Teklif, Tereddüt Radarı & Kriptografik Anlaşma Motoru

> **Living Deal Room, Behavioral Hesitation Radar & Cryptographic Scope-Lock Engine**

MIHENK, B2B hizmet sağlayıcıların, ajansların, yazılım stüdyolarının ve danışmanların statik PDF tekliflerle müşteri kaybetmesini bitiren; müşteriye etkileşimli bir anlaşma odası sunarken satıcıya arka planda **gerçek zamanlı tereddüt radarı**, **otonom kâr marjı korumalı ikna kalkanı** ve **SHA-256 kriptografik kapsam mührü** sağlayan tam yığın (full-stack) gelir motorudur.

## Neden Benzersiz? (4 Parçalı Mavi Okyanus Mimarisi)
1. **Etkileşimli Kapsam-Hız-Ödeme Fiziği**: Alıcı opsiyonel modülleri açıp kapatır, teslimat hızını seçer, ödeme planını belirler; sunucu tarafındaki taban marj kilidi (`min_margin_floor`) satıcı kârını matematiksel olarak korur.
2. **Sessiz Davranışsal Tereddüt Radarı (Deal X-Ray + SSE)**: Bölüm kalma süreleri, modül aç-kapa kararsızlığı ve çıkış niyeti (exit-intent) anlık analiz edilerek **Kapanış İhtimali (%)** ve somut itiraz teşhisi üretilir.
3. **Otonom Gizli Kalkan (Smart Guardrail)**: Satıcının önceden tanımladığı gizli kurallar, yalnızca alıcı çıkış niyeti veya yüksek tereddüt gösterdiğinde tek seferlik 24 saatlik hızlı onay avantajı açar — taban fiyatı asla sızdırmaz.
4. **SHA-256 Kriptografik Kapsam Mührü & Kurcalama Laboratuvarı**: Onaylanan kapsam kanonik JSON'a dönüştürülüp SHA-256 ile mühürlenir (`MHK-...`), resmi PDF çıktısı alınır ve bağımsız olarak doğrulanabilir.

## Hızlı Başlangıç

Sıfır harici bağımlılık (Zero-dependency) ile doğrudan Node.js (>= 22, yerleşik `node:sqlite`) üzerinde çalışır:

```bash
cd mihenk
node server.mjs
```

Tarayıcıda açın: `http://127.0.0.1:3737`

### Testleri Çalıştırma

```bash
cd mihenk
node --test test/smoke.test.mjs
```

## Para Kazanma & Ticarileştirme Modeli
- **Free (Viral Büyüme Motoru — ₺0):** Ayda 3 canlı teklif odası + SHA-256 mühür. Her Alıcı Odasının altında `"MIHENK ile mühürlendi — Kendi canlı teklif odanızı 60 saniyede kurun"` viral B2B köprüsü.
- **Pro (₺890 / $29 ay):** Sınırsız teklif, X-Ray Tereddüt Radarı, Otonom Gizli Kalkan, özel marka alanı.
- **Agency + Ödeme Komisyonu (₺2.990 / $99 ay + %0.75):** Çoklu ekip, Iyzico / Stripe tek tıkla başlangıç tahsilat linki, API ve webhook entegrasyonu.

## Dosya Yapısı
- `server.mjs`: HTTP REST + SSE canlı yayın sunucusu ve statik dosya servisi
- `lib/engine.mjs`: Fiyatlandırma fiziği, taban marj kilidi, tereddüt analizi, otonom kalkan ve SHA-256 mühür motoru
- `lib/db.mjs`: `node:sqlite` şeması ve 3 hazır demo anlaşma (TRY, USD ve pre-sealed sertifika)
- `public/`: Çok dilli (`TR` / `EN`) SPA arayüzü, baskıya uygun `@media print` sözleşme çıktısı ve Gelir Simülatörü
- `test/smoke.test.mjs`: Uçtan uca API, gizlilik, marj koruması ve kriptografik bütünlük testleri
