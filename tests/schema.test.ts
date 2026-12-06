import { describe, expect, it } from 'vitest';
import {
  FatwaRecordSchema,
  generateFatwaJsonSchema,
  isValidQuranCitation,
  SURAH_VERSE_COUNTS
} from '../src/schema/index.js';

function makeValidRecord(overrides: Record<string, unknown> = {}) {
  return {
    canonical_uri: 'fatwa:dsn-mui:004-2000',
    authority: 'dsn-mui',
    official_number: '04/DSN-MUI/IV/2000',
    year: 2000,
    title_id: 'Murabahah',
    title_en: 'Murabahah Financing',
    title_ar: 'المرابحة',
    domain: 'perbankan_syariah',
    topic_slug: 'murabahah',
    contracts: ['murabahah', 'wakalah'],
    ruling_position: 'permitted_with_conditions',
    ruling_summary:
      'Pembiayaan jual beli murabahah sah dilakukan apabila harga pokok dan margin disepakati di muka.',
    conditions_and_constraints: [
      'Penjual memiliki barang secara sah sebelum akad jual beli murabahah.'
    ],
    prohibitions: ['riba', 'gharar'],
    illat:
      'Kepemilikan penjual atas objek dan kepastian harga jual menghilangkan riba serta gharar.',
    linked_citations: [
      {
        uri: 'quran:2:275',
        citation_type: 'quran',
        note: 'Penghalalan jual beli dan pengharaman riba'
      },
      {
        uri: 'hadith:ibnmajah:2289',
        citation_type: 'hadith',
        note: 'Keberkahan transaksi jual beli secara tangguh'
      }
    ],
    cross_authority_compare: [],
    official_source_url: 'https://dsnmui.or.id/kategori/fatwa/',
    verified_date: '2026-12-03',
    verification_status: 'verified_official',
    tags: ['murabahah'],
    ...overrides
  };
}

describe('schema & citation validation', () => {
  it('verifies all 114 surahs summing to 6,236 verses', () => {
    expect(Object.keys(SURAH_VERSE_COUNTS)).toHaveLength(114);
    const total = Object.values(SURAH_VERSE_COUNTS).reduce((acc, n) => acc + n, 0);
    expect(total).toBe(6236);

    expect(isValidQuranCitation('quran:2:286')).toBe(true);
    expect(isValidQuranCitation('quran:114:6')).toBe(true);
    expect(isValidQuranCitation('quran:2:287')).toBe(false);
    expect(isValidQuranCitation('quran:115:1')).toBe(false);
    expect(isValidQuranCitation('quran:0:1')).toBe(false);
  });

  it('accepts valid record including shamela and turath optional citations', () => {
    const rec = makeValidRecord({
      linked_citations: [
        {
          uri: 'quran:4:29',
          citation_type: 'quran',
          note: 'Perniagaan atas dasar kerelaan bersama'
        },
        {
          uri: 'shamela:123:2:45',
          citation_type: 'shamela',
          note: 'Rujukan kitab klasik terverifikasi'
        },
        {
          uri: 'turath:al-mughni:kitab_buyu_12',
          citation_type: 'turath',
          note: 'Simpul pustaka turath klasik'
        }
      ]
    });
    expect(FatwaRecordSchema.safeParse(rec).success).toBe(true);
  });

  it('accepts 2-segment and 3-segment turath URIs matching turath-graph and rejects malformed ones', () => {
    const twoSegment = makeValidRecord({
      linked_citations: [
        {
          uri: 'turath:minhaj-al-talibin',
          citation_type: 'turath',
          note: 'Rujukan kitab klasik dua segmen'
        }
      ]
    });
    expect(FatwaRecordSchema.safeParse(twoSegment).success).toBe(true);

    const threeSegment = makeValidRecord({
      linked_citations: [
        {
          uri: 'turath:masalah:akad-istishna',
          citation_type: 'turath',
          note: 'Rujukan simpul masalah turath-graph'
        }
      ]
    });
    expect(FatwaRecordSchema.safeParse(threeSegment).success).toBe(true);

    for (const invalidUri of ['turath:', 'turath:a:b:c', 'turath:InvalidBook']) {
      const invalid = makeValidRecord({
        linked_citations: [
          {
            uri: invalidUri,
            citation_type: 'turath',
            note: 'Format turath tidak valid'
          }
        ]
      });
      expect(FatwaRecordSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('rejects empty or invalid Gregorian verified_date', () => {
    expect(FatwaRecordSchema.safeParse(makeValidRecord({ verified_date: '' })).success).toBe(false);
    expect(
      FatwaRecordSchema.safeParse(makeValidRecord({ verified_date: '2026-02-30' })).success
    ).toBe(false);
  });

  it('rejects authority / canonical_uri mismatch and self-comparisons', () => {
    expect(
      FatwaRecordSchema.safeParse(
        makeValidRecord({ canonical_uri: 'fatwa:aaoifi:ss-8', authority: 'dsn-mui' })
      ).success
    ).toBe(false);

    expect(
      FatwaRecordSchema.safeParse(
        makeValidRecord({
          cross_authority_compare: [
            {
              target_uri: 'fatwa:dsn-mui:004-2000',
              relation: 'aligned',
              note: 'Self reference must be rejected by validator.'
            }
          ]
        })
      ).success
    ).toBe(false);
  });

  it('rejects impossible Quran verses, mismatched citation_type, and non-https URLs', () => {
    expect(
      FatwaRecordSchema.safeParse(
        makeValidRecord({
          linked_citations: [
            { uri: 'quran:2:287', citation_type: 'quran', note: 'Ayat tidak valid' }
          ]
        })
      ).success
    ).toBe(false);

    expect(
      FatwaRecordSchema.safeParse(
        makeValidRecord({
          linked_citations: [
            { uri: 'quran:2:275', citation_type: 'hadith', note: 'Prefix tidak cocok' }
          ]
        })
      ).success
    ).toBe(false);

    expect(
      FatwaRecordSchema.safeParse(
        makeValidRecord({ official_source_url: 'http://dsnmui.or.id/fatwa' })
      ).success
    ).toBe(false);
  });

  it('generates valid Draft 2020-12 JSON Schema from Zod v4', () => {
    const schema = generateFatwaJsonSchema();
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.additionalProperties).toBe(false);
    expect(Array.isArray(schema.required)).toBe(true);
  });
});
