import { DatabaseSync } from 'node:sqlite';
import {
  compareAuthoritiesByTopic,
  type TopicComparisonMatrix
} from '../corpus/index.js';
import type {
  Authority,
  CitationType,
  CrossAuthorityCompare,
  Domain,
  FatwaRecord,
  LinkedCitation,
  RulingPosition,
  VerificationStatus
} from '../schema/index.js';
import { normalizeArabicSearchText } from '../text/index.js';

interface SqlFatwaRow {
  canonical_uri: string;
  authority: Authority;
  official_number: string;
  year: number;
  title_id: string;
  title_en: string;
  title_ar: string;
  domain: Domain;
  topic_slug: string;
  ruling_position: RulingPosition;
  ruling_summary: string;
  illat: string;
  official_source_url: string;
  verified_date: string;
  verification_status: VerificationStatus;
  contracts_json: string;
  conditions_json: string;
  prohibitions_json: string;
  citations_json: string;
  comparisons_json: string;
  tags_json: string;
}

export interface SearchFatwasParams {
  query?: string;
  authority?: Authority;
  domain?: Domain;
  contract?: string;
  limit?: number;
}

export interface InboundComparison {
  source_uri: string;
  relation: string;
  note: string;
}

export interface HydratedFatwaDetail {
  record: FatwaRecord;
  inbound_comparisons: InboundComparison[];
}

export interface LinkedDalilQuery {
  canonical_uri?: string;
  citation_type?: CitationType;
  dalil_uri?: string;
  limit?: number;
}

export interface DalilSummaryItem {
  citation_uri: string;
  citation_type: CitationType;
  citation_count: number;
  fatwa_uris: string[];
  sample_note: string;
}

export interface DalilCitationEntry {
  fatwa_uri: string;
  authority: Authority;
  official_number: string;
  title_id: string;
  citation_uri: string;
  citation_type: CitationType;
  note: string;
}

/**
 * Converts arbitrary user query text (including slashes, hyphens, colons, Arabic)
 * into safe quoted prefix tokens for SQLite FTS5 `MATCH`.
 */
export function sanitizeFtsQuery(input: string): string {
  const normalized = normalizeArabicSearchText(input);
  const cleaned = normalized.replace(/["'\/\\:\*\(\)\^\+\-\.,?!;]+/g, ' ').trim();
  if (!cleaned) {
    return '';
  }
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^(AND|OR|NOT|NEAR)$/i.test(t));

  if (tokens.length === 0) {
    return '';
  }
  return tokens.map((tok) => `"${tok}"*`).join(' ');
}

function hydrateRow(row: SqlFatwaRow): FatwaRecord {
  return {
    canonical_uri: row.canonical_uri,
    authority: row.authority,
    official_number: row.official_number,
    year: row.year,
    title_id: row.title_id,
    title_en: row.title_en,
    title_ar: row.title_ar,
    domain: row.domain,
    topic_slug: row.topic_slug,
    contracts: JSON.parse(row.contracts_json) as string[],
    ruling_position: row.ruling_position,
    ruling_summary: row.ruling_summary,
    conditions_and_constraints: JSON.parse(row.conditions_json) as string[],
    prohibitions: JSON.parse(row.prohibitions_json) as string[],
    illat: row.illat,
    linked_citations: JSON.parse(row.citations_json) as LinkedCitation[],
    cross_authority_compare: JSON.parse(
      row.comparisons_json
    ) as CrossAuthorityCompare[],
    official_source_url: row.official_source_url,
    verified_date: row.verified_date,
    verification_status: row.verification_status,
    tags: JSON.parse(row.tags_json) as string[]
  };
}

function clampLimit(limit: number | undefined, fallback = 20): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(100, Math.floor(limit)));
}

/**
 * Read-only query repository backed by the compiled SQLite FTS5 corpus database.
 */
