import { readFileSync, statSync } from 'node:fs';
import { sha256Hex, type CorpusStats, type FileChecksum } from '../corpus/index.js';
import { SCHEMA_VERSION } from '../schema/index.js';

export interface ArtifactChecksum {
  path: string;
  sha256: string;
  bytes: number;
}

export interface BuildManifest {
  schema_version: string;
  corpus_sha256: string;
  source_files: FileChecksum[];
  artifacts: Record<string, ArtifactChecksum>;
  stats: CorpusStats;
}

/** Computes file size and SHA-256 checksum metadata for a generated artifact. */
export function inspectArtifactChecksum(filePath: string, relativeLabel: string): ArtifactChecksum {
  const buf = readFileSync(filePath);
  const st = statSync(filePath);
  return {
    path: relativeLabel,
    sha256: sha256Hex(buf),
    bytes: st.size
  };
}

/** Creates a deterministic build manifest describing sources, artifacts, and corpus stats. */
export function createBuildManifest(params: {
  corpusSha256: string;
  sourceFiles: FileChecksum[];
  artifacts: Record<string, ArtifactChecksum>;
  stats: CorpusStats;
}): BuildManifest {
  return {
    schema_version: SCHEMA_VERSION,
    corpus_sha256: params.corpusSha256,
    source_files: params.sourceFiles,
    artifacts: params.artifacts,
    stats: params.stats
  };
}
