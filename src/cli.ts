#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCorpus } from './compiler/index.js';
import {
  auditCorpusGraph,
  compareAuthoritiesByTopic,
  formatAuditMarkdown,
  formatComparisonMarkdown,
  renderStatsMarkdown,
  syncReadmeStats,
  validateCorpus
} from './corpus/index.js';
import {
  FatwaRepository,
  type DalilCitationEntry,
  type DalilSummaryItem,
  type HydratedFatwaDetail
} from './db/index.js';
import {
  CITATION_TYPES,
  type Authority,
  type CitationType,
  type Domain
} from './schema/index.js';

function resolveProjectRoot(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const parent = dirname(currentFile);
  if (parent.endsWith('dist/js') || parent.endsWith('dist\\js')) {
    return resolve(parent, '..', '..');
  }
  return resolve(parent, '..');
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) {
    return undefined;
  }
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function collectPositionalArgs(args: string[]): string[] {
  const valueFlags = new Set([
    '--data-dir',
    '--dist-dir',
    '--schema',
    '--db',
    '--authority',
    '--domain',
    '--contract',
    '--limit',
    '--readme',
    '--uri',
    '--dalil',
    '--type'
  ]);
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i]!;
    if (valueFlags.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('--') || token === '-h') {
      continue;
    }
    positional.push(token);
  }
  return positional;
}

function formatFatwaDetailMarkdown(detail: HydratedFatwaDetail): string {
  const { record, inbound_comparisons } = detail;
  const lines: string[] = [
    `## ${record.canonical_uri}`,
    `- **Otoritas:** \`${record.authority}\` (${record.official_number}, ${record.year})`,
    `- **Judul (ID):** ${record.title_id}`,
    `- **Title (EN):** ${record.title_en}`,
    `- **Title (AR):** ${record.title_ar}`,
    `- **Domain / Topik:** \`${record.domain}\` / \`${record.topic_slug}\``,
    `- **Akad:** ${record.contracts.map((c) => `\`${c}\``).join(', ')}`,
    `- **Posisi Hukum:** \`${record.ruling_position}\``,
    `- **Status Verifikasi:** \`${record.verification_status}\` (${record.verified_date})`,
    `- **Sumber Resmi:** ${record.official_source_url}`,
    '',
    '### Ringkasan Norma',
    record.ruling_summary,
    '',
    '### Illat',
    record.illat,
    '',
    '### Syarat & Batasan',
    ...record.conditions_and_constraints.map((c) => `- ${c}`)
  ];

  if (record.prohibitions.length > 0) {
    lines.push('', `**Larangan:** ${record.prohibitions.map((p) => `\`${p}\``).join(', ')}`);
  }

  lines.push('', '### Dalil Terkait');
  for (const cit of record.linked_citations) {
    lines.push(`- \`${cit.uri}\` (${cit.citation_type}): ${cit.note}`);
  }

  if (record.cross_authority_compare.length > 0) {
    lines.push('', '### Perbandingan Keluar');
    for (const cmp of record.cross_authority_compare) {
      lines.push(`- \`${cmp.target_uri}\` (**${cmp.relation}**): ${cmp.note}`);
    }
  }

  if (inbound_comparisons.length > 0) {
    lines.push('', '### Dirujuk Oleh (Inbound Comparisons)');
    for (const cmp of inbound_comparisons) {
      lines.push(`- \`${cmp.source_uri}\` (**${cmp.relation}**): ${cmp.note}`);
    }
  }

  return lines.join('\n');
}

function printHelp(): void {
  console.log(`fiqh-muashir CLI

Usage:
  fiqh-muashir validate [--data-dir <dir>]
  fiqh-muashir build [--data-dir <dir>] [--dist-dir <dir>] [--schema <file>]
  fiqh-muashir get <canonical_uri> [--json] [--db <sqlite>] [--data-dir <dir>]
  fiqh-muashir compare <topic> [--json] [--db <sqlite>] [--data-dir <dir>]
  fiqh-muashir search <query> [--authority <auth>] [--domain <dom>] [--contract <c>] [--limit <n>] [--json]
  fiqh-muashir dalil [--uri <fatwa_uri>] [--dalil <dalil_uri>] [--type <quran|hadith|shamela|turath>] [--limit <n>] [--json] [--db <sqlite>]
  fiqh-muashir audit [--strict-symmetry] [--json] [--data-dir <dir>]
  fiqh-muashir stats [--data-dir <dir>]
  fiqh-muashir sync-readme [--data-dir <dir>] [--readme <file>]`);
}

