import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asyncBufferFromFile, parquetReadObjects } from 'hyparquet';
import { afterAll, describe, expect, it } from 'vitest';
import { buildCorpus, inspectArtifactChecksum } from '../src/compiler/index.js';
import { FatwaRepository, sanitizeFtsQuery } from '../src/db/index.js';
import { SCHEMA_VERSION } from '../src/schema/index.js';
import { normalizeArabicSearchText } from '../src/text/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = mkdtempSync(join(tmpdir(), 'fiqh-muashir-build-'));

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('deterministic compiler & SQLite/Parquet verification', () => {
  it('sanitizes tricky FTS5 search queries safely and normalizes Arabic orthography', () => {
    expect(sanitizeFtsQuery('04/DSN-MUI/IV/2000')).toBe('"04"* "DSN"* "MUI"* "IV"* "2000"*');
    expect(sanitizeFtsQuery('Al-Qardh')).toBe('"Al"* "Qardh"*');
    expect(sanitizeFtsQuery('quran:2:275')).toBe('"quran"* "2"* "275"*');
    expect(sanitizeFtsQuery('--- / : ***')).toBe('');
    expect(sanitizeFtsQuery('مُضَارَبَة')).toBe('"مضاربه"*');
    expect(normalizeArabicSearchText('الإجارة المنتهية بالتمليكـ')).toBe(
      'الاجاره المنتهيه بالتمليك'
    );
    expect(normalizeArabicSearchText('مؤونة شريعة مستوفى هيئة')).toBe('موونه شريعه مستوفي هييه');
  });

  it('compiles SQLite FTS5, Parquet, Explorer JSON/HTML, and valid SHA-256 manifest', async () => {
    const distDir = join(tempRoot, 'dist');
    const schemaOut = join(tempRoot, 'schema', 'fatwa.schema.json');

    const result = buildCorpus({
      dataDir: join(ROOT, 'data', 'fatwas'),
      distDir,
      schemaOutPath: schemaOut,
      explorerHtmlSourcePath: join(ROOT, 'explorer', 'index.html')
    });

    const totalFatwas = result.validation.records.length;
    expect(totalFatwas).toBeGreaterThanOrEqual(59);
    expect(result.manifest.schema_version).toBe(SCHEMA_VERSION);
    expect(result.manifest.stats.totalFatwas).toBe(totalFatwas);

    // Verify manifest SHA-256 checksums match actual artifacts on disk
    const sqliteCheck = inspectArtifactChecksum(result.sqlitePath, 'dist/fiqh-muashir.sqlite');
    const parquetCheck = inspectArtifactChecksum(
      result.parquetPath,
      'dist/parquet/fatwas.parquet'
    );
    const explorerHtmlCheck = inspectArtifactChecksum(
      join(distDir, 'explorer', 'index.html'),
      'dist/explorer/index.html'
    );
    expect(sqliteCheck.sha256).toBe(result.manifest.artifacts.sqlite?.sha256);
    expect(parquetCheck.sha256).toBe(result.manifest.artifacts.parquet?.sha256);
    expect(result.manifest.artifacts.explorer_html).toEqual(explorerHtmlCheck);

    // Verify Parquet round-trip using hyparquet
    const asyncBuf = await asyncBufferFromFile(result.parquetPath);
    const pqRows = await parquetReadObjects({ file: asyncBuf });
    expect(pqRows).toHaveLength(totalFatwas);
    for (const row of pqRows) {
      expect(typeof row.canonical_uri).toBe('string');
      expect(String(row.verified_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isInteger(row.year)).toBe(true);
    }

    // Verify Explorer index.html was copied and corpus.json parses cleanly
    const explorerJson = JSON.parse(readFileSync(result.explorerJsonPath, 'utf8')) as {
      records: unknown[];
    };
    expect(explorerJson.records).toHaveLength(totalFatwas);
    expect(readFileSync(join(distDir, 'explorer', 'index.html'), 'utf8')).toContain(
      'fiqh-muashir Explorer'
    );

    // Verify SQLite FTS5 repository queries including special characters & Arabic normalization
    const repo = new FatwaRepository(result.sqlitePath);
    try {
      const byNumber = repo.searchFatwas({ query: '04/DSN-MUI/IV/2000' });
      expect(byNumber.length).toBeGreaterThanOrEqual(1);
      expect(byNumber[0]?.canonical_uri).toBe('fatwa:dsn-mui:004-2000');

      const byArabic = repo.searchFatwas({ query: 'المرابحة' });
      expect(byArabic.some((r) => r.canonical_uri === 'fatwa:dsn-mui:004-2000')).toBe(true);

      const byNormalizedIjarah = repo.searchFatwas({ query: 'اجاره' });
      expect(byNormalizedIjarah.some((r) => r.canonical_uri === 'fatwa:dsn-mui:009-2000')).toBe(
        true
      );
      expect(
        byNormalizedIjarah.find((r) => r.canonical_uri === 'fatwa:dsn-mui:009-2000')?.title_ar
      ).toBe('تمويل الإجارة');

      const byNormalizedMurabahah = repo.searchFatwas({ query: 'مرابحه' });
      expect(byNormalizedMurabahah.some((r) => r.canonical_uri === 'fatwa:dsn-mui:004-2000')).toBe(
        true
      );
      expect(
        byNormalizedMurabahah.find((r) => r.canonical_uri === 'fatwa:dsn-mui:004-2000')?.title_ar
      ).toBe('المرابحة');

      const byNormalizedMudharabah = repo.searchFatwas({ query: 'مُضَارَبَة' });
      expect(
        byNormalizedMudharabah.some((r) => r.canonical_uri === 'fatwa:dsn-mui:007-2000')
      ).toBe(true);

      const byPunctuation = repo.searchFatwas({ query: '---' });
      expect(byPunctuation).toEqual([]);

      const detail = repo.getFatwa('fatwa:dsn-mui:004-2000');
      expect(detail).not.toBeNull();
      expect(detail?.inbound_comparisons.length).toBeGreaterThan(0);
      expect(Object.getPrototypeOf(detail?.inbound_comparisons[0])).toBe(Object.prototype);

      const wakafContracts = repo.findByContract('wakaf_uang');
      expect(wakafContracts.length).toBeGreaterThanOrEqual(5);

      const reverseDalil = repo.listLinkedDalil({ dalil_uri: 'quran:2:275' });
      expect(reverseDalil.mode).toBe('by_dalil');
      expect(reverseDalil.items.length).toBeGreaterThanOrEqual(5);
      expect(Object.getPrototypeOf(reverseDalil.items[0])).toBe(Object.prototype);
    } finally {
      repo.close();
    }
  });
});
