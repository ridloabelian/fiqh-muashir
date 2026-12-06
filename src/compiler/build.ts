import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { renderStatsMarkdown, validateCorpus, type ValidationResult } from '../corpus/index.js';
import { generateFatwaJsonSchema, SCHEMA_VERSION } from '../schema/index.js';
import {
  createBuildManifest,
  inspectArtifactChecksum,
  type ArtifactChecksum,
  type BuildManifest
} from './manifest.js';
import { compileParquet } from './parquet.js';
import { compileSqlite } from './sqlite.js';

export interface BuildCorpusOptions {
  dataDir: string;
  distDir: string;
  schemaOutPath: string;
  explorerHtmlSourcePath?: string;
}

export interface BuildCorpusResult {
  validation: ValidationResult;
  manifest: BuildManifest;
  sqlitePath: string;
  parquetPath: string;
  manifestPath: string;
  statsPath: string;
  explorerJsonPath: string;
  explorerHtmlPath?: string;
}

/**
 * Runs full corpus validation and compiles deterministic SQLite FTS5, Apache Parquet,
 * JSON Schema, static explorer bundle, dynamic stats markdown, and SHA-256 manifest.
 */
export function buildCorpus(options: BuildCorpusOptions): BuildCorpusResult {
  const validation = validateCorpus(options.dataDir);
  if (!validation.ok) {
    const formatted = validation.errors
      .slice(0, 15)
      .map((err) => `  - ${err.file}:${err.lineNumber} ${err.message}`)
      .join('\n');
    throw new Error(
      `Corpus validation failed with ${validation.errors.length} error(s):\n${formatted}`
    );
  }

  mkdirSync(options.distDir, { recursive: true });
  mkdirSync(dirname(options.schemaOutPath), { recursive: true });

  // 1. Write deterministic JSON Schema (Draft 2020-12)
  const jsonSchema = generateFatwaJsonSchema();
  writeFileSync(options.schemaOutPath, `${JSON.stringify(jsonSchema, null, 2)}\n`, 'utf8');

  // 2. Compile SQLite FTS5
  const sqlitePath = join(options.distDir, 'fiqh-muashir.sqlite');
  compileSqlite(validation.records, sqlitePath, {
    corpusSha256: validation.corpusSha256
  });

  // 3. Compile Apache Parquet
  const parquetPath = join(options.distDir, 'parquet', 'fatwas.parquet');
  compileParquet(validation.records, parquetPath);

  // 4. Write Static Explorer assets
  const explorerDir = join(options.distDir, 'explorer');
  mkdirSync(explorerDir, { recursive: true });
  const explorerJsonPath = join(explorerDir, 'corpus.json');
  writeFileSync(
    explorerJsonPath,
    `${JSON.stringify(
      {
        schema_version: SCHEMA_VERSION,
        corpus_sha256: validation.corpusSha256,
        stats: validation.stats,
        records: validation.records
      },
      null,
      2
    )}\n`,
    'utf8'
  );

  let explorerHtmlOutPath: string | undefined;
  if (options.explorerHtmlSourcePath && existsSync(options.explorerHtmlSourcePath)) {
    explorerHtmlOutPath = join(explorerDir, 'index.html');
    copyFileSync(options.explorerHtmlSourcePath, explorerHtmlOutPath);
  }

  // 5. Write dynamic Markdown stats summary
  const statsPath = join(options.distDir, 'stats.md');
  writeFileSync(statsPath, `${renderStatsMarkdown(validation.stats)}\n`, 'utf8');

  // 6. Compute artifact checksums and write deterministic manifest.json
  const artifacts: Record<string, ArtifactChecksum> = {
    json_schema: inspectArtifactChecksum(options.schemaOutPath, 'schema/fatwa.schema.json'),
    sqlite: inspectArtifactChecksum(sqlitePath, 'dist/fiqh-muashir.sqlite'),
    parquet: inspectArtifactChecksum(parquetPath, 'dist/parquet/fatwas.parquet'),
    explorer_json: inspectArtifactChecksum(explorerJsonPath, 'dist/explorer/corpus.json'),
    stats_markdown: inspectArtifactChecksum(statsPath, 'dist/stats.md')
  };
  if (explorerHtmlOutPath) {
    artifacts.explorer_html = inspectArtifactChecksum(
      explorerHtmlOutPath,
      'dist/explorer/index.html'
    );
  }

  const manifest = createBuildManifest({
    corpusSha256: validation.corpusSha256,
    sourceFiles: validation.files,
    artifacts,
    stats: validation.stats
  });

  const manifestPath = join(options.distDir, 'manifest.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return {
    validation,
    manifest,
    sqlitePath,
    parquetPath,
    manifestPath,
    statsPath,
    explorerJsonPath,
    ...(explorerHtmlOutPath ? { explorerHtmlPath: explorerHtmlOutPath } : {})
  };
}