function main(): void {
  const root = resolveProjectRoot();
  const argv = process.argv.slice(2);
  const command = argv[0];

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const rest = argv.slice(1);
  const dataDir = resolve(getFlagValue(rest, '--data-dir') ?? join(root, 'data', 'fatwas'));
  const distDir = resolve(getFlagValue(rest, '--dist-dir') ?? join(root, 'dist'));
  const schemaPath = resolve(
    getFlagValue(rest, '--schema') ?? join(root, 'schema', 'fatwa.schema.json')
  );
  const dbPath = resolve(
    getFlagValue(rest, '--db') ?? join(distDir, 'fiqh-muashir.sqlite')
  );
  const readmePath = resolve(getFlagValue(rest, '--readme') ?? join(root, 'README.md'));
  const jsonMode = hasFlag(rest, '--json');

  if (command === 'validate') {
    const res = validateCorpus(dataDir);
    if (!res.ok) {
      console.error(`Validation failed (${res.errors.length} error(s)):`);
      for (const err of res.errors) {
        const uriTag = err.canonicalUri ? ` [${err.canonicalUri}]` : '';
        console.error(`  - ${err.file}:${err.lineNumber}${uriTag}: ${err.message}`);
      }
      process.exit(1);
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            corpus_sha256: res.corpusSha256,
            files: res.files,
            stats: res.stats
          },
          null,
          2
        )
      );
      return;
    }

    console.log(
      `Validated ${res.stats.totalFatwas} records across ${res.files.length} JSONL files (sha256:${res.corpusSha256.slice(0, 12)}).`
    );
    console.log(renderStatsMarkdown(res.stats));
    return;
  }

  if (command === 'build') {
    const result = buildCorpus({
      dataDir,
      distDir,
      schemaOutPath: schemaPath,
      explorerHtmlSourcePath: join(root, 'explorer', 'index.html')
    });

    if (jsonMode) {
      console.log(JSON.stringify(result.manifest, null, 2));
      return;
    }

    console.log(
      `Built fiqh-muashir corpus (${result.validation.stats.totalFatwas} records, corpus_sha256=${result.manifest.corpus_sha256.slice(0, 12)}):`
    );
    for (const [key, artifact] of Object.entries(result.manifest.artifacts)) {
      console.log(
        `  - ${key}: ${artifact.path} (${artifact.bytes} bytes, sha256:${artifact.sha256.slice(0, 12)})`
      );
    }
    return;
  }

  if (command === 'get') {
    const canonicalUri = collectPositionalArgs(rest)[0]?.trim();
    if (!canonicalUri) {
      console.error('Error: "get" requires a <canonical_uri> argument.');
      process.exit(1);
    }

    const explicitDataDir = getFlagValue(rest, '--data-dir');
    const explicitDb = getFlagValue(rest, '--db');
    let detail: HydratedFatwaDetail | null = null;

    if (existsSync(dbPath) && !(explicitDataDir && !explicitDb)) {
      const repo = new FatwaRepository(dbPath);
      try {
        detail = repo.getFatwa(canonicalUri);
      } finally {
        repo.close();
      }
    } else {
      const val = validateCorpus(dataDir);
      if (!val.ok) {
        console.error('Corpus validation failed before get.');
        process.exit(1);
      }
      const record = val.records.find((r) => r.canonical_uri === canonicalUri);
      if (record) {
        const inbound = val.records
          .flatMap((r) =>
            r.cross_authority_compare
              .filter((cmp) => cmp.target_uri === canonicalUri)
              .map((cmp) => ({
                source_uri: r.canonical_uri,
                relation: cmp.relation,
                note: cmp.note
              }))
          )
          .sort((a, b) => a.source_uri.localeCompare(b.source_uri));
        detail = { record, inbound_comparisons: inbound };
      }
    }

    if (!detail) {
      console.error(`Fatwa not found: ${canonicalUri}`);
      process.exit(1);
    }

    console.log(jsonMode ? JSON.stringify(detail, null, 2) : formatFatwaDetailMarkdown(detail));
    return;
  }

  if (command === 'compare') {
    const topic = collectPositionalArgs(rest).join(' ').trim();
    if (!topic) {
      console.error('Error: "compare" requires a <topic> argument.');
      process.exit(1);
    }

    const explicitDataDir = getFlagValue(rest, '--data-dir');
    const explicitDb = getFlagValue(rest, '--db');
    let matrix;
    if (existsSync(dbPath) && !(explicitDataDir && !explicitDb)) {
      const repo = new FatwaRepository(dbPath);
      try {
        matrix = repo.compareAuthorities(topic);
      } finally {
        repo.close();
      }
    } else {
      const val = validateCorpus(dataDir);
      if (!val.ok) {
        console.error('Corpus validation failed before compare.');
        process.exit(1);
      }
      matrix = compareAuthoritiesByTopic(val.records, topic);
    }

    console.log(
      jsonMode ? JSON.stringify(matrix, null, 2) : formatComparisonMarkdown(matrix)
    );
    return;
  }

  if (command === 'search') {
    const query = collectPositionalArgs(rest).join(' ').trim() || '*';
    if (!existsSync(dbPath)) {
      console.error(`Compiled SQLite database not found at ${dbPath}. Run "build" first.`);
      process.exit(1);
    }
    const limitRaw = getFlagValue(rest, '--limit');
    const limit = limitRaw ? Number(limitRaw) : 20;
    const authority = getFlagValue(rest, '--authority') as Authority | undefined;
    const domain = getFlagValue(rest, '--domain') as Domain | undefined;
    const contract = getFlagValue(rest, '--contract');

    const repo = new FatwaRepository(dbPath);
    try {
      const items = repo.searchFatwas({ query, authority, domain, contract, limit });
      if (jsonMode) {
        console.log(JSON.stringify({ query, count: items.length, results: items }, null, 2));
        return;
      }
      console.log(`Found ${items.length} fatwa(s) for query "${query}":`);
      for (const item of items) {
        console.log(
          `- ${item.canonical_uri} [${item.authority}] ${item.official_number} (${item.year}) — ${item.title_id} [${item.ruling_position}]`
        );
      }
    } finally {
      repo.close();
    }
    return;
  }

  if (command === 'dalil') {
    if (!existsSync(dbPath)) {
      console.error(`Compiled SQLite database not found at ${dbPath}. Run "build" first.`);
      process.exit(1);
    }

    const canonical_uri = getFlagValue(rest, '--uri');
    const dalil_uri = getFlagValue(rest, '--dalil');
    const rawType = getFlagValue(rest, '--type');
    let citation_type: CitationType | undefined;
    if (rawType !== undefined) {
      if (!CITATION_TYPES.includes(rawType as CitationType)) {
        console.error(
          `Invalid --type "${rawType}". Expected one of: ${CITATION_TYPES.join(', ')}.`
        );
        process.exit(1);
      }
      citation_type = rawType as CitationType;
    }

    const limitRaw = getFlagValue(rest, '--limit');
    const limit = limitRaw !== undefined ? Number(limitRaw) : undefined;
    if (limit !== undefined && (!Number.isFinite(limit) || limit < 1)) {
      console.error(`Invalid --limit "${limitRaw}". Expected a positive integer.`);
      process.exit(1);
    }

    const repo = new FatwaRepository(dbPath);
    try {
      const result = repo.listLinkedDalil({
        canonical_uri,
        dalil_uri,
        citation_type,
        limit
      });

      if (jsonMode) {
        console.log(
          JSON.stringify(
            {
              mode: result.mode,
              count: result.items.length,
              items: result.items
            },
            null,
            2
          )
        );
        return;
      }

      console.log(`Linked dalil (${result.mode}, ${result.items.length} item(s)):`);
      if (result.mode === 'corpus_summary') {
        for (const item of result.items as DalilSummaryItem[]) {
          console.log(
            `- ${item.citation_uri} [${item.citation_type}] (${item.citation_count}x): ${item.fatwa_uris.join(', ')} — ${item.sample_note}`
          );
        }
      } else {
        for (const item of result.items as DalilCitationEntry[]) {
          console.log(
            `- ${item.fatwa_uri} (${item.authority} ${item.official_number}) -> ${item.citation_uri} [${item.citation_type}]: ${item.note}`
          );
        }
      }
    } finally {
      repo.close();
    }
    return;
  }

  if (command === 'audit') {
    const val = validateCorpus(dataDir);
    if (!val.ok) {
      console.error('Corpus validation failed before audit.');
      process.exit(1);
    }

    const report = auditCorpusGraph(val.records);
    console.log(jsonMode ? JSON.stringify(report, null, 2) : formatAuditMarkdown(report));

    if (hasFlag(rest, '--strict-symmetry') && report.oneWayEdges.length > 0) {
      process.exit(1);
    }
    return;
  }

  if (command === 'stats') {
    const val = validateCorpus(dataDir);
    if (!val.ok) {
      console.error('Validation failed.');
      process.exit(1);
    }
    console.log(
      jsonMode ? JSON.stringify(val.stats, null, 2) : renderStatsMarkdown(val.stats)
    );
    return;
  }

  if (command === 'sync-readme') {
    const val = validateCorpus(dataDir);
    if (!val.ok) {
      console.error('Corpus validation failed; refusing to sync README.');
      process.exit(1);
    }
    const changed = syncReadmeStats(readmePath, val.stats);
    console.log(
      changed
        ? `Updated ${readmePath} with live corpus stats (${val.stats.totalFatwas} records).`
        : `${readmePath} is already up to date (${val.stats.totalFatwas} records).`
    );
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

try {
  const entry = process.argv[1];
  if (entry && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
    main();
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
