# fiqh-muashir

[![ridloabelian/fiqh-muashir MCP server](https://glama.ai/mcp/servers/ridloabelian/fiqh-muashir/badges/score.svg)](https://glama.ai/mcp/servers/ridloabelian/fiqh-muashir)

**Open Structured Contemporary Islamic Jurisprudence Corpus, Schema Standard, Compiler & MCP Server (1950–2026+) — `v0.2.0`**

`fiqh-muashir` (**الفقه المعاصر**) menjembatani khazanah kitab turats klasik (seperti Maktabah Syamilah dan [`turath-graph`](https://github.com/ridloabelian/turath-graph)) dengan kebutuhan **fatwa dan fikih muamalah kontemporer** (DSN-MUI Indonesia, MUI Ijtima Ulama, DSAS-IAI PSAK Syariah 402–412, AAOIFI Shari'ah Standards, International Islamic Fiqh Academy / IIFA OIC, Bahtsul Masail NU, dan Majelis Tarjih Muhammadiyah) melalui graf sitasi kanonik, kompilasi deterministik zero-native `node:sqlite` FTS5 + Apache Parquet, CLI audit simetri graf, Static Explorer interaktif, dan Model Context Protocol (MCP) Server.

- **Dataset Hugging Face:** [`ridloabelian/fiqh-muashir`](https://huggingface.co/datasets/ridloabelian/fiqh-muashir)
- **Live Explorer:** [`ridloabelian/fiqh-muashir-explorer`](https://huggingface.co/spaces/ridloabelian/fiqh-muashir-explorer)

---

## English Overview

While classical *turath* libraries excel at centuries 1–14 AH primary texts, contemporary Islamic finance, fintech, ZISWAF accounting, and digital ethics rulings (1950–2026+) are fragmented across PDF portals and institutional websites. `fiqh-muashir` provides:

- **Copyright-Safe Open Corpus (`data/fatwas/*.jsonl`)**: Auditable line-by-line JSONL records storing structured metadata, official decree numbers & dates, factual legal paraphrases (`ruling_summary`), conditions, prohibitions, legal ratio (`illat`), symmetric cross-authority comparison edges, primary dalil links (including `turath:masalah:*` links into `turath-graph`), and verified `official_source_url` — without redistributing copyrighted source PDFs.
- **Strict Zod v4 + JSON Schema Draft 2020-12 (`schema/fatwa.schema.json`)**: Enforces exact Surah/Ayah Quran bounds (all 114 surahs / 6,236 ayahs), Hadith/Shamela/Turath URI formats (`turath:<book_slug>` & `turath:<kind>:<slug>`), referential integrity on comparison edges, and non-empty `YYYY-MM-DD` `verified_date` (PyArrow & Hugging Face Dataset Viewer safe).
- **Zero-Native Deterministic Compiler (`Node >= 22.13.0` `node:sqlite`)**: Builds `dist/fiqh-muashir.sqlite` (normalized tables + FTS5 BM25 search with Arabic orthographic & `ال`-prefix normalization), `dist/parquet/fatwas.parquet` (SNAPPY Apache Parquet), `dist/explorer/` (zero-dependency static web explorer with comparison matrix, inbound links, clickable dalil reverse-lookup, and URL deep-linking), and `dist/manifest.json` with SHA-256 checksums for all artifacts including `index.html`.
- **CLI & MCP Server (`fiqh-muashir-mcp`)**: CLI audit/inspection (`validate`, `build`, `get`, `compare`, `search`, `dalil`, `audit --strict-symmetry`, `stats`, `sync-readme`) plus a local stdio MCP server exposing 5 read-only research tools (`search_fatwas`, `get_fatwa`, `compare_authorities`, `find_by_contract`, `list_linked_dalil`).

---

## Statistik Korpus (Terhitung Otomatis saat Build)

<!-- STATS:START -->
- **Total Entri Tervalidasi:** `83` fatwa & standar (`83` `verified_official`, `0` `draft_needs_review`)
- **Rentang Tahun Keputusan:** `1985–2026`
- **Graf Sitasi Dalil Primer:** `248` tautan (`151` Al-Qur'an, `77` Hadis, `0` Shamela, `20` Turath)
- **Tautan Perbandingan Lintas Otoritas:** `190` edge relasi terverifikasi
- **Cakupan Akad & Topik Unik:** `33` jenis akad, `30` topik kanonik

### Distribusi per Otoritas / Lembaga

| Otoritas | Kode | Jumlah Entri |
| :--- | :--- | ---: |
| DSN-MUI (Indonesia) | `dsn-mui` | 22 |
| MUI Komisi Fatwa / Ijtima Ulama | `mui` | 5 |
| IIFA / Majma' Fiqh Islami (OIC) | `iifa` | 18 |
| AAOIFI Shari'ah Standards | `aaoifi` | 19 |
| DSAS-IAI (PSAK Syariah) | `dsas-iai` | 10 |
| Bahtsul Masail NU | `nu-bm` | 4 |
| Majelis Tarjih Muhammadiyah | `muhammadiyah-tarjih` | 5 |

### Distribusi per Domain Fiqih

| Domain | Kode | Jumlah Entri |
| :--- | :--- | ---: |
| Muamalah Digital, Fintech & Kripto | `muamalah_fintech` | 12 |
| ZISWAF & Akuntansi Sosial Syariah | `ziswaf` | 12 |
| Pasar Modal Syariah & Sukuk | `pasar_modal_syariah` | 10 |
| Perbankan & Pembiayaan Syariah | `perbankan_syariah` | 44 |
| Ibadah Kontemporer | `ibadah_kontemporer` | 2 |
| Waris, Wasiat & Keluarga | `waris_keluarga` | 1 |
| AI, Smart Contracts & Etika Digital | `ai_digital` | 2 |
<!-- STATS:END -->

---

## Kontrak URI Kanonik (Ecosystem Interop)

Setiap entri dan sitasi menggunakan URI deterministik agar dapat ditautkan lintas proyek (aplikasi mushaf, pustaka turats, ERP ZISWAF, dan agen AI):

| Tipe Entitas | Format URI Kanonik | Contoh |
| :--- | :--- | :--- |
| Fatwa / Standar | `fatwa:<authority>:<id>` | `fatwa:dsn-mui:004-2000`, `fatwa:aaoifi:ss-8`, `fatwa:iifa:res-237-8-24` |
| Al-Qur'an | `quran:<surah>:<ayah>` | `quran:2:275`, `quran:9:60`, `quran:4:29` |
| Hadis Kanonik | `hadith:<collection>:<number>` | `hadith:bukhari:2737`, `hadith:muslim:1587`, `hadith:ibnmajah:2340` |
| Maktabah Syamilah | `shamela:<book_id>:<vol>:<page>` | Opsional jika nomor kitab/jilid/halaman terverifikasi |
| Pustaka Turath | `turath:<book_slug>:<node_id>` | Opsional jika node pustaka klasik terverifikasi |

---

## Arsitektur Kompilasi

```text
data/fatwas/*.jsonl (CC-BY-4.0)
   │
   ▼  Zod v4 + Cross-Ref + Quran Bounds Validator (`npm run validate`)
   ├──▶ schema/fatwa.schema.json   (JSON Schema Draft 2020-12)
   ├──▶ dist/fiqh-muashir.sqlite   (SQLite + FTS5 unicode61 + relasi graf)
   ├──▶ dist/parquet/fatwas.parquet (Apache Parquet SNAPPY, siap HF Hub / DuckDB)
   ├──▶ dist/explorer/             (Static Explorer HTML + corpus.json, siap CF Pages)
   └──▶ dist/manifest.json         (SHA-256 sumber & artefak build)
```

---

## Quickstart

### 1. Instalasi & Kompilasi

```bash
git clone https://github.com/ridloabelian/fiqh-muashir.git
cd fiqh-muashir
npm install
npm run validate
npm run build
npm test
```

### 2. CLI Audit & Komparasi Lintas Otoritas

```bash
# Validasi ketat skema, tanggal, sitasi, dan integritas referensi silang
npm run validate

# Audit simetri graf komparasi, topik singleton, dan spesifisitas URL resmi
npm run audit
node dist/js/cli.js audit --strict-symmetry

# Kompilasi deterministik node:sqlite FTS5, Parquet, JSON Schema, Explorer, dan Manifest SHA-256
npm run build

# Bandingkan posisi DSN-MUI, AAOIFI, IIFA, DSAS-IAI, NU, dan Muhammadiyah pada satu topik
node dist/js/cli.js compare murabahah
node dist/js/cli.js compare salam
node dist/js/cli.js compare asuransi-syariah
node dist/js/cli.js compare kripto-aset-digital

# Pencarian FTS5 cepat (mendukung nomor fatwa, kata kunci ID/EN/AR termasuk normalisasi Arab)
node dist/js/cli.js search "04/DSN-MUI/IV/2000"
node dist/js/cli.js search "اجاره"
node dist/js/cli.js search "wakaf produktif" --domain ziswaf

# Inspeksi satu fatwa beserta relasi keluar & masuk, atau reverse-lookup dalil
node dist/js/cli.js get fatwa:dsn-mui:004-2000
node dist/js/cli.js dalil --dalil turath:masalah:akad-istishna
```

### 3. Konfigurasi MCP Server (`fiqh-muashir-mcp`)

Tambahkan ke konfigurasi MCP klien (Antigravity, Claude Desktop, Cursor, Hermes, dll.) setelah menjalankan `npm run build`:

```json
{
  "mcpServers": {
    "fiqh-muashir": {
      "command": "node",
      "args": ["/path/to/fiqh-muashir/dist/js/mcp.js"],
      "env": {
        "FIQH_MUASHIR_DB": "/path/to/fiqh-muashir/dist/fiqh-muashir.sqlite"
      }
    }
  }
}
```

Tools yang tersedia di `fiqh-muashir-mcp`:
1. `search_fatwas` — pencarian FTS5 BM25 dengan filter `authority`, `domain`, `contract`, dan `limit`.
2. `get_fatwa` — detail lengkap satu `canonical_uri` beserta relasi komparasi masuk dan keluar.
3. `compare_authorities` — matriks komparasi lintas otoritas untuk satu topik/akad (`murabahah`, `imbt`, `tawarruq`, `kripto-aset-digital`, `wakaf-uang`, dll.).
4. `find_by_contract` — daftar fatwa yang mengatur akad spesifik (`murabahah`, `mudharabah`, `musyarakah`, `ijarah`, `wakalah`, `qardh`, `sukuk`, `wakaf_uang`, `zakat`).
5. `list_linked_dalil` — inspeksi dalil per fatwa, reverse-lookup lintas fatwa untuk satu ayat/hadis (mis. `quran:2:275`), atau ringkasan dalil teratas di korpus.

---

## Lisensi Ganda (Dual Licensing)

- **Kode Perangkat Lunak (`src/`, `tests/`, `explorer/`)**: [MIT License](./LICENSE)
- **Data Terstruktur & Skema (`data/fatwas/*.jsonl`, `schema/fatwa.schema.json`)**: [Creative Commons Attribution 4.0 International (CC-BY-4.0)](./DATA_LICENSE)

Kontribusi sangat terbuka untuk ustadz, peneliti fikih, analis keuangan syariah, dan developer. Baca panduan di [CONTRIBUTING.md](./CONTRIBUTING.md).
