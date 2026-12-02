import { FatwaRecordSchema, type FatwaRecord } from '../schema/index.js';
import { loadCorpusRaw, type FileChecksum } from './loader.js';
import { assertStatsConsistency, computeCorpusStats, type CorpusStats } from './stats.js';

export interface ValidationIssue {
  file: string;
  lineNumber: number;
  canonicalUri?: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  records: FatwaRecord[];
  files: FileChecksum[];
  corpusSha256: string;
  errors: ValidationIssue[];
  stats: CorpusStats;
}

/**
 * Validates every JSONL record in `dataDir` against FatwaRecordSchema,
 * checks uniqueness, cross-authority referential integrity, and stats invariants.
 */
export function validateCorpus(dataDir: string): ValidationResult {
  const raw = loadCorpusRaw(dataDir);
  const errors: ValidationIssue[] = [];
  const parsedEntries: Array<{ file: string; lineNumber: number; record: FatwaRecord }> = [];
  const seenUris = new Map<string, { file: string; lineNumber: number }>();

  for (const line of raw.lines) {
    if (line.parseError) {
      errors.push({
        file: line.file,
        lineNumber: line.lineNumber,
        message: line.parseError
      });
      continue;
    }

    const result = FatwaRecordSchema.safeParse(line.parsed);
    if (!result.success) {
      const uriHint =
        typeof line.parsed === 'object' &&
        line.parsed !== null &&
        'canonical_uri' in line.parsed &&
        typeof (line.parsed as Record<string, unknown>).canonical_uri === 'string'
          ? ((line.parsed as Record<string, unknown>).canonical_uri as string)
          : undefined;

      for (const issue of result.error.issues) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        errors.push({
          file: line.file,
          lineNumber: line.lineNumber,
          canonicalUri: uriHint,
          message: `[${path}] ${issue.message}`
        });
      }
      continue;
    }

    const record = result.data;
    const prev = seenUris.get(record.canonical_uri);
    if (prev) {
      errors.push({
        file: line.file,
        lineNumber: line.lineNumber,
        canonicalUri: record.canonical_uri,
        message: `Duplicate canonical_uri "${record.canonical_uri}" (already defined in ${prev.file}:${prev.lineNumber})`
      });
      continue;
    }

    seenUris.set(record.canonical_uri, { file: line.file, lineNumber: line.lineNumber });
    parsedEntries.push({ file: line.file, lineNumber: line.lineNumber, record });
  }

  // Referential integrity check on cross_authority_compare target_uri links
  for (const entry of parsedEntries) {
    for (const cmp of entry.record.cross_authority_compare) {
      if (!seenUris.has(cmp.target_uri)) {
        errors.push({
          file: entry.file,
          lineNumber: entry.lineNumber,
          canonicalUri: entry.record.canonical_uri,
          message: `Broken cross_authority_compare target_uri "${cmp.target_uri}" does not exist in corpus`
        });
      }
    }
  }

  const records = parsedEntries
    .map((entry) => entry.record)
    .sort((a, b) => a.canonical_uri.localeCompare(b.canonical_uri));

  const stats = computeCorpusStats(records);
  for (const statErr of assertStatsConsistency(stats)) {
    errors.push({
      file: '(aggregate)',
      lineNumber: 0,
      message: statErr
    });
  }

  if (records.length === 0) {
    errors.push({
      file: '(corpus)',
      lineNumber: 0,
      message: 'No fatwa records found in data directory'
    });
  }

  return {
    ok: errors.length === 0,
    records,
    files: raw.files,
    corpusSha256: raw.corpusSha256,
    errors,
    stats
  };
}
