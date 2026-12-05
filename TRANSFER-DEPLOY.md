# File Transfer — kurulum ve yayına alma (Deployment)

File Transfer **gerçek bir sunucu** ister (WebSocket + HTTP). Statik hosting (Netlify, Cloudflare Pages…) tek başına yetmez.
Dosyalar sunucuda **geçici** tutulur; oda kapanınca silinir. Hiçbir şey taklit edilmez: sunucu yoksa sayfa "Sunucuya ulaşılamıyor" der.

## En kolay yol: tek sunucu (site + API birlikte)

```bash
npm install
npm run build          # siteyi dist/ klasörüne derler
npm run server         # http://localhost:8787  (site + File Transfer API)
```

Aynı adres hem siteyi hem `/api/transfer` yolunu sunar, ek ayar gerekmez.

### Docker (Render / Railway / Fly.io / VPS)

```bash
docker build -t babapro-tools \
  --build-arg VITE_SUPABASE_URL=https://XXXX.supabase.co \
  --build-arg VITE_SUPABASE_ANON_KEY=XXXX \
  --build-arg VITE_SITE_URL=https://alanadin.com .
docker run -p 8787:8787 -v bpt-data:/data babapro-tools
```

* **Render / Railway / Fly.io:** repoyu bağla, "Dockerfile" seç, port **8787**, build argümanlarını yukarıdaki gibi gir. Alan adını platformdan bağla (HTTPS otomatik).
* **VPS (nginx / Caddy):** konteyneri 8787'de çalıştır, ters proxy'de **WebSocket** yükseltmesini aç. Caddy: `reverse_proxy 127.0.0.1:8787` yeter. nginx: `proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; client_max_body_size 8m;`
* Kamera (QR tarama), panoya kopyalama ve güvenli indirme için site **HTTPS** olmalı (localhost hariç).

## Site ayrı yerde, sunucu ayrı yerde

1. Sunucuyu yukarıdaki gibi yayınla (ör. `https://transfer.alanadin.com`) ve ortam değişkeni ver: `CORS_ORIGIN=https://alanadin.com`
2. Siteyi derlerken: `VITE_TRANSFER_API_URL=https://transfer.alanadin.com`

## Ortam değişkenleri (sunucu) — `server/.env.example`

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` | 8787 | Dinlenen port |
| `DATA_DIR` | `server/data` | Geçici dosyalar (başlangıçta temizlenir) |
| `STATIC_DIR` | `dist` | Derlenmiş site (varsa aynı sunucudan sunulur) |
| `CORS_ORIGIN` | boş | Başka adresten gelen siteye izin (virgülle) |
| `TRUST_PROXY` | 0 | Ters proxy arkasında `1` yap (gerçek IP için) |
| `SERVER_SECRET` | rastgele | İndirme bağlantılarının imza anahtarı |
| `MAX_FILE_MB` | 500 | Dosya başına sınır |
| `CHUNK_KB` | 2048 | Parça boyutu (parçalı yükleme) |
| `ROOM_STORAGE_MB` | 2048 | Oda başına geçici depolama |
| `MAX_PARTICIPANTS` | 12 | Odadaki en fazla cihaz |
| `PARTICIPANT_GRACE_SEC` | 30 | Bağlantısı kopan cihazın odada kalma süresi |
| `ROOM_EMPTY_GRACE_SEC` | 30 | Oda boşaldıktan sonra kapanma gecikmesi |
| `ROOM_MAX_AGE_HOURS` | 24 | Odanın en uzun ömrü |
| `BLOCK_EXECUTABLES` | 1 | .exe/.msi/.bat… ve çalıştırılabilir içerik engeli |

Hız sınırları: oda oluşturma 20/saat/IP, yanlış kod denemesi 15/10 dk/IP, API 1500/dk/IP (`CREATE_ROOM_PER_HOUR`, `JOIN_FAILS_PER_10MIN`, `API_PER_MIN`).

## Nasıl çalışır (özet)

* **Oda:** 24 haneli gizli kimlik + 6 haneli kod. Kod, QR ve bağlantı aynı odaya götürür. Yanlış kod denemeleri sınırlıdır.
* **Yetki:** her cihaz katılırken gizli bir anahtar alır; dosya indirme bağlantıları kısa ömürlü imzalıdır ve yalnızca o dosya gönderildiğinde odada olan cihazlar içindir (sonradan katılan eski içeriği göremez).
* **Parçalı yükleme:** dosya 2 MB'lık parçalara bölünür, paralel yüklenir, kopmada otomatik yeniden denenir, tamamlanınca doğrulanır.
* **Kalp atışı:** her 15 sn ping/pong; bağlantısı kopan cihaz önce "çevrimdışı" görünür, `PARTICIPANT_GRACE_SEC` içinde dönerse aynı kimlikle devam eder.
* **Ömür:** odada en az bir cihaz varsa açık kalır; kurucu ayrılsa da devam eder; kimse kalmayınca oda ve dosyaları silinir. Sunucu yeniden başlarsa tüm geçici veriler silinir.

## Sınırlar (dürüst notlar)

* Odalar sunucu belleğindedir → **tek örnek (instance)** çalıştır. Çok örnekli çalıştırmak için Redis + ortak depolama gerekir (yapılmadı).
* Çok büyük dosyalar sunucu diskinizi kullanır; `ROOM_STORAGE_MB` ve `MAX_ROOMS` ile sınırlayın.
* Premium/ödeme yoktur; tüm kullanıcılar aynı sınırlara tabidir.
