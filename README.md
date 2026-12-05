# BaBaPro Tools

İki ürün, tek platform: **File Converter** (tarayıcıda dosya dönüştürme) ve **File Transfer** (cihazlar arası gerçek zamanlı dosya/metin aktarımı).

| Adres | Sayfa |
|---|---|
| `#/` | BaBaPro Tools ana sayfası (iki hizmet) |
| `#/converter` | File Converter (mevcut dönüştürücü) |
| `#/transfer` | File Transfer — oda oluştur / katıl |
| `#/transfer/join/<odaId>` | Bağlantı / QR ile katılma |
| `#/transfer/room/<odaId>` | Aktif oda |

## Başlangıç

```bash
npm install
cp .env.example .env      # Supabase anahtarlarını doldur (yalnızca File Converter girişi için)
npm run server            # File Transfer sunucusu (8787)
npm run dev               # site (geliştirme) — /api isteklerini 8787'ye yönlendirir
npm test                  # birim + entegrasyon testleri
npm run build             # dist/
npm start                 # site + File Transfer tek sunucuda
```

* Yayına alma: **TRANSFER-DEPLOY.md** · Google girişi: **GOOGLE-LOGIN-SETUP.md** · Dosya dönüştürme motorları: `src/lib/*_engine.ts`
* Dönüştürme motorları tamamen tarayıcıda çalışır (dosyalar cihazdan çıkmaz). Gerçek zamanlı video/ses dönüşümü sırasında sekmeyi açık tut.
* Veritabanı: `supabase/migrations` (yalnızca File Converter geçmişi). History'de dosya baytları 8 MB'a kadar saklanır.
* **Bilinen sınırlar:** WebM/MP4 kaydı tarayıcı codec'ine bağlıdır (Chrome/Edge/Safari); 1 GB üstü dosyalar reddedilir; çok sayfalı taranmış PDF'ten metin (OCR) çıkarılmaz; DWG motoru ~8 MB'lık WebAssembly yükler (yalnızca DWG dönüştürülürken).


## Cloudflare deployment

Cloudflare Workers + Durable Objects + R2 setup: see [CLOUDFLARE-DEPLOY-TR.md](./CLOUDFLARE-DEPLOY-TR.md).
