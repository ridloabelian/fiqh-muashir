import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  auditCorpusGraph,
  formatAuditMarkdown,
  isGenericSourceUrl,
  validateCorpus
} from '../src/corpus/index.js';
import type { FatwaRecord } from '../src/schema/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function makeRecord(overrides: Partial<FatwaRecord> = {}): FatwaRecord {
  return {
    canonical_uri: 'fatwa:dsn-mui:001-2020',
    authority: 'dsn-mui',
    official_number: '01/DSN-MUI/I/2020',
    year: 2020,
    title_id: 'Contoh Fatwa',
    title_en: 'Sample Fatwa',
    title_ar: 'فتوى نموذجية',
    domain: 'perbankan_syariah',
    topic_slug: 'topik-contoh',
    contracts: ['murabahah'],
    ruling_position: 'permitted_with_conditions',
    ruling_summary: 'Ringkasan norma hukum syariah yang cukup panjang untuk validasi skema.',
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
    tags: ['contoh'],
    ...overrides
  };
}

describe('corpus graph audit & URL classification', () => {
  it('detects one-way edges, singleton topics, isolated records, and URL specificity', () => {
    const records: FatwaRecord[] = [
      makeRecord({
        canonical_uri: 'fatwa:dsn-mui:001-2020',
        authority: 'dsn-mui',
        topic_slug: 'shared-topic',
        official_source_url: 'https://dsnmui.or.id/kategori/fatwa/',
        cross_authority_compare: [
          {
            target_uri: 'fatwa:aaoifi:ss-1',
            relation: 'aligned',
            note: 'Edge balasan ada sehingga simetris.'
          },
          {
            target_uri: 'fatwa:iifa:res-1',
            relation: 'stricter',
            note: 'Edge satu arah tanpa balasan dari IIFA.'
          }
        ]
      }),
      makeRecord({
        canonical_uri: 'fatwa:aaoifi:ss-1',
        authority: 'aaoifi',
        topic_slug: 'shared-topic',
        official_source_url: 'https://aaoifi.com/shariaa-standards/?lang=en',
        linked_citations: [
          { uri: 'quran:2:275', citation_type: 'quran', note: 'Dalil Al-Quran' },
          { uri: 'turath:masalah:akad-istishna', citation_type: 'turath', note: 'Rujukan turath' }
        ],
        cross_authority_compare: [
          {
            target_uri: 'fatwa:dsn-mui:001-2020',
            relation: 'aligned',
            note: 'Reciprocal edge to DSN-MUI.'
          }
        ]
      }),
      makeRecord({
        canonical_uri: 'fatwa:iifa:res-1',
        authority: 'iifa',
        topic_slug: 'singleton-only',
        official_source_url: 'https://iifa-aifi.org/en/32234.html',
        linked_citations: [
          { uri: 'hadith:bukhari:2737', citation_type: 'hadith', note: 'Dalil hadis sahih' }
        ],
        cross_authority_compare: []
      })
    ];

    const report = auditCorpusGraph(records);

    expect(report.totalRecords).toBe(3);
    expect(report.totalOutboundEdges).toBe(3);
    expect(report.oneWayEdges).toEqual([
      {
        source_uri: 'fatwa:dsn-mui:001-2020',
        target_uri: 'fatwa:iifa:res-1',
        relation: 'stricter'
      }
    ]);
    expect(report.singletonTopics).toEqual([
      {
        topic_slug: 'singleton-only',
        authority: 'iifa',
        count: 1
      }
    ]);
    expect(report.isolatedRecords).toEqual(['fatwa:iifa:res-1']);
    expect(report.genericSourceUrlsCount).toBe(2);
    expect(report.specificSourceUrlsCount).toBe(1);
    expect(report.citationsByType).toEqual({
      quran: 2,
      hadith: 1,
      shamela: 0,
      turath: 1
    });

    const md = formatAuditMarkdown(report);
    expect(md).toContain('Audit Graf & Kualitas Korpus fiqh-muashir');
    expect(md).toContain('`fatwa:dsn-mui:001-2020` -> `fatwa:iifa:res-1`');
    expect(md).toContain('`singleton-only` (`iifa`, 1 entri)');
  });

  it('classifies portal/category URLs vs specific document URLs cleanly', () => {
    expect(isGenericSourceUrl('https://mui.or.id/')).toBe(true);
    expect(isGenericSourceUrl('https://dsnmui.or.id/kategori/fatwa/')).toBe(true);
    expect(isGenericSourceUrl('https://aaoifi.com/shariaa-standards/?lang=en')).toBe(true);
    expect(isGenericSourceUrl('https://iifa-aifi.org/en/32234.html')).toBe(false);
    expect(
      isGenericSourceUrl(
        'https://muhammadiyah.or.id/2026/07/muhammadiyah-tegaskan-kripto-tidak-sah/'
      )
    ).toBe(false);
  });

  it('audits the seed corpus consistently', () => {
    const val = validateCorpus(join(ROOT, 'data', 'fatwas'));
    expect(val.ok).toBe(true);
    const report = auditCorpusGraph(val.records);
    expect(report.totalRecords).toBe(val.records.length);
    expect(report.genericSourceUrlsCount + report.specificSourceUrlsCount).toBe(
      val.records.length
    );
    expect(report.citationsByType).toEqual(val.stats.citationsByType);
  });
});
