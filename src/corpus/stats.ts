import { readFileSync, writeFileSync } from 'node:fs';
import {
  AUTHORITIES,
  CITATION_TYPES,
  DOMAINS,
  RULING_POSITIONS,
  VERIFICATION_STATUSES,
  type Authority,
  type CitationType,
  type Domain,
  type FatwaRecord,
  type RulingPosition,
  type VerificationStatus
} from '../schema/index.js';

export interface CorpusStats {
  totalFatwas: number;
  byAuthority: Record<Authority, number>;
  byDomain: Record<Domain, number>;
  byVerificationStatus: Record<VerificationStatus, number>;
  byRulingPosition: Record<RulingPosition, number>;
  totalCitations: number;
  citationsByType: Record<CitationType, number>;
  totalComparisonLinks: number;
  uniqueContracts: string[];
  uniqueTopics: string[];
  yearRange: { min: number; max: number } | null;
}

function initRecord<K extends string>(keys: readonly K[]): Record<K, number> {
  const acc = {} as Record<K, number>;
  for (const key of keys) {
    acc[key] = 0;
  }
  return acc;
}

/**
 * Computes exact deterministic summary statistics over validated fatwa records.
 */
export function computeCorpusStats(records: readonly FatwaRecord[]): CorpusStats {
  const byAuthority = initRecord(AUTHORITIES);
  const byDomain = initRecord(DOMAINS);
  const byVerificationStatus = initRecord(VERIFICATION_STATUSES);
  const byRulingPosition = initRecord(RULING_POSITIONS);
  const citationsByType = initRecord(CITATION_TYPES);

  const contractSet = new Set<string>();
  const topicSet = new Set<string>();
  let totalCitations = 0;
  let totalComparisonLinks = 0;
  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;

  for (const rec of records) {
    byAuthority[rec.authority] += 1;
    byDomain[rec.domain] += 1;
    byVerificationStatus[rec.verification_status] += 1;
    byRulingPosition[rec.ruling_position] += 1;
    topicSet.add(rec.topic_slug);

    for (const contract of rec.contracts) {
      contractSet.add(contract);
    }
    for (const cit of rec.linked_citations) {
      citationsByType[cit.citation_type] += 1;
      totalCitations += 1;
    }
    totalComparisonLinks += rec.cross_authority_compare.length;

    if (rec.year < minYear) {
      minYear = rec.year;
    }
    if (rec.year > maxYear) {
      maxYear = rec.year;
    }
  }

  return {
    totalFatwas: records.length,
    byAuthority,
    byDomain,
    byVerificationStatus,
    byRulingPosition,
    totalCitations,
    citationsByType,
    totalComparisonLinks,
    uniqueContracts: Array.from(contractSet).sort((a, b) => a.localeCompare(b)),
    uniqueTopics: Array.from(topicSet).sort((a, b) => a.localeCompare(b)),
    yearRange: records.length > 0 ? { min: minYear, max: maxYear } : null
  };
}

/**
 * Verifies internal arithmetic invariants across computed corpus statistics.
 */
export function assertStatsConsistency(stats: CorpusStats): string[] {
  const errors: string[] = [];
  const sum = (rec: Record<string, number>): number =>
    Object.values(rec).reduce((acc, val) => acc + val, 0);

  if (sum(stats.byAuthority) !== stats.totalFatwas) {
    errors.push(`byAuthority sum (${sum(stats.byAuthority)}) !== totalFatwas (${stats.totalFatwas})`);
  }
  if (sum(stats.byDomain) !== stats.totalFatwas) {
    errors.push(`byDomain sum (${sum(stats.byDomain)}) !== totalFatwas (${stats.totalFatwas})`);
  }
  if (sum(stats.byVerificationStatus) !== stats.totalFatwas) {
    errors.push(
      `byVerificationStatus sum (${sum(stats.byVerificationStatus)}) !== totalFatwas (${stats.totalFatwas})`
    );
  }
  if (sum(stats.byRulingPosition) !== stats.totalFatwas) {
    errors.push(
      `byRulingPosition sum (${sum(stats.byRulingPosition)}) !== totalFatwas (${stats.totalFatwas})`
    );
  }
  if (sum(stats.citationsByType) !== stats.totalCitations) {
    errors.push(
      `citationsByType sum (${sum(stats.citationsByType)}) !== totalCitations (${stats.totalCitations})`
    );
  }
  return errors;
}

