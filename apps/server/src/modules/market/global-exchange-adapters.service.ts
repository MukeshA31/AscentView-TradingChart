import { sharedNseMcpClient, NSE_CMMKT_MCP_URL } from './nse-mcp-client.service';

export type CoverageState = 'UNKNOWN' | 'VERIFIED' | 'UNSUPPORTED' | 'TEMPORARILY_UNAVAILABLE';

export interface NormalizedGlobalInstrument {
  canonicalSymbol: string;
  tradingSymbol: string;
  displayName: string;
  exchange: string;
  country: string;
  currency: string;
  assetClass: 'STOCK' | 'ETF' | 'INDEX' | 'FOREX' | 'CRYPTO' | 'FUTURES' | 'OPTIONS' | 'BOND' | 'COMMODITY';
  instrumentSubtype: string;
  isin?: string | null;
  sector?: string | null;
  industry?: string | null;
  series?: string | null;
  tradingStatus: 'ACTIVE' | 'SUSPENDED' | 'DELISTED' | 'TEST';
  exchangeTimezone: string;
  tickSize: number;
  lotSize: number;
  isTestIssue?: boolean;
  isCallAuction?: boolean;
  providerMappings: Array<{
    provider: string;
    providerSymbol: string;
    isPrimary: boolean;
    usagePolicy: 'RESEARCH' | 'COMMERCIAL' | 'EXECUTION_ELIGIBLE';
  }>;
  initialCoverage?: {
    provider: string;
    quoteStatus: CoverageState;
    dailyHistoryStatus: CoverageState;
    intradayStatus: CoverageState;
    supportedTimeframes: string[];
    delayedOnly: boolean;
    executable: boolean;
  };
  metadata?: Record<string, unknown>;
}

export interface ExchangeDirectoryConfig {
  code: string;
  name: string;
  country: string;
  currency: string;
  timezone: string;
  mic: string;
  marketOpenLocal: string;
  marketCloseLocal: string;
  licensingTier: string;
}

