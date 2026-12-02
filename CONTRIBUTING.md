# Contributing to `fiqh-muashir`

Terima kasih telah berkontribusi membangun infrastruktur pengetahuan fikih & fatwa kontemporer yang terbuka, auditable, dan bebas halusinasi.

## Prinsip Wajib Kontribusi Data Fatwa

1. **Verifikasi Sumber Resmi (`Zero Hallucination`)**
   - Setiap nomor fatwa/resolusi, tahun penetapan, judul resmi, dan tautan `official_source_url` wajib berasal dari dokumen atau portal resmi otoritas penerbit (DSN-MUI, MUI, IIFA/OIC, AAOIFI, DSAS-IAI, PBNU/LBM NU, Majelis Tarjih PP Muhammadiyah).
   - Jangan pernah menebak nomor fatwa, nomor standar, nomor surah/ayat Al-Qur'an, maupun nomor hadis.
2. **Bebas Pelanggaran Hak Cipta (`Copyright-Safe by Design`)**
   - **DILARANG** menyalin mentah teks lengkap PDF fatwa, standar AAOIFI, atau buku komersial ke dalam korpus.
   - Tulis `ruling_summary`, `conditions_and_constraints`, dan `illat` sebagai **parafrase faktual yang ringkas dan akurat**.
3. **Kontrak URI Kanonik**
   - Gunakan format `fatwa:<authority>:<id>` dengan lowercase kebab-case (contoh: `fatwa:dsn-mui:144-2021`).
   - Pastikan seluruh `linked_citations` memakai prefix kanonik (`quran:<surah>:<ayah>`, `hadith:<collection>:<number>`, `shamela:<book_id>:<vol>:<page>`, atau `turath:<book_slug>:<node_id>`).
   - Isi `verified_date` dengan format ketat `YYYY-MM-DD` (jangan pernah string kosong `""`) dan `verification_status` sebagai `verified_official` (hanya jika diverifikasi langsung dari sumber resmi) atau `draft_needs_review`.

## Alur Kerja Pull Request

1. Fork repositori ini dan buat branch baru (misal `feat/add-dsn-mui-144-2021`).
2. Tambahkan record JSON dalam satu baris (JSONL valid) ke file yang sesuai di `data/fatwas/`.
3. Bila menambahkan relasi `cross_authority_compare`, pastikan `target_uri` mengarah ke entri yang valid di korpus.
4. Jalankan rangkaian verifikasi lokal:
   ```bash
   npm run validate
   npm run sync-readme
   npm run typecheck
   npm test
   npm run build
   ```
5. Ajukan Pull Request menggunakan template `add-fatwa.md` dan sertakan tautan sumber resmi yang Anda periksa.
