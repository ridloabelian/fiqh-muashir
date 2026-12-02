## Ringkasan Penambahan / Pembaruan Fatwa

- **Canonical URI(s):** `fatwa:<authority>:<id>`
- **Otoritas Penerbit:** (DSN-MUI / MUI / IIFA / AAOIFI / DSAS-IAI / NU Bahtsul Masail / Majelis Tarjih Muhammadiyah)
- **Tautan Sumber Resmi (`official_source_url`):** https://...

## Checklist Verifikasi & Hak Cipta (Wajib Dicentang)

- [ ] Nomor fatwa, tahun, dan judul telah diverifikasi langsung terhadap portal atau dokumen resmi (`Zero Hallucination`).
- [ ] Seluruh `linked_citations` (`quran:`, `hadith:`, `shamela:`, `turath:`) sudah dicek nomor surah/ayat/hadisnya.
- [ ] `ruling_summary`, `conditions_and_constraints`, dan `illat` ditulis sebagai **parafrase faktual** — tidak menyalin mentah dokumen berhak cipta.
- [ ] Field `verified_date` terisi format `YYYY-MM-DD` (bukan string kosong) dan `verification_status` akurat.
- [ ] Sudah menjalankan `npm run validate && npm run sync-readme && npm run typecheck && npm test && npm run build` tanpa error.
