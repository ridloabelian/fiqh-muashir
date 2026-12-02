import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parquetWriteBuffer, type ColumnSource } from 'hyparquet-writer';
import { SCHEMA_VERSION, type FatwaRecord } from '../schema/index.js';

/**
 * Compiles validated fatwa records into a PyArrow / Hugging Face compatible Apache Parquet file.
 */
export function compileParquet(records: readonly FatwaRecord[], outPath: string): void {
  mkdirSync(dirname(outPath), { recursive: true });
  const sorted = [...records].sort((a, b) => a.canonical_uri.localeCompare(b.canonical_uri));

  const strCol = (
    name: string,
    selector: (rec: FatwaRecord) => string
  ): ColumnSource => ({
    name,
    type: 'STRING',
    nullable: false,
    data: sorted.map(selector)
  });

  const columnData: ColumnSource[] = [
    strCol('canonical_uri', (r) => r.canonical_uri),
    strCol('authority', (r) => r.authority),
    strCol('official_number', (r) => r.official_number),
    {
      name: 'year',
      type: 'INT32',
      nullable: false,
      data: new Int32Array(sorted.map((r) => r.year))
    },
    strCol('title_id', (r) => r.title_id),
    strCol('title_en', (r) => r.title_en),
    strCol('title_ar', (r) => r.title_ar),
    strCol('domain', (r) => r.domain),
    strCol('topic_slug', (r) => r.topic_slug),
    strCol('contracts_json', (r) => JSON.stringify(r.contracts)),
    strCol('ruling_position', (r) => r.ruling_position),
    strCol('ruling_summary', (r) => r.ruling_summary),
    strCol('conditions_and_constraints_json', (r) =>
      JSON.stringify(r.conditions_and_constraints)
    ),
    strCol('prohibitions_json', (r) => JSON.stringify(r.prohibitions)),
    strCol('illat', (r) => r.illat),
    strCol('linked_citations_json', (r) => JSON.stringify(r.linked_citations)),
    strCol('cross_authority_compare_json', (r) =>
      JSON.stringify(r.cross_authority_compare)
    ),
    strCol('official_source_url', (r) => r.official_source_url),
    strCol('verified_date', (r) => r.verified_date),
    strCol('verification_status', (r) => r.verification_status),
    strCol('tags_json', (r) => JSON.stringify(r.tags))
  ];

  const arrayBuffer = parquetWriteBuffer({
    columnData,
    codec: 'SNAPPY',
    statistics: true,
    statisticsTruncateLength: Number.POSITIVE_INFINITY,
    createdBy: `fiqh-muashir-${SCHEMA_VERSION}`
  });

  writeFileSync(outPath, Buffer.from(arrayBuffer));
}
