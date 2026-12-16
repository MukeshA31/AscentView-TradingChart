import { ICandle } from '../market/market.service';
import {
  classifyVaultDocument,
  extractFrontmatterAndBody,
  extractWikiLinks,
  hybridVaultSearch,
  ingestVaultZipBuffer,
  isSafeArchivePath,
  listVaultDocuments,
} from './vault-ingestion.service';
import { compileVaultStrategies } from './strategy-compiler.service';
import { classifyMarketRegime8 } from './regime-intelligence.service';
import { runNineStageScreening, runPerformanceBenchmark } from './screening-pipeline.service';

/** Builds a minimal uncompressed (STORE=0) ZIP buffer for deterministic testing. */
function buildTestZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const dataBuf = Buffer.from(f.content, 'utf8');

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // STORE
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    localParts.push(lh, nameBuf, dataBuf);
    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function makeTrendCandles(count = 80): ICandle[] {
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.5) * 1.2;
    const open = 250 + i * 0.45 + wave;
    const close = open + 0.35 + Math.cos(i * 0.5) * 0.2;
    return {
      timestamp: 1_700_000_000_000 + i * 15 * 60_000,
      open,
      high: Math.max(open, close) + 0.3,
      low: Math.min(open, close) - 0.3,
      close,
      volume: 1500 + i * 25,
    };
  });
}

describe('Trading Brain Upgrade (Phases 2–17)', () => {
  it('blocks unsafe zip paths and ingests valid markdown with frontmatter, wiki-links, dedup & privacy', async () => {
    expect(isSafeArchivePath('../../etc/passwd')).toBe(false);
    expect(isSafeArchivePath('/abs/path.md')).toBe(false);
    expect(isSafeArchivePath('C:\\bad.md')).toBe(false);
    expect(isSafeArchivePath('second brain/wiki/concepts/trend.md')).toBe(true);

    const zipBuf = buildTestZip([
      {
        name: 'second brain/wiki/concepts/trend.md',
        content: `---\ntype: concept\nhorizon: trading\ntags: [concept, verified]\n---\n# Trend Following\nPeer-reviewed empirical evidence for [[moving-averages]] and [[dow-theory]].`,
      },
      {
        name: 'second brain/.cache/extracted/video-RAW-UNRELIABLE.txt',
        content: 'Unreliable raw transcript with noisy ASR text that should be excluded from retrieval.',
      },
      {
        name: 'second brain/wiki/concepts/emergency-fund.md',
        content: `---\ntype: concept\nhorizon: personal_finance\n---\nKeep 6 months emergency fund in liquid savings.`,
      },
      {
        name: 'second brain/Trading Journal.md',
        content: 'Private user journal: exited RELIANCE too early due to fear.',
      },
    ]);

    const s1 = await ingestVaultZipBuffer({
      zipBuffer: zipBuf,
      archiveName: 'test-vault.zip',
      tenantId: 't1',
      userId: 'user_A',
    });

    expect(s1.ingestedCount).toBe(4);
    expect(s1.excludedUnreliableCount).toBe(1);
    expect(s1.personalFinanceCount).toBe(1);

    // Duplicate check on second run
    const s2 = await ingestVaultZipBuffer({
      zipBuffer: zipBuf,
      archiveName: 'test-vault.zip',
      tenantId: 't1',
      userId: 'user_A',
    });
    expect(s2.skippedDuplicateCount).toBe(4);

    // Hybrid search excludes unreliable & personal finance, and isolates private journal from user_B
    const hitsA = await hybridVaultSearch({ query: 'trend moving averages', tenantId: 't1', userId: 'user_A' });
    expect(hitsA.length).toBeGreaterThan(0);
    expect(hitsA[0].evidenceTier).toBe('ACADEMIC_VERIFIED');

    const docsB = listVaultDocuments('t1', 'user_B');
    expect(docsB.some(d => d.sourcePath.includes('Trading Journal'))).toBe(false);
  });

  it('compiles vault strategies and isolates options strategies', () => {
    const active = compileVaultStrategies({ includeOptionsIsolated: false });
    const all = compileVaultStrategies({ includeOptionsIsolated: true });
    expect(active.length).toBeGreaterThanOrEqual(15);
    expect(all.some(s => s.optionsIsolated)).toBe(true);
    expect(active.some(s => s.optionsIsolated)).toBe(false);
  });

  it('classifies 8-state regime and abstains on insufficient or synthetic data', async () => {
    const abst = await classifyMarketRegime8('NSE:RELIANCE', '15m'); // test env returns SYNTHETIC
    expect(abst.abstained).toBe(true);
    expect(abst.regime).toBe('UNCERTAIN');

    const trend = await classifyMarketRegime8('NSE:RELIANCE', '15m', { customCandles: makeTrendCandles(80) });
    expect(trend.abstained).toBe(false);
    expect(trend.regime).toBe('BULLISH_TREND');
  });

  it('runs 9-stage screening and returns NO_TRADE on synthetic data, and measures real benchmarks', async () => {
    const noTrade = await runNineStageScreening({ symbol: 'NSE:RELIANCE', timeframe: '15m' });
    expect(noTrade.decision).toBe('NO_TRADE');
    expect(noTrade.executionEligible).toBe(false);

    const bench = await runPerformanceBenchmark(8);
    expect(bench.sampleCount).toBe(8);
    expect(bench.p50Ms).toBeGreaterThanOrEqual(0);
    expect(bench.freeRamMb).toBeGreaterThan(0);
  });
});
