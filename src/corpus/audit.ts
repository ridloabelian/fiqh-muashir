import {
  CITATION_TYPES,
  type Authority,
  type CitationType,
  type FatwaRecord
} from '../schema/index.js';

export interface OneWayEdge {
  source_uri: string;
  target_uri: string;
  relation: string;
}

export interface SingletonTopic {
  topic_slug: string;
  authority: Authority;
  count: number;
}

export interface CorpusAuditReport {
  totalRecords: number;
  totalOutboundEdges: number;
  oneWayEdges: OneWayEdge[];
  singletonTopics: SingletonTopic[];
  isolatedRecords: string[];
  genericSourceUrlsCount: number;
  specificSourceUrlsCount: number;
  citationsByType: Record<CitationType, number>;
}

const KNOWN_PORTAL_PATHS = new Set([
  'aaoifi.com/shariaa-standards',
  'dsnmui.or.id/kategori/fatwa'
]);

const GENERIC_SECTION_SEGMENTS = new Set([
  'fatwa',
  'fatwas',
  'standards',
  'shariaa-standards',
  'resolutions',
  'kategori',
  'category',
  'archive',
  'archives',
  'bahtsul-masail',
  'tarjih',
  'produk',
  'berita',
  'en',
  'id',
  'ar',
  'index',
  'index.html',
  'index.php'
]);

const DOC_QUERY_PARAM_RE = /[?&](id|p|page_id|doc|fatwa|slug|no|number)=/i;
const DOC_EXTENSION_RE = /\.(html?|pdf|php|aspx?|jsp)$/i;

/**
 * Classifies whether an `official_source_url` points to a generic portal/category page
 * rather than a specific fatwa or standard document URL.
 */
export function isGenericSourceUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (DOC_QUERY_PARAM_RE.test(parsed.search)) {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());

  if (segments.length === 0) {
    return true;
  }

  if (KNOWN_PORTAL_PATHS.has(`${hostname}${pathname.toLowerCase()}`)) {
    return true;
  }

  if (
    (segments[0] === 'kategori' || segments[0] === 'category') &&
    (segments.length <= 2 || segments.includes('page'))
  ) {
    return true;
  }

  if (segments.length === 1) {
    const seg = segments[0]!;
    if (GENERIC_SECTION_SEGMENTS.has(seg)) {
      return true;
    }
    if (!DOC_EXTENSION_RE.test(seg) && !/\d/.test(seg) && seg.split('-').length <= 2) {
      return true;
    }
  }

  if (
    segments.length === 2 &&
    /^(en|id|ar)$/.test(segments[0]!) &&
    GENERIC_SECTION_SEGMENTS.has(segments[1]!)
  ) {
    return true;
  }

  return false;
}

/**
 * Audits cross-authority graph symmetry, topic authority diversity, isolated records,
 * official source URL specificity, and primary dalil distribution across the corpus.
 */
