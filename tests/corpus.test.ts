import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  renderStatsMarkdown,
  STATS_END_MARKER,
  STATS_START_MARKER,
  validateCorpus
} from '../src/corpus/index.js';
import { generateFatwaJsonSchema } from '../src/schema/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('seed corpus integrity & docs parity', () => {
  it('validates all 59 verified official fatwa records with zero errors', () => {
    const result = validateCorpus(join(ROOT, 'data', 'fatwas'));
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.records.length).toBeGreaterThanOrEqual(40);
    expect(result.records.length).toBe(59);
    expect(result.stats.byVerificationStatus.verified_official).toBe(59);
    expect(result.stats.byVerificationStatus.draft_needs_review).toBe(0);
    expect(result.stats.totalCitations).toBeGreaterThanOrEqual(120);
    expect(result.stats.totalComparisonLinks).toBeGreaterThanOrEqual(50);

    for (const rec of result.records) {
      expect(rec.verified_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(rec.official_source_url.startsWith('https://')).toBe(true);
      expect(rec.ruling_summary.length).toBeLessThanOrEqual(900);
    }
  });

  it('keeps schema/fatwa.schema.json in sync with Zod schema generator', () => {
    const onDisk = JSON.parse(
      readFileSync(join(ROOT, 'schema', 'fatwa.schema.json'), 'utf8')
    ) as Record<string, unknown>;
    expect(onDisk).toEqual(generateFatwaJsonSchema());
  });

  it('keeps README.md dynamic statistics synchronized with live corpus counts', () => {
    const result = validateCorpus(join(ROOT, 'data', 'fatwas'));
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const startIdx = readme.indexOf(STATS_START_MARKER);
    const endIdx = readme.indexOf(STATS_END_MARKER);
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);

    const block = readme.slice(startIdx + STATS_START_MARKER.length, endIdx).trim();
    expect(block).toBe(renderStatsMarkdown(result.stats).trim());
  });
});
