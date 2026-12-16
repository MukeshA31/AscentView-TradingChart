import {
  GLOBAL_EXCHANGES,
  fetchBinanceExchangeInfoAdapter,
  fetchBseBaselineAdapter,
  fetchInternationalBaselineAdapter,
  parseNasdaqListedText,
  parseOtherListedText,
} from './global-exchange-adapters.service';

describe('Global Instrument Registry & Exchange Adapters', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('parseNasdaqListedText parses stocks, ETFs, and flags test issues', () => {
    const sample = [
      'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares',
      'AAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N',
      'QQQ|Invesco QQQ Trust|G|N|N|100|Y|N',
      'ZVZZT|NASDAQ TEST STOCK|G|Y|N|100|N|N',
      'File Creation Time: 1216202600:00|||||||',
    ].join('\n');

    const parsed = parseNasdaqListedText(sample);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      canonicalSymbol: 'NASDAQ:AAPL',
      exchange: 'NASDAQ',
      assetClass: 'STOCK',
      isTestIssue: false,
    });
    expect(parsed[1]).toMatchObject({
      canonicalSymbol: 'NASDAQ:QQQ',
      assetClass: 'ETF',
    });
    expect(parsed[2]).toMatchObject({
      canonicalSymbol: 'NASDAQ:ZVZZT',
      tradingStatus: 'TEST',
      isTestIssue: true,
    });
  });

  test('parseOtherListedText maps NYSE, NYSE_AMERICAN, NYSE_ARCA, and BATS exchanges', () => {
    const sample = [
      'ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol',
      'JPM|JPMorgan Chase & Co.|N|JPM|N|100|N|JPM',
      'SPY|SPDR S&P 500 ETF Trust|P|SPY|Y|100|N|SPY',
    ].join('\n');

    const parsed = parseOtherListedText(sample);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].canonicalSymbol).toBe('NYSE:JPM');
    expect(parsed[1].canonicalSymbol).toBe('NYSE_ARCA:SPY');
    expect(parsed[1].assetClass).toBe('ETF');
  });

  test('fetchBinanceExchangeInfoAdapter filters TRADING pairs and extracts tick/lot/notional', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        symbols: [
          {
            symbol: 'BTCUSDT',
            status: 'TRADING',
            baseAsset: 'BTC',
            quoteAsset: 'USDT',
            filters: [
              { filterType: 'PRICE_FILTER', tickSize: '0.01' },
              { filterType: 'LOT_SIZE', stepSize: '0.00001', minQty: '0.00001' },
              { filterType: 'NOTIONAL', minNotional: '5.0' },
            ],
          },
          {
            symbol: 'OLDPAIR',
            status: 'BREAK',
            baseAsset: 'OLD',
            quoteAsset: 'USDT',
            filters: [],
          },
        ],
      }),
    })) as any;

    const pairs = await fetchBinanceExchangeInfoAdapter();
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      canonicalSymbol: 'BINANCE:BTCUSDT',
      exchange: 'BINANCE',
      assetClass: 'CRYPTO',
      tickSize: 0.01,
      lotSize: 0.00001,
    });
  });

  test('BSE and international adapters preserve separate canonical exchange symbols', async () => {
    const bse = await fetchBseBaselineAdapter();
    expect(bse.find(i => i.canonicalSymbol === 'BSE:500325')).toBeDefined();

    const lse = await fetchInternationalBaselineAdapter('LSE');
    expect(lse.find(i => i.canonicalSymbol === 'LSE:SHEL')).toBeDefined();
    expect(GLOBAL_EXCHANGES.length).toBeGreaterThanOrEqual(15);
  });
});