export function auditCorpusGraph(records: readonly FatwaRecord[]): CorpusAuditReport {
  const sorted = [...records].sort((a, b) => a.canonical_uri.localeCompare(b.canonical_uri));

  const outboundTargetsByUri = new Map<string, Set<string>>();
  for (const rec of sorted) {
    outboundTargetsByUri.set(
      rec.canonical_uri,
      new Set(rec.cross_authority_compare.map((cmp) => cmp.target_uri))
    );
  }

  const citationsByType = {} as Record<CitationType, number>;
  for (const type of CITATION_TYPES) {
    citationsByType[type] = 0;
  }

  const oneWayEdges: OneWayEdge[] = [];
  const isolatedRecords: string[] = [];
  const topicGroups = new Map<string, { authorities: Set<Authority>; count: number }>();

  let totalOutboundEdges = 0;
  let genericSourceUrlsCount = 0;
  let specificSourceUrlsCount = 0;

  for (const rec of sorted) {
    if (isGenericSourceUrl(rec.official_source_url)) {
      genericSourceUrlsCount += 1;
    } else {
      specificSourceUrlsCount += 1;
    }

    for (const cit of rec.linked_citations) {
      citationsByType[cit.citation_type] += 1;
    }

    const topicEntry = topicGroups.get(rec.topic_slug) ?? {
      authorities: new Set<Authority>(),
      count: 0
    };
    topicEntry.authorities.add(rec.authority);
    topicEntry.count += 1;
    topicGroups.set(rec.topic_slug, topicEntry);

    if (rec.cross_authority_compare.length === 0) {
      isolatedRecords.push(rec.canonical_uri);
    }

    const sortedComparisons = [...rec.cross_authority_compare].sort((a, b) =>
      a.target_uri.localeCompare(b.target_uri)
    );
    for (const cmp of sortedComparisons) {
      totalOutboundEdges += 1;
      const targetOutbound = outboundTargetsByUri.get(cmp.target_uri);
      if (!targetOutbound?.has(rec.canonical_uri)) {
        oneWayEdges.push({
          source_uri: rec.canonical_uri,
          target_uri: cmp.target_uri,
          relation: cmp.relation
        });
      }
    }
  }

  const singletonTopics: SingletonTopic[] = [];
  for (const [topic_slug, group] of topicGroups.entries()) {
    if (group.authorities.size === 1) {
      singletonTopics.push({
        topic_slug,
        authority: Array.from(group.authorities)[0]!,
        count: group.count
      });
    }
  }
  singletonTopics.sort((a, b) => a.topic_slug.localeCompare(b.topic_slug));

  return {
    totalRecords: sorted.length,
    totalOutboundEdges,
    oneWayEdges,
    singletonTopics,
    isolatedRecords,
    genericSourceUrlsCount,
    specificSourceUrlsCount,
    citationsByType
  };
}

/**
 * Formats a CorpusAuditReport as readable Markdown for CLI inspection and CI diagnostics.
 */
export function formatAuditMarkdown(report: CorpusAuditReport): string {
  const lines: string[] = [
    '## Audit Graf & Kualitas Korpus fiqh-muashir',
    `- **Total Entri:** \`${report.totalRecords}\``,
    `- **Total Edge Perbandingan Keluar:** \`${report.totalOutboundEdges}\``,
    `- **Edge Satu Arah (Asimetris):** \`${report.oneWayEdges.length}\``,
    `- **Entri Terisolasi (0 Edge Keluar):** \`${report.isolatedRecords.length}\``,
    `- **Topik Otoritas Tunggal:** \`${report.singletonTopics.length}\``,
    `- **URL Sumber Resmi:** \`${report.specificSourceUrlsCount}\` spesifik dokumen, \`${report.genericSourceUrlsCount}\` portal/kategori generik`,
    `- **Sitasi per Jenis:** \`quran=${report.citationsByType.quran}\`, \`hadith=${report.citationsByType.hadith}\`, \`shamela=${report.citationsByType.shamela}\`, \`turath=${report.citationsByType.turath}\``
  ];

  lines.push('', '### Relasi Satu Arah (One-Way Edges)', '');
  if (report.oneWayEdges.length === 0) {
    lines.push('Semua relasi perbandingan lintas otoritas sudah simetris.');
  } else {
    for (const edge of report.oneWayEdges) {
      lines.push(`- \`${edge.source_uri}\` -> \`${edge.target_uri}\` (**${edge.relation}**)`);
    }
  }

  lines.push('', '### Topik Otoritas Tunggal (Singleton Topics)', '');
  if (report.singletonTopics.length === 0) {
    lines.push('Semua topik mencakup lebih dari satu otoritas.');
  } else {
    for (const topic of report.singletonTopics) {
      lines.push(`- \`${topic.topic_slug}\` (\`${topic.authority}\`, ${topic.count} entri)`);
    }
  }

  lines.push('', '### Entri Terisolasi (Isolated Records)', '');
  if (report.isolatedRecords.length === 0) {
    lines.push('Tidak ada entri terisolasi.');
  } else {
    for (const uri of report.isolatedRecords) {
      lines.push(`- \`${uri}\``);
    }
  }

  return lines.join('\n');
}