export const GLOBAL_EXCHANGES: ExchangeDirectoryConfig[] = [
  { code: 'NSE', name: 'National Stock Exchange of India', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', mic: 'XNSE', marketOpenLocal: '09:15', marketCloseLocal: '15:30', licensingTier: 'RESEARCH' },
  { code: 'BSE', name: 'Bombay Stock Exchange', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', mic: 'XBOM', marketOpenLocal: '09:15', marketCloseLocal: '15:30', licensingTier: 'RESEARCH' },
  { code: 'NASDAQ', name: 'NASDAQ Stock Market', country: 'US', currency: 'USD', timezone: 'America/New_York', mic: 'XNAS', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'NYSE', name: 'New York Stock Exchange', country: 'US', currency: 'USD', timezone: 'America/New_York', mic: 'XNYS', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'NYSE_AMERICAN', name: 'NYSE American', country: 'US', currency: 'USD', timezone: 'America/New_York', mic: 'XASE', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'NYSE_ARCA', name: 'NYSE Arca', country: 'US', currency: 'USD', timezone: 'America/New_York', mic: 'ARCX', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'BATS', name: 'Cboe BZX Exchange', country: 'US', currency: 'USD', timezone: 'America/New_York', mic: 'BATS', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'BINANCE', name: 'Binance Spot', country: 'GLOBAL', currency: 'USDT', timezone: 'UTC', mic: 'BINA', marketOpenLocal: '00:00', marketCloseLocal: '23:59', licensingTier: 'EXECUTION_ELIGIBLE' },
  { code: 'FX', name: 'Global Forex & Spot Metals', country: 'GLOBAL', currency: 'USD', timezone: 'UTC', mic: 'XXXX', marketOpenLocal: '00:00', marketCloseLocal: '23:59', licensingTier: 'EXECUTION_ELIGIBLE' },
  { code: 'LSE', name: 'London Stock Exchange', country: 'GB', currency: 'GBP', timezone: 'Europe/London', mic: 'XLON', marketOpenLocal: '08:00', marketCloseLocal: '16:30', licensingTier: 'RESEARCH' },
  { code: 'TSX', name: 'Toronto Stock Exchange', country: 'CA', currency: 'CAD', timezone: 'America/Toronto', mic: 'XTSE', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'ASX', name: 'Australian Securities Exchange', country: 'AU', currency: 'AUD', timezone: 'Australia/Sydney', mic: 'XASX', marketOpenLocal: '10:00', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'JPX', name: 'Tokyo Stock Exchange (JPX)', country: 'JP', currency: 'JPY', timezone: 'Asia/Tokyo', mic: 'XTKS', marketOpenLocal: '09:00', marketCloseLocal: '15:00', licensingTier: 'RESEARCH' },
  { code: 'HKEX', name: 'Hong Kong Exchanges', country: 'HK', currency: 'HKD', timezone: 'Asia/Hong_Kong', mic: 'XHKG', marketOpenLocal: '09:30', marketCloseLocal: '16:00', licensingTier: 'RESEARCH' },
  { code: 'EURONEXT', name: 'Euronext Paris', country: 'FR', currency: 'EUR', timezone: 'Europe/Paris', mic: 'XPAR', marketOpenLocal: '09:00', marketCloseLocal: '17:30', licensingTier: 'RESEARCH' },
  { code: 'XETRA', name: 'Deutsche Börse Xetra', country: 'DE', currency: 'EUR', timezone: 'Europe/Berlin', mic: 'XETR', marketOpenLocal: '09:00', marketCloseLocal: '17:30', licensingTier: 'RESEARCH' },
  { code: 'SGX', name: 'Singapore Exchange', country: 'SG', currency: 'SGD', timezone: 'Asia/Singapore', mic: 'XSES', marketOpenLocal: '09:00', marketCloseLocal: '17:00', licensingTier: 'RESEARCH' },
];

export async function fetchNseAllSegmentsAdapter(): Promise<NormalizedGlobalInstrument[]> {
  const bySymbol = new Map<string, NormalizedGlobalInstrument>();

  // 1. Mainboard Equities (A-Z, 0-9 prefix scan)
  const equities = await sharedNseMcpClient.prefixScanEquityUniverse();
  for (const eq of equities) {
    const sym = eq.mcpSymbol;
    bySymbol.set(sym, {
      canonicalSymbol: `NSE:${sym}`,
      tradingSymbol: sym,
      displayName: sym,
      exchange: 'NSE',
      country: 'IN',
      currency: 'INR',
      assetClass: 'STOCK',
      instrumentSubtype: 'EQUITY',
      series: eq.series || 'EQ',
      tradingStatus: 'ACTIVE',
      exchangeTimezone: 'Asia/Kolkata',
      tickSize: 0.05,
      lotSize: 1,
      isCallAuction: false,
      providerMappings: [
        { provider: 'nse-bhavcopy-mcp', providerSymbol: sym, isPrimary: true, usagePolicy: 'RESEARCH' },
        { provider: 'nse-cmmkt-mcp', providerSymbol: sym, isPrimary: false, usagePolicy: 'RESEARCH' },
        { provider: 'yahoo', providerSymbol: `${sym}.NS`, isPrimary: false, usagePolicy: 'RESEARCH' },
      ],
      initialCoverage: {
        provider: 'nse-cmmkt-mcp',
        quoteStatus: eq.ltp > 0 ? 'VERIFIED' : 'UNSUPPORTED',
        dailyHistoryStatus: 'UNKNOWN',
        intradayStatus: 'UNKNOWN',
        supportedTimeframes: ['1D'],
        delayedOnly: true,
        executable: false,
      },
    });
  }

  // 2. SME Equities
  const smeRes = await sharedNseMcpClient.callTool<any>(NSE_CMMKT_MCP_URL, 'cm_get_sme_stocks', { limit: 1000 }).catch(() => null);
  const smeRows = Array.isArray(smeRes?.stocks) ? smeRes.stocks : [];
  for (const item of smeRows) {
    const sym = String(item?.symbol ?? '').trim().toUpperCase();
    if (!sym || bySymbol.has(sym)) continue;
    bySymbol.set(sym, {
      canonicalSymbol: `NSE:${sym}`,
      tradingSymbol: sym,
      displayName: `${sym} (SME)`,
      exchange: 'NSE',
      country: 'IN',
      currency: 'INR',
      assetClass: 'STOCK',
      instrumentSubtype: 'SME',
      series: String(item.series ?? 'SM'),
      tradingStatus: 'ACTIVE',
      exchangeTimezone: 'Asia/Kolkata',
      tickSize: 0.05,
      lotSize: 1,
      providerMappings: [
        { provider: 'nse-cmmkt-mcp', providerSymbol: sym, isPrimary: true, usagePolicy: 'RESEARCH' },
        { provider: 'yahoo', providerSymbol: `${sym}.NS`, isPrimary: false, usagePolicy: 'RESEARCH' },
      ],
    });
  }

  // 3. Bonds (capped to first 1000 from MCP tool; kept as BOND assetClass, never mixed with EQUITY)
  const bondRes = await sharedNseMcpClient.callTool<any>(NSE_CMMKT_MCP_URL, 'cm_get_bond_stocks', { limit: 1000 }).catch(() => null);
  const bondRows = Array.isArray(bondRes?.stocks) ? bondRes.stocks : [];
  for (const item of bondRows) {
    const sym = String(item?.symbol ?? '').trim().toUpperCase();
    if (!sym || bySymbol.has(sym)) continue;
    bySymbol.set(sym, {
      canonicalSymbol: `NSE:${sym}`,
      tradingSymbol: sym,
      displayName: `${sym} (Bond)`,
      exchange: 'NSE',
      country: 'IN',
      currency: 'INR',
      assetClass: 'BOND',
      instrumentSubtype: 'DEBT',
      series: String(item.series ?? 'N0'),
      tradingStatus: 'ACTIVE',
      exchangeTimezone: 'Asia/Kolkata',
      tickSize: 0.01,
      lotSize: 1,
      providerMappings: [{ provider: 'nse-cmmkt-mcp', providerSymbol: sym, isPrimary: true, usagePolicy: 'RESEARCH' }],
    });
  }

  // 4. Call Auction tag (overlap only - do NOT create duplicate securities)
  const caRes = await sharedNseMcpClient.callTool<any>(NSE_CMMKT_MCP_URL, 'cm_get_call_auction_stocks', { limit: 1000 }).catch(() => null);
  const caRows = Array.isArray(caRes?.stocks) ? caRes.stocks : [];
  for (const item of caRows) {
    const sym = String(item?.symbol ?? '').trim().toUpperCase();
    const existing = bySymbol.get(sym);
    if (existing) {
      existing.isCallAuction = true;
    }
  }

  // 5. Core NSE Indices
  const nseIndices: Array<[string, string, string]> = [
    ['NIFTY', 'NIFTY 50 Index', '^NSEI'],
    ['BANKNIFTY', 'NIFTY Bank Index', '^NSEBANK'],
    ['FINNIFTY', 'NIFTY Financial Services', 'NIFTY_FIN_SERVICE.NS'],
    ['INDIAVIX', 'India VIX', '^INDIAVIX'],
  ];
  for (const [sym, name, yahooSym] of nseIndices) {
    if (!bySymbol.has(sym)) {
      bySymbol.set(sym, {
        canonicalSymbol: `NSE:${sym}`,
        tradingSymbol: sym,
        displayName: name,
        exchange: 'NSE',
        country: 'IN',
        currency: 'INR',
        assetClass: 'INDEX',
        instrumentSubtype: 'INDEX',
        tradingStatus: 'ACTIVE',
        exchangeTimezone: 'Asia/Kolkata',
        tickSize: 0.05,
        lotSize: 1,
        providerMappings: [{ provider: 'yahoo', providerSymbol: yahooSym, isPrimary: true, usagePolicy: 'RESEARCH' }],
      });
    }
  }

  return Array.from(bySymbol.values());
}

export function parseNasdaqListedText(raw: string): NormalizedGlobalInstrument[] {
  const lines = raw.split(/\r?\n/);
  const out: NormalizedGlobalInstrument[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('File Creation Time')) continue;
    const cols = line.split('|');
    if (cols.length < 7) continue;
    const sym = cols[0].trim().toUpperCase();
    const name = cols[1].trim();
    const testIssue = cols[3].trim() === 'Y';
    const roundLot = Number(cols[5]) || 1;
    const isEtf = cols[6].trim() === 'Y';
    if (!sym || sym.includes('$')) continue;

    out.push({
      canonicalSymbol: `NASDAQ:${sym}`,
      tradingSymbol: sym,
      displayName: name || sym,
      exchange: 'NASDAQ',
      country: 'US',
      currency: 'USD',
      assetClass: isEtf ? 'ETF' : 'STOCK',
      instrumentSubtype: isEtf ? 'ETF' : 'COMMON',
      tradingStatus: testIssue ? 'TEST' : 'ACTIVE',
      exchangeTimezone: 'America/New_York',
      tickSize: 0.01,
      lotSize: roundLot,
      isTestIssue: testIssue,
      providerMappings: [{ provider: 'yahoo', providerSymbol: sym.replace(/\./g, '-'), isPrimary: true, usagePolicy: 'RESEARCH' }],
    });
  }
  return out;
}

export function parseOtherListedText(raw: string): NormalizedGlobalInstrument[] {
  const exMap: Record<string, string> = { N: 'NYSE', A: 'NYSE_AMERICAN', P: 'NYSE_ARCA', Z: 'BATS', V: 'IEX' };
  const lines = raw.split(/\r?\n/);
  const out: NormalizedGlobalInstrument[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('File Creation Time')) continue;
    const cols = line.split('|');
    if (cols.length < 7) continue;
    const sym = cols[0].trim().toUpperCase();
    const name = cols[1].trim();
    const exchange = exMap[cols[2].trim()] || 'NYSE';
    const isEtf = cols[4].trim() === 'Y';
    const roundLot = Number(cols[5]) || 1;
    const testIssue = cols[6].trim() === 'Y';
    if (!sym || sym.includes('$')) continue;

    out.push({
      canonicalSymbol: `${exchange}:${sym}`,
      tradingSymbol: sym,
      displayName: name || sym,
      exchange,
      country: 'US',
      currency: 'USD',
      assetClass: isEtf ? 'ETF' : 'STOCK',
      instrumentSubtype: isEtf ? 'ETF' : 'COMMON',
      tradingStatus: testIssue ? 'TEST' : 'ACTIVE',
      exchangeTimezone: 'America/New_York',
      tickSize: 0.01,
      lotSize: roundLot,
      isTestIssue: testIssue,
      providerMappings: [{ provider: 'yahoo', providerSymbol: sym.replace(/\./g, '-'), isPrimary: true, usagePolicy: 'RESEARCH' }],
    });
  }
  return out;
}

