import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compileSqlite } from '../src/compiler/index.js';
import { validateCorpus } from '../src/corpus/index.js';
import type { FatwaRecord } from '../src/schema/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI_ENTRY = join(ROOT, 'src', 'cli.ts');
const tempRoot = mkdtempSync(join(tmpdir(), 'fiqh-muashir-cli-'));
const dbPath = join(tempRoot, 'test.sqlite');

function runCli(args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', CLI_ENTRY, ...args], {
    cwd: ROOT,
    encoding: 'utf8'
  });
}

function makeFixtureRecord(overrides: Partial<FatwaRecord>): FatwaRecord {
  return {
    canonical_uri: 'fatwa:dsn-mui:001-2020',
    authority: 'dsn-mui',
    official_number: '01/DSN-MUI/I/2020',
    year: 2020,
    title_id: 'Contoh Fatwa CLI',
    title_en: 'CLI Sample Fatwa',
    title_ar: 'فتوى تجريبية',
    domain: 'perbankan_syariah',
    topic_slug: 'topik-uji',
    contracts: ['murabahah'],
    ruling_position: 'permitted_with_conditions',
    ruling_summary: 'Ringkasan hukum syariah contoh untuk pengujian subperintah CLI.',
    conditions_and_constraints: ['Syarat pemenuhan akad harus jelas dan transparan.'],
    prohibitions: ['riba'],
    illat: 'Menjaga keadilan transaksi dan menghindari ketidakjelasan serta riba.',
    linked_citations: [
      {
        uri: 'quran:2:275',
        citation_type: 'quran',
        note: 'Dalil penghalalan jual beli'
      }
    ],
    cross_authority_compare: [],
    official_source_url: 'https://dsnmui.or.id/kategori/fatwa/',
    verified_date: '2026-12-06',
    verification_status: 'verified_official',
    tags: ['uji'],
    ...overrides
  };
}

beforeAll(() => {
  const val = validateCorpus(join(ROOT, 'data', 'fatwas'));
  compileSqlite(val.records, dbPath, { corpusSha256: val.corpusSha256 });
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('CLI parity commands (get, dalil, audit)', () => {
  it('supports `get` via compiled SQLite DB and via --data-dir fallback', () => {
    const dbRes = execFileSync(
      process.execPath,
      ['--import', 'tsx', CLI_ENTRY, 'get', 'fatwa:dsn-mui:004-2000', '--json', '--db', dbPath],
      { cwd: ROOT, encoding: 'utf8' }
    );
    const dbParsed = JSON.parse(dbRes) as {
      record: { canonical_uri: string; title_ar: string };
      inbound_comparisons: Array<{ source_uri: string }>;
    };
    expect(dbParsed.record.canonical_uri).toBe('fatwa:dsn-mui:004-2000');
    expect(dbParsed.record.title_ar).toBe('المرابحة');
    expect(dbParsed.inbound_comparisons.length).toBeGreaterThan(0);

    const dirRes = runCli([
      'get',
      'fatwa:dsn-mui:004-2000',
      '--json',
      '--data-dir',
      join(ROOT, 'data', 'fatwas')
    ]);
    expect(dirRes.status).toBe(0);
    const dirParsed = JSON.parse(dirRes.stdout) as typeof dbParsed;
    expect(dirParsed.record.canonical_uri).toBe('fatwa:dsn-mui:004-2000');
    expect(dirParsed.inbound_comparisons).toEqual(dbParsed.inbound_comparisons);

    const missingRes = runCli(['get', 'fatwa:dsn-mui:999-2099', '--db', dbPath]);
    expect(missingRes.status).toBe(1);
    expect(missingRes.stderr).toContain('Fatwa not found');
  });

  it('supports `dalil` across by_dalil, by_fatwa, and corpus_summary modes', () => {
    const byDalil = runCli(['dalil', '--dalil', 'quran:2:275', '--json', '--db', dbPath]);
    expect(byDalil.status).toBe(0);
    const byDalilParsed = JSON.parse(byDalil.stdout) as {
      mode: string;
      count: number;
      items: Array<{ fatwa_uri: string; citation_uri: string }>;
    };
    expect(byDalilParsed.mode).toBe('by_dalil');
    expect(byDalilParsed.count).toBeGreaterThanOrEqual(5);
    expect(byDalilParsed.items.every((item) => item.citation_uri === 'quran:2:275')).toBe(true);

    const byFatwa = runCli([
      'dalil',
      '--uri',
      'fatwa:mui:002-2002',
      '--type',
      'quran',
      '--json',
      '--db',
      dbPath
    ]);
    expect(byFatwa.status).toBe(0);
    const byFatwaParsed = JSON.parse(byFatwa.stdout) as {
      mode: string;
      items: Array<{ citation_type: string }>;
    };
    expect(byFatwaParsed.mode).toBe('by_fatwa');
    expect(byFatwaParsed.items.every((item) => item.citation_type === 'quran')).toBe(true);

    const summary = runCli(['dalil', '--type', 'hadith', '--limit', '5', '--json', '--db', dbPath]);
    expect(summary.status).toBe(0);
    const summaryParsed = JSON.parse(summary.stdout) as { mode: string; count: number };
    expect(summaryParsed.mode).toBe('corpus_summary');
    expect(summaryParsed.count).toBe(5);
  });

  it('supports `audit` and exits 1 with --strict-symmetry when one-way edges exist', () => {
    const asymDir = join(tempRoot, 'asym-data');
    mkdirSync(asymDir, { recursive: true });
    const recA = makeFixtureRecord({
      canonical_uri: 'fatwa:dsn-mui:001-2020',
      authority: 'dsn-mui',
      cross_authority_compare: [
        {
          target_uri: 'fatwa:aaoifi:ss-1',
          relation: 'aligned',
          note: 'Edge satu arah untuk pengujian strict symmetry.'
        }
      ]
    });
    const recB = makeFixtureRecord({
      canonical_uri: 'fatwa:aaoifi:ss-1',
      authority: 'aaoifi',
      cross_authority_compare: []
    });
    writeFileSync(
      join(asymDir, 'test.jsonl'),
      `${JSON.stringify(recA)}\n${JSON.stringify(recB)}\n`,
      'utf8'
    );

    const defaultAudit = runCli(['audit', '--json', '--data-dir', asymDir]);
    expect(defaultAudit.status).toBe(0);
    const auditReport = JSON.parse(defaultAudit.stdout) as {
      oneWayEdges: Array<{ source_uri: string; target_uri: string }>;
    };
    expect(auditReport.oneWayEdges).toHaveLength(1);

    const strictFail = runCli(['audit', '--strict-symmetry', '--data-dir', asymDir]);
    expect(strictFail.status).toBe(1);

    const symDir = join(tempRoot, 'sym-data');
    mkdirSync(symDir, { recursive: true });
    const recBSym = makeFixtureRecord({
      canonical_uri: 'fatwa:aaoifi:ss-1',
      authority: 'aaoifi',
      cross_authority_compare: [
        {
          target_uri: 'fatwa:dsn-mui:001-2020',
          relation: 'aligned',
          note: 'Edge balasan untuk memastikan graf simetris.'
        }
      ]
    });
    writeFileSync(
      join(symDir, 'test.jsonl'),
      `${JSON.stringify(recA)}\n${JSON.stringify(recBSym)}\n`,
      'utf8'
    );

    const strictPass = runCli(['audit', '--strict-symmetry', '--data-dir', symDir]);
    expect(strictPass.status).toBe(0);
  });
});
