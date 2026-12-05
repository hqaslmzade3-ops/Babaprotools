# Google ile giriş — kurulum (File Converter için)

Kod hazır; **Supabase ve Google tarafında 3 ayarı sen yapmalısın** (hesap ayarı, koddan yapılamaz).
File Transfer hesap istemez; bu giriş yalnızca File Converter içindir.

1. **Google Cloud Console** → APIs & Services → *OAuth consent screen* (External) → sonra *Credentials → Create OAuth client ID → Web application*.
   * *Authorized redirect URIs*: `https://<PROJE-REF>.supabase.co/auth/v1/callback`
   * Çıkan **Client ID** ve **Client secret**'i kopyala.
2. **Supabase** → Authentication → Providers → **Google** → aç, Client ID / Secret yapıştır, kaydet.
3. **Supabase** → Authentication → URL Configuration → *Site URL* = `https://alanadin.com`, *Redirect URLs* listesine aynı adresi ekle.
4. `.env`: `VITE_SUPABASE_URL` ve `VITE_SUPABASE_ANON_KEY` (Supabase → Project Settings → API). Sonra siteyi yeniden derle.

Apple girişi varsayılan olarak gizlidir (ücretli Apple Developer hesabı ister). Açmak için `VITE_ENABLE_APPLE=true`.
