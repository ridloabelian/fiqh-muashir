import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface RawCorpusLine {
  file: string;
  lineNumber: number;
  rawText: string;
  parsed?: unknown;
  parseError?: string;
}

export interface FileChecksum {
  file: string;
  sha256: string;
  bytes: number;
  lineCount: number;
}

export interface LoadedRawCorpus {
  dataDir: string;
  files: FileChecksum[];
  corpusSha256: string;
  lines: RawCorpusLine[];
}

/** Computes SHA-256 hex digest of a buffer or UTF-8 string. */
export function sha256Hex(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Loads all `*.jsonl` files from `dataDir` in lexicographical order
 * and computes deterministic file and combined corpus SHA-256 checksums.
 */
export function loadCorpusRaw(dataDir: string): LoadedRawCorpus {
  const entries = readdirSync(dataDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const files: FileChecksum[] = [];
  const lines: RawCorpusLine[] = [];
  const aggregateHash = createHash('sha256');

  for (const fileName of entries) {
    const fullPath = join(dataDir, fileName);
    const buffer = readFileSync(fullPath);
    const fileSha = sha256Hex(buffer);
    aggregateHash.update(`${fileName}:${fileSha}\n`);

    const content = buffer.toString('utf8');
    const rawLines = content.split(/\r?\n/);
    let nonEmptyLines = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const trimmed = rawLines[i]?.trim() ?? '';
      if (!trimmed) {
        continue;
      }
      nonEmptyLines += 1;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        lines.push({
          file: fileName,
          lineNumber: i + 1,
          rawText: trimmed,
          parsed
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        lines.push({
          file: fileName,
          lineNumber: i + 1,
          rawText: trimmed,
          parseError: `Invalid JSON: ${message}`
        });
      }
    }

    files.push({
      file: fileName,
      sha256: fileSha,
      bytes: buffer.byteLength,
      lineCount: nonEmptyLines
    });
  }

  return {
    dataDir,
    files,
    corpusSha256: aggregateHash.digest('hex'),
    lines
  };
}
