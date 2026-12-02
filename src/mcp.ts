#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod';
import { FatwaRepository } from './db/index.js';
import {
  AUTHORITIES,
  CITATION_TYPES,
  CanonicalUriSchema,
  DOMAINS,
  SCHEMA_VERSION
} from './schema/index.js';

function resolvePackageRoot(): string {
  const currentFile = fileURLToPath(import.meta.url);
  // Handles both src/mcp.ts and dist/js/mcp.js
  const parent = dirname(currentFile);
  if (parent.endsWith('dist/js') || parent.endsWith('dist\\js')) {
    return resolve(parent, '..', '..');
  }
  return resolve(parent, '..');
}

/** Resolves the default compiled SQLite path from env or package root. */
export function resolveDefaultDbPath(): string {
  const envPath = process.env.FIQH_MUASHIR_DB;
  if (envPath && envPath.trim().length > 0) {
    return resolve(envPath.trim());
  }
  return join(resolvePackageRoot(), 'dist', 'fiqh-muashir.sqlite');
}

function jsonTextResult(payload: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }]
  };
}

/**
 * Instantiates the `fiqh-muashir-mcp` server exposing 5 read-only corpus query tools.
 */
export function createFiqhMuashirServer(repo: FatwaRepository): McpServer {
  const server = new McpServer({
    name: 'fiqh-muashir-mcp',
    version: SCHEMA_VERSION
  });

  server.registerTool(
    'search_fatwas',
    {
      description:
        'Full-text FTS5 search and filtering across contemporary Islamic jurisprudence rulings (DSN-MUI, MUI, AAOIFI, IIFA, DSAS-IAI, NU, Muhammadiyah).',
      inputSchema: {
        query: z
          .string()
          .describe('Search keywords, fatwa number, Arabic/Indonesian/English title, or "*" to list'),
        authority: z.enum(AUTHORITIES).optional().describe('Optional authority filter'),
        domain: z.enum(DOMAINS).optional().describe('Optional jurisprudence domain filter'),
        contract: z
          .string()
          .optional()
          .describe('Optional contract token filter, e.g. murabahah, ijarah, wakaf_uang'),
        limit: z.number().int().min(1).max(100).optional().describe('Max records (default 20)')
      }
    },
    async ({ query, authority, domain, contract, limit }) => {
      const items = repo.searchFatwas({ query, authority, domain, contract, limit });
      return jsonTextResult({
        query,
        count: items.length,
        results: items.map((item) => ({
          canonical_uri: item.canonical_uri,
          authority: item.authority,
          official_number: item.official_number,
          year: item.year,
          title_id: item.title_id,
          title_en: item.title_en,
          domain: item.domain,
          topic_slug: item.topic_slug,
          contracts: item.contracts,
          ruling_position: item.ruling_position,
          ruling_summary: item.ruling_summary,
          official_source_url: item.official_source_url,
          verified_date: item.verified_date
        }))
      });
    }
  );

  server.registerTool(
    'get_fatwa',
    {
      description:
        'Fetch full structured metadata, factual ruling summary, illat, conditions, primary dalil citations, and cross-authority comparisons for one canonical fatwa URI.',
      inputSchema: {
        canonical_uri: CanonicalUriSchema.describe(
          'Canonical fatwa URI, e.g. fatwa:dsn-mui:004-2000 or fatwa:aaoifi:ss-8'
        )
      }
    },
    async ({ canonical_uri }) => {
      const detail = repo.getFatwa(canonical_uri);
      if (!detail) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: `Fatwa not found: ${canonical_uri}` })
            }
          ]
        };
      }
      return jsonTextResult(detail);
    }
  );

  server.registerTool(
    'compare_authorities',
    {
      description:
        'Compare rulings and nuanced divergences across authorities (DSN-MUI, AAOIFI, IIFA, NU, Muhammadiyah, DSAS-IAI) on a contract or contemporary topic.',
      inputSchema: {
        topic: z
          .string()
          .min(2)
          .describe('Topic slug, contract, or keyword (e.g. murabahah, tawarruq, kripto-aset-digital, jual-beli-emas, wakaf-uang)')
      }
    },
    async ({ topic }) => {
      const matrix = repo.compareAuthorities(topic);
      return jsonTextResult(matrix);
    }
  );

  server.registerTool(
    'find_by_contract',
    {
      description:
        'List all fatwas and standards regulating a specific Islamic contract (akad) such as murabahah, mudharabah, musyarakah, ijarah, wakalah, qardh, sukuk, wakaf_uang, or zakat.',
      inputSchema: {
        contract: z.string().min(2).describe('Contract identifier in snake_case or lowercase'),
        authority: z.enum(AUTHORITIES).optional().describe('Optional authority filter'),
        limit: z.number().int().min(1).max(100).optional().describe('Max records (default 25)')
      }
    },
    async ({ contract, authority, limit }) => {
      const items = repo.findByContract(contract, { authority, limit });
      return jsonTextResult({
        contract,
        count: items.length,
        results: items
      });
    }
  );

  server.registerTool(
    'list_linked_dalil',
    {
      description:
        'Inspect primary scriptural & classical citations (quran:, hadith:, shamela:, turath:). Pass canonical_uri for a fatwa’s citations, dalil_uri for reverse lookup across fatwas, or omit both for corpus citation summary.',
      inputSchema: {
        canonical_uri: CanonicalUriSchema.optional().describe(
          'Optional fatwa URI to inspect its linked dalil'
        ),
        citation_type: z
          .enum(CITATION_TYPES)
          .optional()
          .describe('Optional filter: quran, hadith, shamela, or turath'),
        dalil_uri: z
          .string()
          .optional()
          .describe('Optional exact dalil URI for reverse lookup, e.g. quran:2:275 or hadith:muslim:1587'),
        limit: z.number().int().min(1).max(100).optional().describe('Max items (default 30)')
      }
    },
    async ({ canonical_uri, citation_type, dalil_uri, limit }) => {
      const result = repo.listLinkedDalil({
        canonical_uri,
        citation_type,
        dalil_uri,
        limit
      });
      return jsonTextResult({
        mode: result.mode,
        count: result.items.length,
        items: result.items
      });
    }
  );

  return server;
}

function isMainEntry(): boolean {
  const arg1 = process.argv[1];
  if (!arg1) {
    return false;
  }
  try {
    return realpathSync(arg1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function runStdio(): Promise<void> {
  const dbPath = resolveDefaultDbPath();
  if (!existsSync(dbPath)) {
    console.error(
      `[fiqh-muashir-mcp] Compiled SQLite database not found at ${dbPath}. Run "npm run build" or set FIQH_MUASHIR_DB.`
    );
    process.exit(1);
  }

  const repo = new FatwaRepository(dbPath);
  const server = createFiqhMuashirServer(repo);
  const transport = new StdioServerTransport();

  let closed = false;
  const shutdown = async () => {
    if (closed) {
      return;
    }
    closed = true;
    try {
      await server.close();
    } finally {
      repo.close();
    }
  };

  transport.onclose = () => {
    void shutdown();
  };
  process.on('SIGINT', () => {
    void shutdown().then(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    void shutdown().then(() => process.exit(0));
  });

  await server.connect(transport);
}

if (isMainEntry()) {
  runStdio().catch((err) => {
    console.error('[fiqh-muashir-mcp] Fatal startup error:', err);
    process.exit(1);
  });
}
