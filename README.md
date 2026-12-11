# Creality Web Slicer (`/slice` Web App)

Website lokal untuk mengubah file `.stl` menjadi `.gcode` siap cetak untuk printer 3D **Creality**, lengkap dengan fitur `/slice`:

- **3D Viewport (Three.js):** Preview model `.stl` di atas build plate Creality, atur skala, rotasi X/Y/Z, mirror X, otomatis rata di `Z = 0`, dan peringatan batas bed.
- **Preset Printer Creality:** Ender-3 V3 SE, Ender-3 V3 KE, Ender-3 / Pro / V2, Ender-3 S1 / Pro, K1 / K1C, K1 Max, CR-10.
- **Preset Filamen & Suhu:** PLA, PLA+, Silk PLA, PETG, ABS, ASA, TPU 95A, PA/Nylon (termasuk suhu Layer 1 `+5°C` & fan speed).
- **Optimasi Gramasi & Kecepatan:** Ultra Hemat (Lightning infill), Hemat & Kuat (Gyroid), Kuat Mekanikal (4 walls), dan Speed-Up Draft (0.28 mm + combine infill + temp bump).
- **Pre-Print Verification:** Validasi Bed Bounds, perintah suhu, Safe End G-code, estimasi gramasi, panjang filamen, biaya (Rp), dan waktu cetak.
- **G-code Lab:** Analisis, **Retemp** (ubah suhu aman), dan **Speed-Up** (percepat cetak sambil melindungi Layer 1) pada file `.gcode`.

## Cara Menjalankan

```powershell
npm run build
npm start
```

Lalu buka **http://localhost:3001** di browser.

> Backend otomatis mendeteksi OrcaSlicer Portable di `C:\Users\Julio Raditya\.gemini\antigravity\scratch\Tools\OrcaSlicer\orca-slicer.exe` (atau bisa di-override via env `ORCA_SLICER_PATH`).
