import type { Authority, FatwaRecord, RulingPosition } from '../schema/index.js';

export interface AuthorityPositionEntry {
  canonical_uri: string;
  authority: Authority;
  official_number: string;
  year: number;
  title_id: string;
  title_en: string;
  ruling_position: RulingPosition;
  ruling_summary: string;
  prohibitions: string[];
  conditions_and_constraints: string[];
  linked_citations: Array<{ uri: string; note: string }>;
  cross_authority_compare: Array<{ target_uri: string; relation: string; note: string }>;
  official_source_url: string;
}

export interface TopicComparisonMatrix {
  query: string;
  matchedTopics: string[];
  totalEntries: number;
  authoritiesRepresented: Authority[];
  divergencesDetected: boolean;
  rulingPositionsSummary: Record<string, number>;
  entries: AuthorityPositionEntry[];
}

function normalizeToken(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, '-');
}

/**
 * Matches corpus records for a topic slug, contract slug, or keyword and returns
 * a structured multi-authority comparison matrix highlighting points of agreement or divergence.
 */
export function compareAuthoritiesByTopic(
  records: readonly FatwaRecord[],
  topicQuery: string
): TopicComparisonMatrix {
  const trimmed = topicQuery.trim().toLowerCase();
  const slugQuery = normalizeToken(topicQuery);
  const snakeQuery = trimmed.replace(/[-\s]+/g, '_');

  let matched = records.filter((rec) => rec.topic_slug === slugQuery);

  if (matched.length === 0) {
    matched = records.filter((rec) => rec.contracts.includes(snakeQuery));
  }

  if (matched.length === 0 && trimmed.length > 0) {
    matched = records.filter((rec) => {
      const haystack = [
        rec.topic_slug,
        rec.title_id,
        rec.title_en,
        rec.title_ar,
        rec.official_number,
        ...rec.contracts,
        ...rec.tags
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmed) || haystack.includes(slugQuery);
    });
  }

  const sorted = [...matched].sort((a, b) => {
    const authCmp = a.authority.localeCompare(b.authority);
    return authCmp !== 0 ? authCmp : a.year - b.year;
  });

  const authoritiesSet = new Set<Authority>();
  const topicSet = new Set<string>();
  const positionCounts: Record<string, number> = {};

  const entries: AuthorityPositionEntry[] = sorted.map((rec) => {
    authoritiesSet.add(rec.authority);
    topicSet.add(rec.topic_slug);
    positionCounts[rec.ruling_position] = (positionCounts[rec.ruling_position] ?? 0) + 1;

    return {
      canonical_uri: rec.canonical_uri,
      authority: rec.authority,
      official_number: rec.official_number,
      year: rec.year,
      title_id: rec.title_id,
      title_en: rec.title_en,
      ruling_position: rec.ruling_position,
      ruling_summary: rec.ruling_summary,
      prohibitions: [...rec.prohibitions],
      conditions_and_constraints: [...rec.conditions_and_constraints],
      linked_citations: rec.linked_citations.map((c) => ({ uri: c.uri, note: c.note })),
      cross_authority_compare: rec.cross_authority_compare.map((cmp) => ({
        target_uri: cmp.target_uri,
        relation: cmp.relation,
        note: cmp.note
      })),
      official_source_url: rec.official_source_url
    };
  });

  const uniquePositions = Object.keys(positionCounts);
  const hasExplicitDivergenceRelation = entries.some((entry) =>
    entry.cross_authority_compare.some((cmp) => cmp.relation !== 'aligned')
  );

  return {
    query: topicQuery,
    matchedTopics: Array.from(topicSet).sort((a, b) => a.localeCompare(b)),
    totalEntries: entries.length,
    authoritiesRepresented: Array.from(authoritiesSet).sort((a, b) => a.localeCompare(b)),
    divergencesDetected: uniquePositions.length > 1 || hasExplicitDivergenceRelation,
    rulingPositionsSummary: positionCounts,
    entries
  };
}

/**
 * Formats a TopicComparisonMatrix as a readable Markdown table + divergence notes for CLI display.
 */
export function formatComparisonMarkdown(matrix: TopicComparisonMatrix): string {
  if (matrix.totalEntries === 0) {
    return `Tidak ditemukan fatwa untuk topik "${matrix.query}".`;
  }

  const lines: string[] = [
    `## Perbandingan Lintas Otoritas: ${matrix.query}`,
    `- Topik terpetakan: ${matrix.matchedTopics.map((t) => `\`${t}\``).join(', ')}`,
    `- Otoritas tercakup (${matrix.authoritiesRepresented.length}): ${matrix.authoritiesRepresented.map((a) => `\`${a}\``).join(', ')}`,
    `- Status divergensi: ${matrix.divergencesDetected ? 'Ada nuansa / perbedaan otoritas' : 'Konsensus / selaras'}`,
    '',
    '| Otoritas | Nomor Resmi | Tahun | Posisi Hukum | Ringkasan Norma |',
    '| :--- | :--- | ---: | :--- | :--- |'
  ];

  for (const entry of matrix.entries) {
    const summaryOneLine = entry.ruling_summary.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
    lines.push(
      `| \`${entry.authority}\` | ${entry.official_number} | ${entry.year} | \`${entry.ruling_position}\` | ${summaryOneLine} |`
    );
  }

  const comparisons = matrix.entries.flatMap((entry) =>
    entry.cross_authority_compare.map((cmp) => ({
      source: entry.canonical_uri,
      target: cmp.target_uri,
      relation: cmp.relation,
      note: cmp.note
    }))
  );

  if (comparisons.length > 0) {
    lines.push('', '### Peta Relasi & Perbedaan Antar Otoritas', '');
    for (const cmp of comparisons) {
      lines.push(`- \`${cmp.source}\` -> \`${cmp.target}\` (**${cmp.relation}**): ${cmp.note}`);
    }
  }

  return lines.join('\n');
}
