import * as z from 'zod';
import { isValidQuranCitation } from './quran-bounds.js';

export const AUTHORITIES = [
  'dsn-mui',
  'mui',
  'iifa',
  'aaoifi',
  'dsas-iai',
  'nu-bm',
  'muhammadiyah-tarjih'
] as const;

export const DOMAINS = [
  'muamalah_fintech',
  'ziswaf',
  'pasar_modal_syariah',
  'perbankan_syariah',
  'ibadah_kontemporer',
  'waris_keluarga',
  'ai_digital'
] as const;

export const RULING_POSITIONS = [
  'permitted',
  'permitted_with_conditions',
  'prohibited',
  'distinguished',
  'obligatory',
  'deferred_study'
] as const;

export const VERIFICATION_STATUSES = [
  'verified_official',
  'draft_needs_review'
] as const;

export const CITATION_TYPES = ['quran', 'hadith', 'shamela', 'turath'] as const;

export const COMPARE_RELATIONS = [
  'aligned',
  'stricter',
  'more_permissive',
  'nuanced_difference',
  'complementary_accounting'
] as const;

export const AuthoritySchema = z.enum(AUTHORITIES);
export const DomainSchema = z.enum(DOMAINS);
export const RulingPositionSchema = z.enum(RULING_POSITIONS);
export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const CitationTypeSchema = z.enum(CITATION_TYPES);
export const CompareRelationSchema = z.enum(COMPARE_RELATIONS);

export type Authority = z.infer<typeof AuthoritySchema>;
export type Domain = z.infer<typeof DomainSchema>;
export type RulingPosition = z.infer<typeof RulingPositionSchema>;
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;
export type CitationType = z.infer<typeof CitationTypeSchema>;
export type CompareRelation = z.infer<typeof CompareRelationSchema>;

const CANONICAL_URI_RE =
  /^fatwa:(dsn-mui|mui|iifa|aaoifi|dsas-iai|nu-bm|muhammadiyah-tarjih):[a-z0-9][a-z0-9-]*$/;

export const CanonicalUriSchema = z
  .string()
  .regex(
    CANONICAL_URI_RE,
    'canonical_uri must match fatwa:<authority>:<slug> using lowercase alphanumeric and hyphens'
  );

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates a non-empty strict YYYY-MM-DD calendar date (PyArrow / HF Viewer safe). */
export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) {
    return false;
  }
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

export const IsoDateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'verified_date must be YYYY-MM-DD and never empty')
  .refine(isValidIsoCalendarDate, 'verified_date must be a valid Gregorian calendar date');

const HADITH_URI_RE =
  /^hadith:(bukhari|muslim|abudawud|tirmidhi|nasai|ibnmajah|malik|ahmad):[1-9]\d*[a-z]?$/;
const SHAMELA_URI_RE = /^shamela:[1-9]\d*:[1-9]\d*:[1-9]\d*$/;
const TURATH_URI_RE = /^turath:[a-z0-9-]+(?::[a-z0-9_-]+)?$/;
const QURAN_URI_RE = /^quran:([1-9]|[1-9]\d|10\d|11[0-4]):[1-9]\d*$/;

/** Validates any supported primary-source citation URI format. */
export function isValidCitationUri(uri: string): boolean {
  if (uri.startsWith('quran:')) {
    return QURAN_URI_RE.test(uri) && isValidQuranCitation(uri);
  }
  if (uri.startsWith('hadith:')) {
    return HADITH_URI_RE.test(uri);
  }
  if (uri.startsWith('shamela:')) {
    return SHAMELA_URI_RE.test(uri);
  }
  if (uri.startsWith('turath:')) {
    return TURATH_URI_RE.test(uri);
  }
  return false;
}

export const LinkedCitationSchema = z
  .object({
    uri: z.string().refine(isValidCitationUri, {
      message:
        'Citation URI must be valid quran:<surah>:<ayah>, hadith:<collection>:<number>, shamela:<book_id>:<vol>:<page>, turath:<book_slug>, or turath:<kind>:<slug>'
    }),
    citation_type: CitationTypeSchema,
    note: z.string().min(5).max(300)
  })
  .refine((val) => val.uri.startsWith(`${val.citation_type}:`), {
    message: 'citation_type must match the prefix of linked_citations[].uri',
    path: ['citation_type']
  });