export async function fetchUsNasdaqTraderAdapter(): Promise<NormalizedGlobalInstrument[]> {
  const [nasdaqRes, otherRes] = await Promise.all([
    fetch('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt', { signal: AbortSignal.timeout(20_000) }),
    fetch('https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt', { signal: AbortSignal.timeout(20_000) }),
  ]);
  const [nasdaqTxt, otherTxt] = await Promise.all([nasdaqRes.text(), otherRes.text()]);
  return [...parseNasdaqListedText(nasdaqTxt), ...parseOtherListedText(otherTxt)];
}

export async function fetchBinanceExchangeInfoAdapter(): Promise<NormalizedGlobalInstrument[]> {
  const res = await fetch('https://api.binance.com/api/v3/exchangeInfo', { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Binance exchangeInfo HTTP ${res.status}`);
  const data = (await res.json()) as { symbols?: any[] };
  const symbols = Array.isArray(data?.symbols) ? data.symbols : [];
  const out: NormalizedGlobalInstrument[] = [];

  for (const s of symbols) {
    if (s?.status !== 'TRADING') continue;
    const sym = String(s.symbol || '').toUpperCase();
    const base = String(s.baseAsset || '').toUpperCase();
    const quote = String(s.quoteAsset || '').toUpperCase();
    if (!sym || !base || !quote) continue;
    const priceFilter = (s.filters || []).find((f: any) => f.filterType === 'PRICE_FILTER');
    const lotFilter = (s.filters || []).find((f: any) => f.filterType === 'LOT_SIZE');
    const notionalFilter = (s.filters || []).find((f: any) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL');

    out.push({
      canonicalSymbol: `BINANCE:${sym}`,
      tradingSymbol: sym,
      displayName: `${base}/${quote}`,
      exchange: 'BINANCE',
      country: 'GLOBAL',
      currency: quote,
      assetClass: 'CRYPTO',
      instrumentSubtype: 'SPOT',
      tradingStatus: 'ACTIVE',
      exchangeTimezone: 'UTC',
      tickSize: Number(priceFilter?.tickSize) || 0.01,
      lotSize: Number(lotFilter?.stepSize) || 0.0001,
      providerMappings: [{ provider: 'binance', providerSymbol: sym, isPrimary: true, usagePolicy: 'EXECUTION_ELIGIBLE' }],
      initialCoverage: {
        provider: 'binance',
        quoteStatus: 'VERIFIED',
        dailyHistoryStatus: 'VERIFIED',
        intradayStatus: 'VERIFIED',
        supportedTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D', '1W'],
        delayedOnly: false,
        executable: true,
      },
      metadata: {
        baseAsset: base,
        quoteAsset: quote,
        minQty: Number(lotFilter?.minQty) || 0,
        minNotional: Number(notionalFilter?.minNotional) || 0,
      },
    });
  }
  return out;
}

export async function fetchBseBaselineAdapter(): Promise<NormalizedGlobalInstrument[]> {
  // Core BSE benchmark & flagship listings (kept separate from NSE:<SYM> per Phase 3)
  const coreBse: Array<[string, string, string, string]> = [
    ['500325', 'RELIANCE', 'Reliance Industries Ltd (BSE)', 'INE002A01018'],
    ['532540', 'TCS', 'Tata Consultancy Services Ltd (BSE)', 'INE467B01029'],
    ['500180', 'HDFCBANK', 'HDFC Bank Ltd (BSE)', 'INE040A01034'],
    ['532174', 'ICICIBANK', 'ICICI Bank Ltd (BSE)', 'INE090A01021'],
    ['500209', 'INFY', 'Infosys Ltd (BSE)', 'INE009A01021'],
    ['500112', 'SBIN', 'State Bank of India (BSE)', 'INE062A01020'],
    ['SENSEX', 'SENSEX', 'S&P BSE SENSEX Index', ''],
  ];
  return coreBse.map(([code, sym, name, isin]) => ({
    canonicalSymbol: `BSE:${code}`,
    tradingSymbol: sym,
    displayName: name,
    exchange: 'BSE',
    country: 'IN',
    currency: 'INR',
    assetClass: code === 'SENSEX' ? 'INDEX' : 'STOCK',
    instrumentSubtype: code === 'SENSEX' ? 'INDEX' : 'EQUITY',
    isin: isin || null,
    tradingStatus: 'ACTIVE',
    exchangeTimezone: 'Asia/Kolkata',
    tickSize: 0.05,
    lotSize: 1,
    providerMappings: [
      { provider: 'yahoo', providerSymbol: code === 'SENSEX' ? '^BSESN' : `${sym}.BO`, isPrimary: true, usagePolicy: 'RESEARCH' },
    ],
  }));
}

export async function fetchInternationalBaselineAdapter(exchangeCode: string): Promise<NormalizedGlobalInstrument[]> {
  const presets: Record<string, Array<[string, string, string, string, string]>> = {
    LSE: [['SHEL', 'Shell plc', 'GB', 'GBP', 'SHEL.L'], ['AZN', 'AstraZeneca plc', 'GB', 'GBP', 'AZN.L'], ['HSBA', 'HSBC Holdings plc', 'GB', 'GBP', 'HSBA.L']],
    TSX: [['RY', 'Royal Bank of Canada', 'CA', 'CAD', 'RY.TO'], ['SHOP', 'Shopify Inc.', 'CA', 'CAD', 'SHOP.TO']],
    ASX: [['BHP', 'BHP Group Ltd', 'AU', 'AUD', 'BHP.AX'], ['CBA', 'Commonwealth Bank of Australia', 'AU', 'AUD', 'CBA.AX']],
    JPX: [['7203', 'Toyota Motor Corp', 'JP', 'JPY', '7203.T'], ['6758', 'Sony Group Corp', 'JP', 'JPY', '6758.T']],
    HKEX: [['0700', 'Tencent Holdings Ltd', 'HK', 'HKD', '0700.HK'], ['9988', 'Alibaba Group Holding Ltd', 'HK', 'HKD', '9988.HK']],
    EURONEXT: [['MC', 'LVMH Moët Hennessy', 'FR', 'EUR', 'MC.PA'], ['ASML', 'ASML Holding NV', 'NL', 'EUR', 'ASML.AS']],
    XETRA: [['SAP', 'SAP SE', 'DE', 'EUR', 'SAP.DE'], ['SIE', 'Siemens AG', 'DE', 'EUR', 'SIE.DE']],
    SGX: [['D05', 'DBS Group Holdings', 'SG', 'SGD', 'D05.SI'], ['O39', 'OCBC Bank', 'SG', 'SGD', 'O39.SI']],
  };
  const rows = presets[exchangeCode] || [];
  const exMeta = GLOBAL_EXCHANGES.find(e => e.code === exchangeCode);
  return rows.map(([sym, name, country, currency, yahooSym]) => ({
    canonicalSymbol: `${exchangeCode}:${sym}`,
    tradingSymbol: sym,
    displayName: name,
    exchange: exchangeCode,
    country,
    currency,
    assetClass: 'STOCK',
    instrumentSubtype: 'COMMON',
    tradingStatus: 'ACTIVE',
    exchangeTimezone: exMeta?.timezone || 'UTC',
    tickSize: 0.01,
    lotSize: 1,
    providerMappings: [{ provider: 'yahoo', providerSymbol: yahooSym, isPrimary: true, usagePolicy: 'RESEARCH' }],
  }));
}
