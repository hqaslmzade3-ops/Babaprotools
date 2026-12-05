# BaBaPro Tools — Cloudflare

1. Cloudflare panelinde R2 bölümünden `babapro-transfer-files` adlı bucket oluştur.
2. Proje dosyalarını GitHub deposuna yükle.
3. Bilgisayarda proje klasörünü aç ve Node.js 22.22.2+ kur.
4. Terminalde sırayla çalıştır:

```bash
npm install
npx wrangler@latest login
npm run deploy:cloudflare
```

Bu komut Vite sitesini derler ve Worker'ı yayınlar. Cloudflare'da sadece statik dosya yükleme seçeneği kullanılmaz; Worker, Durable Objects ve R2 gerekir.

Yayın sonrası Workers & Pages > `babapro-tools` > Settings > Domains & Routes bölümünden alan adını bağla. Ücretsiz kullanım limitleri geçerlidir; sınırsız depolama değildir. Dosya başına üst sınır 25 MiB'dir. Odalar 30 saniye boş kaldığında temizlenir; en uzun oda ömrü 24 saattir.
