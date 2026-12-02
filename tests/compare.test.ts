import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compareAuthoritiesByTopic,
  formatComparisonMarkdown,
  validateCorpus
} from '../src/corpus/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { records } = validateCorpus(join(ROOT, 'data', 'fatwas'));

describe('cross-authority comparison matrix', () => {
  it('compares DSN-MUI, AAOIFI, and IIFA on murabahah', () => {
    const matrix = compareAuthoritiesByTopic(records, 'murabahah');
    expect(matrix.totalEntries).toBe(3);
    expect(matrix.authoritiesRepresented).toEqual(['aaoifi', 'dsn-mui', 'iifa']);
    expect(matrix.divergencesDetected).toBe(true);
    const md = formatComparisonMarkdown(matrix);
    expect(md).toContain('04/DSN-MUI/IV/2000');
    expect(md).toContain("Shari'ah Standard No. 8");
    expect(md).toContain('Resolution Nos. 40-41');
  });

  it('captures Indonesian + global divergence on cryptocurrency', () => {
    const matrix = compareAuthoritiesByTopic(records, 'kripto-aset-digital');
    expect(matrix.totalEntries).toBe(4);
    expect(matrix.authoritiesRepresented).toEqual([
      'iifa',
      'muhammadiyah-tarjih',
      'mui',
      'nu-bm'
    ]);
    expect(matrix.divergencesDetected).toBe(true);
  });

  it('captures strict vs permissive nuance on deferred gold sale and tawarruq', () => {
    const gold = compareAuthoritiesByTopic(records, 'jual-beli-emas');
    expect(gold.authoritiesRepresented).toEqual(['aaoifi', 'dsn-mui']);
    expect(gold.divergencesDetected).toBe(true);

    const tawarruq = compareAuthoritiesByTopic(records, 'tawarruq');
    expect(tawarruq.authoritiesRepresented).toEqual(['aaoifi', 'dsn-mui', 'iifa']);
    expect(tawarruq.divergencesDetected).toBe(true);
  });

  it('handles unknown topics gracefully', () => {
    const matrix = compareAuthoritiesByTopic(records, 'topik-tidak-ada-xyz');
    expect(matrix.totalEntries).toBe(0);
    expect(formatComparisonMarkdown(matrix)).toContain('Tidak ditemukan fatwa');
  });
});
