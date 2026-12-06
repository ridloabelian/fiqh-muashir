export { loadCorpusRaw, sha256Hex, type RawCorpusLine, type FileChecksum, type LoadedRawCorpus } from './loader.js';
export { validateCorpus, type ValidationIssue, type ValidationResult } from './validator.js';
export {
  computeCorpusStats,
  assertStatsConsistency,
  renderStatsMarkdown,
  syncReadmeStats,
  STATS_START_MARKER,
  STATS_END_MARKER,
  type CorpusStats
} from './stats.js';
export {
  compareAuthoritiesByTopic,
  formatComparisonMarkdown,
  type AuthorityPositionEntry,
  type TopicComparisonMatrix
} from './compare.js';
export {
  auditCorpusGraph,
  formatAuditMarkdown,
  isGenericSourceUrl,
  type OneWayEdge,
  type SingletonTopic,
  type CorpusAuditReport
} from './audit.js';