export type LinkedCitation = z.infer<typeof LinkedCitationSchema>;

export const CrossAuthorityCompareSchema = z.object({
  target_uri: CanonicalUriSchema,
  relation: CompareRelationSchema,
  note: z.string().min(10).max(400)
});

export type CrossAuthorityCompare = z.infer<typeof CrossAuthorityCompareSchema>;

const SNAKE_TOKEN_RE = /^[a-z0-9_]+$/;
const TOPIC_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAG_RE = /^[a-z0-9_-]+$/;

export const FatwaRecordSchema = z
  .object({
    canonical_uri: CanonicalUriSchema,
    authority: AuthoritySchema,
    official_number: z.string().min(2).max(120),
    year: z.number().int().min(1950).max(2030),
    title_id: z.string().min(3).max(260),
    title_en: z.string().min(3).max(260),
    title_ar: z.string().min(2).max(260),
    domain: DomainSchema,
    topic_slug: z.string().regex(TOPIC_SLUG_RE, 'topic_slug must be kebab-case'),
    contracts: z.array(z.string().regex(SNAKE_TOKEN_RE)).min(1),
    ruling_position: RulingPositionSchema,
    ruling_summary: z.string().min(40).max(900),
    conditions_and_constraints: z.array(z.string().min(8).max(350)).min(1),
    prohibitions: z.array(z.string().regex(SNAKE_TOKEN_RE)),
    illat: z.string().min(20).max(600),
    linked_citations: z.array(LinkedCitationSchema).min(1),
    cross_authority_compare: z.array(CrossAuthorityCompareSchema),
    official_source_url: z
      .string()
      .url()
      .refine((url) => url.startsWith('https://'), 'official_source_url must use https://'),
    verified_date: IsoDateSchema,
    verification_status: VerificationStatusSchema,
    tags: z.array(z.string().regex(TAG_RE)).default([])
  })
  .superRefine((record, ctx) => {
    const uriAuthority = record.canonical_uri.split(':')[1];
    if (uriAuthority !== record.authority) {
      ctx.addIssue({
        code: 'custom',
        path: ['canonical_uri'],
        message: `canonical_uri authority "${uriAuthority}" does not match authority "${record.authority}"`
      });
    }

    const seenCitations = new Set<string>();
    for (const [idx, cit] of record.linked_citations.entries()) {
      if (seenCitations.has(cit.uri)) {
        ctx.addIssue({
          code: 'custom',
          path: ['linked_citations', idx, 'uri'],
          message: `Duplicate citation URI "${cit.uri}" within record`
        });
      }
      seenCitations.add(cit.uri);
    }

    const seenTargets = new Set<string>();
    for (const [idx, cmp] of record.cross_authority_compare.entries()) {
      if (cmp.target_uri === record.canonical_uri) {
        ctx.addIssue({
          code: 'custom',
          path: ['cross_authority_compare', idx, 'target_uri'],
          message: 'cross_authority_compare cannot reference the record itself'
        });
      }
      if (seenTargets.has(cmp.target_uri)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cross_authority_compare', idx, 'target_uri'],
          message: `Duplicate comparison target_uri "${cmp.target_uri}" within record`
        });
      }
      seenTargets.add(cmp.target_uri);
    }
  });

export type FatwaRecord = z.infer<typeof FatwaRecordSchema>;

export const SCHEMA_VERSION = '0.2.0';
export const SCHEMA_ID = 'https://github.com/ridloabelian/fiqh-muashir/schema/fatwa.schema.json';

/**
 * Generates deterministic JSON Schema (Draft 2020-12) directly from the Zod v4 FatwaRecordSchema.
 */
export function generateFatwaJsonSchema(): Record<string, unknown> {
  const generated = z.toJSONSchema(FatwaRecordSchema, {
    target: 'draft-2020-12',
    unrepresentable: 'any'
  }) as Record<string, unknown>;

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: SCHEMA_ID,
    title: 'Fiqh Muashir Contemporary Fatwa & Standard Record',
    description:
      'Copyright-safe, ground-truth structured schema for contemporary Islamic jurisprudence (1950-2026+) linking rulings to primary scriptural and classical turath citations.',
    ...generated
  };
}
