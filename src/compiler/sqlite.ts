import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION, type FatwaRecord } from '../schema/index.js';
import { normalizeArabicFtsIndexText } from '../text/index.js';

export interface CompileSqliteOptions {
  corpusSha256?: string;
}

/**
 * Compiles validated fatwa records into a deterministic SQLite database
 * with normalized relational tables and an FTS5 unicode61 search index.
 */
export function compileSqlite(
  records: readonly FatwaRecord[],
  outPath: string,
  options: CompileSqliteOptions = {}
): void {
  mkdirSync(dirname(outPath), { recursive: true });
  rmSync(outPath, { force: true });
  rmSync(`${outPath}-wal`, { force: true });
  rmSync(`${outPath}-shm`, { force: true });

  const db = new DatabaseSync(outPath);

  try {
    db.exec(
      'PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA page_size = 4096; PRAGMA foreign_keys = ON;'
    );

    db.exec(`
      CREATE TABLE corpus_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE fatwas (
        canonical_uri TEXT PRIMARY KEY,
        authority TEXT NOT NULL,
        official_number TEXT NOT NULL,
        year INTEGER NOT NULL,
        title_id TEXT NOT NULL,
        title_en TEXT NOT NULL,
        title_ar TEXT NOT NULL,
        domain TEXT NOT NULL,
        topic_slug TEXT NOT NULL,
        ruling_position TEXT NOT NULL,
        ruling_summary TEXT NOT NULL,
        illat TEXT NOT NULL,
        official_source_url TEXT NOT NULL,
        verified_date TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        contracts_json TEXT NOT NULL,
        conditions_json TEXT NOT NULL,
        prohibitions_json TEXT NOT NULL,
        citations_json TEXT NOT NULL,
        comparisons_json TEXT NOT NULL,
        tags_json TEXT NOT NULL
      );

      CREATE INDEX idx_fatwas_authority ON fatwas(authority);
      CREATE INDEX idx_fatwas_domain ON fatwas(domain);
      CREATE INDEX idx_fatwas_topic_slug ON fatwas(topic_slug);
      CREATE INDEX idx_fatwas_year ON fatwas(year);
      CREATE INDEX idx_fatwas_ruling_position ON fatwas(ruling_position);

      CREATE TABLE fatwa_contracts (
        canonical_uri TEXT NOT NULL REFERENCES fatwas(canonical_uri) ON DELETE CASCADE,
        contract TEXT NOT NULL,
        PRIMARY KEY (canonical_uri, contract)
      );
      CREATE INDEX idx_fatwa_contracts_contract ON fatwa_contracts(contract);

      CREATE TABLE fatwa_citations (
        canonical_uri TEXT NOT NULL REFERENCES fatwas(canonical_uri) ON DELETE CASCADE,
        citation_uri TEXT NOT NULL,
        citation_type TEXT NOT NULL,
        note TEXT NOT NULL,
        PRIMARY KEY (canonical_uri, citation_uri)
      );
      CREATE INDEX idx_fatwa_citations_uri ON fatwa_citations(citation_uri);
      CREATE INDEX idx_fatwa_citations_type ON fatwa_citations(citation_type);

      CREATE TABLE fatwa_comparisons (
        source_uri TEXT NOT NULL REFERENCES fatwas(canonical_uri) ON DELETE CASCADE,
        target_uri TEXT NOT NULL,
        relation TEXT NOT NULL,
        note TEXT NOT NULL,
        PRIMARY KEY (source_uri, target_uri)
      );
      CREATE INDEX idx_fatwa_comparisons_target ON fatwa_comparisons(target_uri);

      CREATE VIRTUAL TABLE fatwas_fts USING fts5(
        canonical_uri UNINDEXED,
        authority,
        official_number,
        title_id,
        title_en,
        title_ar,
        domain,
        topic_slug,
        contracts_text,
        ruling_summary,
        illat,
        conditions_text,
        tags_text,
        tokenize='unicode61 remove_diacritics 2'
      );
    `);

    const insertMeta = db.prepare(
      'INSERT INTO corpus_meta (key, value) VALUES (?, ?)'
    );
    const insertFatwa = db.prepare(`
      INSERT INTO fatwas (
        canonical_uri, authority, official_number, year,
        title_id, title_en, title_ar, domain, topic_slug,
        ruling_position, ruling_summary, illat,
        official_source_url, verified_date, verification_status,
        contracts_json, conditions_json, prohibitions_json,
        citations_json, comparisons_json, tags_json
      ) VALUES (
        @canonical_uri, @authority, @official_number, @year,
        @title_id, @title_en, @title_ar, @domain, @topic_slug,
        @ruling_position, @ruling_summary, @illat,
        @official_source_url, @verified_date, @verification_status,
        @contracts_json, @conditions_json, @prohibitions_json,
        @citations_json, @comparisons_json, @tags_json
      )
    `);
    const insertContract = db.prepare(
      'INSERT INTO fatwa_contracts (canonical_uri, contract) VALUES (?, ?)'
    );
    const insertCitation = db.prepare(
      'INSERT INTO fatwa_citations (canonical_uri, citation_uri, citation_type, note) VALUES (?, ?, ?, ?)'
    );
    const insertComparison = db.prepare(
      'INSERT INTO fatwa_comparisons (source_uri, target_uri, relation, note) VALUES (?, ?, ?, ?)'
    );
    const insertFts = db.prepare(`
      INSERT INTO fatwas_fts (
        canonical_uri, authority, official_number, title_id, title_en, title_ar,
        domain, topic_slug, contracts_text, ruling_summary, illat, conditions_text, tags_text
      ) VALUES (
        @canonical_uri, @authority, @official_number, @title_id, @title_en, @title_ar,
        @domain, @topic_slug, @contracts_text, @ruling_summary, @illat, @conditions_text, @tags_text
      )
    `);

    const sorted = [...records].sort((a, b) => a.canonical_uri.localeCompare(b.canonical_uri));

    db.exec('BEGIN');
    try {
      insertMeta.run('schema_version', SCHEMA_VERSION);
      insertMeta.run('total_fatwas', String(sorted.length));
      if (options.corpusSha256) {
        insertMeta.run('corpus_sha256', options.corpusSha256);
      }

      for (const rec of sorted) {
        insertFatwa.run({
          canonical_uri: rec.canonical_uri,
          authority: rec.authority,
          official_number: rec.official_number,
          year: rec.year,
          title_id: rec.title_id,
          title_en: rec.title_en,
          title_ar: rec.title_ar,
          domain: rec.domain,
          topic_slug: rec.topic_slug,
          ruling_position: rec.ruling_position,
          ruling_summary: rec.ruling_summary,
          illat: rec.illat,
          official_source_url: rec.official_source_url,
          verified_date: rec.verified_date,
          verification_status: rec.verification_status,
          contracts_json: JSON.stringify(rec.contracts),
          conditions_json: JSON.stringify(rec.conditions_and_constraints),
          prohibitions_json: JSON.stringify(rec.prohibitions),
          citations_json: JSON.stringify(rec.linked_citations),
          comparisons_json: JSON.stringify(rec.cross_authority_compare),
          tags_json: JSON.stringify(rec.tags)
        });

        for (const contract of new Set(rec.contracts)) {
          insertContract.run(rec.canonical_uri, contract);
        }

        for (const cit of rec.linked_citations) {
          insertCitation.run(rec.canonical_uri, cit.uri, cit.citation_type, cit.note);
        }

        for (const cmp of rec.cross_authority_compare) {
          insertComparison.run(rec.canonical_uri, cmp.target_uri, cmp.relation, cmp.note);
        }

        insertFts.run({
          canonical_uri: rec.canonical_uri,
          authority: rec.authority,
          official_number: rec.official_number,
          title_id: normalizeArabicFtsIndexText(rec.title_id),
          title_en: normalizeArabicFtsIndexText(rec.title_en),
          title_ar: normalizeArabicFtsIndexText(rec.title_ar),
          domain: rec.domain,
          topic_slug: rec.topic_slug,
          contracts_text: rec.contracts.join(' '),
          ruling_summary: normalizeArabicFtsIndexText(rec.ruling_summary),
          illat: normalizeArabicFtsIndexText(rec.illat),
          conditions_text: normalizeArabicFtsIndexText(rec.conditions_and_constraints.join(' ')),
          tags_text: normalizeArabicFtsIndexText(rec.tags.join(' '))
        });
      }

      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    db.exec("INSERT INTO fatwas_fts(fatwas_fts) VALUES('optimize');");
    db.exec('VACUUM;');
  } finally {
    db.close();
  }
}