export class FatwaRepository {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath, { readOnly: true });
  }

  /** Full-text and faceted search across fatwas using SQLite FTS5 BM25 ranking. */
  searchFatwas(params: SearchFatwasParams = {}): FatwaRecord[] {
    const limit = clampLimit(params.limit, 20);
    const where: string[] = [];
    const joins: string[] = [];
    const bindings: Record<string, string | number> = { limit };

    const rawQuery = params.query?.trim() ?? '';
    const isWildcard = rawQuery === '' || rawQuery === '*';
    let orderClause = 'ORDER BY f.year DESC, f.canonical_uri ASC';

    if (!isWildcard) {
      const ftsExpr = sanitizeFtsQuery(rawQuery);
      if (!ftsExpr) {
        return [];
      }
      joins.push('JOIN fatwas_fts fts ON fts.canonical_uri = f.canonical_uri');
      where.push('fatwas_fts MATCH @ftsExpr');
      bindings.ftsExpr = ftsExpr;
      orderClause = 'ORDER BY bm25(fatwas_fts), f.canonical_uri ASC';
    }

    if (params.contract) {
      const normalizedContract = params.contract
        .trim()
        .toLowerCase()
        .replace(/[-\s]+/g, '_');
      joins.push('JOIN fatwa_contracts fc ON fc.canonical_uri = f.canonical_uri');
      where.push('fc.contract = @contract');
      bindings.contract = normalizedContract;
    }

    if (params.authority) {
      where.push('f.authority = @authority');
      bindings.authority = params.authority;
    }

    if (params.domain) {
      where.push('f.domain = @domain');
      bindings.domain = params.domain;
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const sql = `
      SELECT f.*
      FROM fatwas f
      ${joins.join('\n')}
      ${whereSql}
      ${orderClause}
      LIMIT @limit
    `;

    const rows = this.db.prepare(sql).all(bindings) as unknown as SqlFatwaRow[];
    return rows.map(hydrateRow);
  }

  /** Fetches a single fatwa by canonical URI along with inbound comparison references. */
  getFatwa(canonicalUri: string): HydratedFatwaDetail | null {
    const row = this.db
      .prepare('SELECT * FROM fatwas WHERE canonical_uri = ?')
      .get(canonicalUri) as unknown as SqlFatwaRow | undefined;

    if (!row) {
      return null;
    }

    const inbound = this.db
      .prepare(
        'SELECT source_uri, relation, note FROM fatwa_comparisons WHERE target_uri = ? ORDER BY source_uri ASC'
      )
      .all(canonicalUri) as unknown as InboundComparison[];

    return {
      record: hydrateRow(row),
      inbound_comparisons: inbound.map((r) => ({ ...r }))
    };
  }

  /** Builds a multi-authority comparison matrix for a topic, contract, or keyword. */
  compareAuthorities(topic: string): TopicComparisonMatrix {
    const allRows = this.db
      .prepare('SELECT * FROM fatwas ORDER BY canonical_uri ASC')
      .all() as unknown as SqlFatwaRow[];
    return compareAuthoritiesByTopic(allRows.map(hydrateRow), topic);
  }

  /** Finds all fatwas governed by a specific contract slug (e.g. `murabahah`, `wakaf_uang`). */
  findByContract(
    contract: string,
    options: { authority?: Authority; limit?: number } = {}
  ): FatwaRecord[] {
    const normalized = contract.trim().toLowerCase().replace(/[-\s]+/g, '_');
    const limit = clampLimit(options.limit, 25);

    if (options.authority) {
      const rows = this.db
        .prepare(
          `SELECT f.*
           FROM fatwas f
           JOIN fatwa_contracts fc ON fc.canonical_uri = f.canonical_uri
           WHERE fc.contract = ? AND f.authority = ?
           ORDER BY f.year DESC, f.canonical_uri ASC
           LIMIT ?`
        )
        .all(normalized, options.authority, limit) as unknown as SqlFatwaRow[];
      return rows.map(hydrateRow);
    }

    const rows = this.db
      .prepare(
        `SELECT f.*
         FROM fatwas f
         JOIN fatwa_contracts fc ON fc.canonical_uri = f.canonical_uri
         WHERE fc.contract = ?
         ORDER BY f.year DESC, f.canonical_uri ASC
         LIMIT ?`
      )
      .all(normalized, limit) as unknown as SqlFatwaRow[];
    return rows.map(hydrateRow);
  }

  /**
   * Lists linked primary dalil citations either for a specific fatwa URI,
   * via reverse-lookup for a dalil URI (`quran:2:275`), or aggregated across the corpus.
   */
  listLinkedDalil(
    query: LinkedDalilQuery = {}
  ): {
    mode: 'by_fatwa' | 'by_dalil' | 'corpus_summary';
    items: DalilCitationEntry[] | DalilSummaryItem[];
  } {
    const limit = clampLimit(query.limit, 30);

    if (query.canonical_uri) {
      const rows = query.citation_type
        ? (this.db
            .prepare(
              `SELECT f.canonical_uri AS fatwa_uri, f.authority, f.official_number, f.title_id,
                      c.citation_uri, c.citation_type, c.note
               FROM fatwa_citations c
               JOIN fatwas f ON f.canonical_uri = c.canonical_uri
               WHERE c.canonical_uri = ? AND c.citation_type = ?
               ORDER BY c.citation_uri ASC
               LIMIT ?`
            )
            .all(query.canonical_uri, query.citation_type, limit) as unknown as DalilCitationEntry[])
        : (this.db
            .prepare(
              `SELECT f.canonical_uri AS fatwa_uri, f.authority, f.official_number, f.title_id,
                      c.citation_uri, c.citation_type, c.note
               FROM fatwa_citations c
               JOIN fatwas f ON f.canonical_uri = c.canonical_uri
               WHERE c.canonical_uri = ?
               ORDER BY c.citation_uri ASC
               LIMIT ?`
            )
            .all(query.canonical_uri, limit) as unknown as DalilCitationEntry[]);

      return { mode: 'by_fatwa', items: rows.map((r) => ({ ...r })) };
    }

    if (query.dalil_uri) {
      const rows = this.db
        .prepare(
          `SELECT f.canonical_uri AS fatwa_uri, f.authority, f.official_number, f.title_id,
                  c.citation_uri, c.citation_type, c.note
           FROM fatwa_citations c
           JOIN fatwas f ON f.canonical_uri = c.canonical_uri
           WHERE c.citation_uri = ?
           ORDER BY f.year ASC, f.canonical_uri ASC
           LIMIT ?`
        )
        .all(query.dalil_uri, limit) as unknown as DalilCitationEntry[];
      return { mode: 'by_dalil', items: rows.map((r) => ({ ...r })) };
    }

    const rawAgg = (
      query.citation_type
        ? this.db
            .prepare(
              `SELECT citation_uri, citation_type, COUNT(*) AS citation_count,
                      GROUP_CONCAT(canonical_uri, ',') AS fatwa_uris_csv,
                      MIN(note) AS sample_note
               FROM fatwa_citations
               WHERE citation_type = ?
               GROUP BY citation_uri, citation_type
               ORDER BY citation_count DESC, citation_uri ASC
               LIMIT ?`
            )
            .all(query.citation_type, limit)
        : this.db
            .prepare(
              `SELECT citation_uri, citation_type, COUNT(*) AS citation_count,
                      GROUP_CONCAT(canonical_uri, ',') AS fatwa_uris_csv,
                      MIN(note) AS sample_note
               FROM fatwa_citations
               GROUP BY citation_uri, citation_type
               ORDER BY citation_count DESC, citation_uri ASC
               LIMIT ?`
            )
            .all(limit)
    ) as unknown as Array<{
      citation_uri: string;
      citation_type: CitationType;
      citation_count: number;
      fatwa_uris_csv: string;
      sample_note: string;
    }>;

    return {
      mode: 'corpus_summary',
      items: rawAgg.map((row) => ({
        citation_uri: row.citation_uri,
        citation_type: row.citation_type,
        citation_count: row.citation_count,
        fatwa_uris: row.fatwa_uris_csv.split(',').sort((a, b) => a.localeCompare(b)),
        sample_note: row.sample_note
      }))
    };
  }

  /** Closes the underlying read-only SQLite connection. */
  close(): void {
    this.db.close();
  }
}