const AUTHORITY_LABELS: Record<Authority, string> = {
  'dsn-mui': 'DSN-MUI (Indonesia)',
  mui: 'MUI Komisi Fatwa / Ijtima Ulama',
  iifa: "IIFA / Majma' Fiqh Islami (OIC)",
  aaoifi: "AAOIFI Shari'ah Standards",
  'dsas-iai': 'DSAS-IAI (PSAK Syariah)',
  'nu-bm': 'Bahtsul Masail NU',
  'muhammadiyah-tarjih': 'Majelis Tarjih Muhammadiyah'
};

const DOMAIN_LABELS: Record<Domain, string> = {
  perbankan_syariah: 'Perbankan & Pembiayaan Syariah',
  muamalah_fintech: 'Muamalah Digital, Fintech & Kripto',
  ziswaf: 'ZISWAF & Akuntansi Sosial Syariah',
  pasar_modal_syariah: 'Pasar Modal Syariah & Sukuk',
  ai_digital: 'AI, Smart Contracts & Etika Digital',
  ibadah_kontemporer: 'Ibadah Kontemporer',
  waris_keluarga: 'Waris, Wasiat & Keluarga'
};

/**
 * Renders dynamic Markdown tables summarizing corpus statistics for README & build reports.
 */
export function renderStatsMarkdown(stats: CorpusStats): string {
  const span = stats.yearRange ? `${stats.yearRange.min}–${stats.yearRange.max}` : 'N/A';
  const lines: string[] = [
    `- **Total Entri Tervalidasi:** \`${stats.totalFatwas}\` fatwa & standar (\`${stats.byVerificationStatus.verified_official}\` \`verified_official\`, \`${stats.byVerificationStatus.draft_needs_review}\` \`draft_needs_review\`)`,
    `- **Rentang Tahun Keputusan:** \`${span}\``,
    `- **Graf Sitasi Dalil Primer:** \`${stats.totalCitations}\` tautan (\`${stats.citationsByType.quran}\` Al-Qur'an, \`${stats.citationsByType.hadith}\` Hadis, \`${stats.citationsByType.shamela}\` Shamela, \`${stats.citationsByType.turath}\` Turath)`,
    `- **Tautan Perbandingan Lintas Otoritas:** \`${stats.totalComparisonLinks}\` edge relasi terverifikasi`,
    `- **Cakupan Akad & Topik Unik:** \`${stats.uniqueContracts.length}\` jenis akad, \`${stats.uniqueTopics.length}\` topik kanonik`,
    '',
    '### Distribusi per Otoritas / Lembaga',
    '',
    '| Otoritas | Kode | Jumlah Entri |',
    '| :--- | :--- | ---: |'
  ];

  for (const auth of AUTHORITIES) {
    lines.push(`| ${AUTHORITY_LABELS[auth]} | \`${auth}\` | ${stats.byAuthority[auth]} |`);
  }

  lines.push(
    '',
    '### Distribusi per Domain Fiqih',
    '',
    '| Domain | Kode | Jumlah Entri |',
    '| :--- | :--- | ---: |'
  );

  for (const dom of DOMAINS) {
    lines.push(`| ${DOMAIN_LABELS[dom]} | \`${dom}\` | ${stats.byDomain[dom]} |`);
  }

  return lines.join('\n');
}

export const STATS_START_MARKER = '<!-- STATS:START -->';
export const STATS_END_MARKER = '<!-- STATS:END -->';

/**
 * Replaces the content between `<!-- STATS:START -->` and `<!-- STATS:END -->` in `readmePath`.
 */
export function syncReadmeStats(readmePath: string, stats: CorpusStats): boolean {
  const existing = readFileSync(readmePath, 'utf8');
  const startIdx = existing.indexOf(STATS_START_MARKER);
  const endIdx = existing.indexOf(STATS_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(
      `Missing or invalid ${STATS_START_MARKER} ... ${STATS_END_MARKER} markers in ${readmePath}`
    );
  }

  const before = existing.slice(0, startIdx + STATS_START_MARKER.length);
  const after = existing.slice(endIdx);
  const rendered = `\n${renderStatsMarkdown(stats)}\n`;
  const updated = `${before}${rendered}${after}`;

  if (updated === existing) {
    return false;
  }
  writeFileSync(readmePath, updated, 'utf8');
  return true;
}
