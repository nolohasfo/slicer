# Panduan Integrasi ke `sibi.uno` (Dewaweb Cloud Hosting)

Karena Cloud Hosting cPanel Dewaweb tidak bisa menjalankan binary slicer native (`OrcaSlicer`/`PrusaSlicer CLI`), arsitektur terbaik adalah **Frontend statis di Dewaweb (`sibi.uno/slicer`)** + **Backend Slicer di luar cPanel (`api-slicer.sibi.uno`)**.

---

## Langkah 1: Jalankan Backend Slicer (`api-slicer.sibi.uno`)

Pilih salah satu:

### Opsi A — Online 24/7 via Docker (VPS / Railway / Fly.io / Render)
Folder ini sudah punya `Dockerfile` (Linux + Node.js + PrusaSlicer CLI).

**Contoh deploy di VPS Linux (Docker):**
```bash
docker build -t sibi-slicer .
docker run -d --name sibi-slicer --restart unless-stopped \
  -p 3001:3001 \
  -e CORS_ORIGINS="https://sibi.uno,https://www.sibi.uno,https://slicer.sibi.uno" \
  sibi-slicer
```
Lalu arahkan subdomain `api-slicer.sibi.uno` ke IP VPS (via **Zone Editor** di cPanel Dewaweb → `A Record`), dan pasang SSL/HTTPS (Nginx + Certbot atau Cloudflare Proxy).

*(Kalau deploy ke **Railway** atau **Fly.io**, cukup push repo ini ke GitHub → Connect Repo → otomatis terdeteksi `Dockerfile` dan langsung dapat HTTPS!)*

### Opsi B — Gratis untuk Tes dari PC Lokal (Cloudflare Tunnel)
Jika domain `sibi.uno` pakai DNS Cloudflare (atau gratis di Cloudflare Zero Trust):
1. Pastikan server lokal jalan (`npm start` di port `3001`).
2. Jalankan Cloudflare Tunnel (`cloudflared tunnel`) mengarah ke `http://localhost:3001` dengan hostname `api-slicer.sibi.uno`.

---

## Langkah 2: Build Frontend Khusus `sibi.uno`

Jalankan di PowerShell (ganti URL sesuai backend kamu di Langkah 1):

```powershell
$env:VITE_API_BASE="https://api-slicer.sibi.uno"
npm run build
```

Hasil build siap upload ada di folder:
`client/dist/` (berisi `index.html` dan folder `assets/`).

---

## Langkah 3: Upload ke cPanel Dewaweb

1. Login ke **cPanel Dewaweb** → buka **File Manager**.
2. Masuk ke folder `public_html/`.
3. Buat folder baru bernama **`slicer`** (`public_html/slicer/`).
4. Upload semua isi folder `client/dist/` (`index.html` dan folder `assets/`) ke dalam `public_html/slicer/`.
5. Selesai! Buka **`https://sibi.uno/slicer/`** di browser.

> **Alternatif paling praktis:** Kalau kamu deploy Docker di `slicer.sibi.uno`, frontend-nya sudah otomatis ikut jalan di sana. Di halaman `sibi.uno` cukup pasang link menu ke `https://slicer.sibi.uno` atau embed pakai:
> ```html
> <iframe src="https://slicer.sibi.uno" style="width:100%;height:90vh;border:0;"></iframe>
> ```
