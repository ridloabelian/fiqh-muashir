import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compileSqlite } from '../src/compiler/index.js';
import { validateCorpus } from '../src/corpus/index.js';
import { FatwaRepository } from '../src/db/index.js';
import { createFiqhMuashirServer } from '../src/mcp.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(join(tmpdir(), 'fiqh-muashir-mcp-'));
const dbPath = join(tempDir, 'test.sqlite');

let repo: FatwaRepository;
let client: Client;
let closePair: () => Promise<void>;

function parseToolJson<T>(result: { content: Array<{ type: string; text?: string }> }): T {
  const first = result.content[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('Expected text content from MCP tool');
  }
  return JSON.parse(first.text) as T;
}

beforeAll(async () => {
  const val = validateCorpus(join(ROOT, 'data', 'fatwas'));
  compileSqlite(val.records, dbPath, { corpusSha256: val.corpusSha256 });
  repo = new FatwaRepository(dbPath);
  const server = createFiqhMuashirServer(repo);
  client = new Client({ name: 'test-client', version: '0.1.0' }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  closePair = async () => {
    await client.close();
    await server.close();
    repo.close();
  };
});

afterAll(async () => {
  await closePair();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('fiqh-muashir-mcp server tools', () => {
  it('registers all 5 expected tools', async () => {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'compare_authorities',
      'find_by_contract',
      'get_fatwa',
      'list_linked_dalil',
      'search_fatwas'
    ]);
  });

  it('executes search_fatwas with query and domain filter', async () => {
    const res = await client.callTool({
      name: 'search_fatwas',
      arguments: { query: 'uang elektronik', domain: 'muamalah_fintech', limit: 5 }
    });
    const parsed = parseToolJson<{
      count: number;
      results: Array<{ canonical_uri: string }>;
    }>(res as never);
    expect(parsed.count).toBeGreaterThanOrEqual(1);
    expect(parsed.results.some((r) => r.canonical_uri === 'fatwa:dsn-mui:116-2017')).toBe(true);
  });

  it('executes get_fatwa and returns isError for missing URI', async () => {
    const okRes = await client.callTool({
      name: 'get_fatwa',
      arguments: { canonical_uri: 'fatwa:iifa:res-258-3-26' }
    });
    const okParsed = parseToolJson<{ record: { title_en: string } }>(okRes as never);
    expect(okParsed.record.title_en).toContain('Artificial Intelligence');

    const missRes = (await client.callTool({
      name: 'get_fatwa',
      arguments: { canonical_uri: 'fatwa:dsn-mui:999-2099' }
    })) as { isError?: boolean };
    expect(missRes.isError).toBe(true);
  });

  it('executes compare_authorities across DSN-MUI, AAOIFI, IIFA', async () => {
    const res = await client.callTool({
      name: 'compare_authorities',
      arguments: { topic: 'tawarruq' }
    });
    const parsed = parseToolJson<{
      totalEntries: number;
      authoritiesRepresented: string[];
    }>(res as never);
    expect(parsed.totalEntries).toBe(3);
    expect(parsed.authoritiesRepresented).toEqual(['aaoifi', 'dsn-mui', 'iifa']);
  });

  it('executes find_by_contract for wakaf_uang', async () => {
    const res = await client.callTool({
      name: 'find_by_contract',
      arguments: { contract: 'wakaf_uang' }
    });
    const parsed = parseToolJson<{
      count: number;
      results: Array<{ canonical_uri: string }>;
    }>(res as never);
    expect(parsed.count).toBeGreaterThanOrEqual(5);
    expect(parsed.results.some((r) => r.canonical_uri === 'fatwa:dsas-iai:psak-412')).toBe(true);
  });

  it('executes list_linked_dalil across by_fatwa, by_dalil, and corpus_summary modes', async () => {
    const byFatwa = parseToolJson<{ mode: string; count: number }>(
      (await client.callTool({
        name: 'list_linked_dalil',
        arguments: { canonical_uri: 'fatwa:mui:002-2002' }
      })) as never
    );
    expect(byFatwa.mode).toBe('by_fatwa');
    expect(byFatwa.count).toBeGreaterThanOrEqual(3);

    const byDalil = parseToolJson<{ mode: string; count: number }>(
      (await client.callTool({
        name: 'list_linked_dalil',
        arguments: { dalil_uri: 'hadith:bukhari:2737' }
      })) as never
    );
    expect(byDalil.mode).toBe('by_dalil');
    expect(byDalil.count).toBeGreaterThanOrEqual(4);

    const summary = parseToolJson<{ mode: string; count: number }>(
      (await client.callTool({
        name: 'list_linked_dalil',
        arguments: { citation_type: 'quran', limit: 10 }
      })) as never
    );
    expect(summary.mode).toBe('corpus_summary');
    expect(summary.count).toBe(10);
  });
});
