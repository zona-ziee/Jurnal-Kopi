# Jurnal Kopi — Coffee Journal & Brew Tracker (PWA)

PWA mobile-first untuk satu pengguna dengan tema monokrom **"Kopi hitam & susu"** (tema SUSU & HITAM), database Google Sheets, dan penyimpanan stiker di Google Drive.

- Aplikasi utama: `/`
- Halaman uji kelayakan (Tahap 0B — paste Salin Subjek iOS, WebGPU, benchmark model): `/#/spike`

## Langkah Setup & Deploy Google Apps Script (Dari Sheet)
1. Gunakan akun **Gmail pribadi** (akun kantor/sekolah sering memblokir izin *anyone with link* di Google Drive).
2. Buat Google Sheet baru yang kosong.
3. Buka **Extensions > Apps Script** (wajib terikat ke Sheet, bukan standalone).
4. Salin isi `apps-script/Code.gs` ke `Code.gs`.
5. Aktifkan manifes: **Project Settings** -> centang **Show "appsscript.json" manifest file in editor**, lalu ganti isinya dengan `apps-script/appsscript.json`.
6. Jalankan fungsi **`setup()`** satu kali di editor Apps Script:
   - Saat pertama kali menjalankan, Google akan menampilkan peringatan *"app belum diverifikasi"* — itu normal untuk skrip milik sendiri; pilih **Advanced > Go to ... (unsafe) > Allow**.
   - `setup()` aman dijalankan ulang (idempotent): tidak menghapus data dan tidak menduplikasi tab `cups` atau folder `coffee-stickers`.
7. Buat token acak baru (bukan API key Google):
   ```bash
   openssl rand -hex 24
   ```
   Di **Project Settings > Script Properties**, tambahkan:
   - Key: `API_TOKEN`
   - Value: hasil `openssl rand -hex 24` di atas.
8. Klik **Deploy > New deployment > Web app**:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
   - Salin URL `/exec`.
9. **Penting**: Setiap kali mengubah kode Apps Script, **WAJIB membuat deployment versi baru** (**Deploy > Manage deployments > Edit > Version: New version > Deploy**). Jika tidak, URL `/exec` tetap menjalankan kode versi lama.

## Deploy Frontend ke GitHub Pages
1. Push repository ini ke GitHub (`main`).
2. Di repo GitHub: **Settings > Pages > Source**, pilih **GitHub Actions**.
3. Di **Settings > Secrets and variables > Actions**, tambahkan:
   - `VITE_API_URL`: URL `/exec` Web App Apps Script
   - `VITE_API_TOKEN`: token yang sama dengan `API_TOKEN` di Script Properties
4. Workflow `.github/workflows/deploy.yml` akan otomatis mengatur `VITE_BASE_PATH` sesuai nama repo, build, dan deploy ke GitHub Pages.

## Batasan Keamanan & Privasi
- `VITE_API_TOKEN` ikut terbundel di frontend statis sehingga hanya berfungsi sebagai pencegah akses iseng, bukan rahasia kriptografis. Jangan pernah menaruh API key layanan lain di `.env` frontend.
- File gambar di folder Drive `coffee-stickers` diset *Anyone with link (View)* agar dapat tampil di PWA.
