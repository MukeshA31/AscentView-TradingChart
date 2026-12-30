export type AssetCategory =
  | 'stock'
  | 'fund'
  | 'futures'
  | 'forex'
  | 'crypto'
  | 'index'
  | 'bond'
  | 'options';

export interface INormalizedInstrument {
  id: string;
  symbol: string;
  ticker: string;
  name: string;
  exchange: string;
  exchangeCode: string;
  market: string;
  assetType: AssetCategory;
  currency: string;
  country: string;
  timezone: string;
  session: string;
  status: 'active' | 'suspended' | 'closed';
  basePrice: number;
  providerId: 'biquote' | 'swissquote' | 'yahoo' | 'binance' | 'synthetic';
  providerSymbol: string;
  aliases?: string[];
  underlying?: string;
  expiry?: string;
  strike?: number;
  optionType?: 'CE' | 'PE';
  couponRate?: string;
  maturityDate?: string;
}

export interface InstrumentSearchParams {
  q?: string;
  exchange?: string;
  assetType?: string;
  limit?: number;
  offset?: number;
}

export interface InstrumentSearchResponse {
  items: INormalizedInstrument[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface CategorySummary {
  id: string;
  label: string;
  count: number;
  supported: boolean;
}

function makeInst(
  id: string,
  symbol: string,
  ticker: string,
  name: string,
  exchange: string,
  market: string,
  assetType: AssetCategory,
  currency: string,
  country: string,
  basePrice: number,
  providerId: 'biquote' | 'swissquote' | 'yahoo' | 'binance' | 'synthetic',
  providerSymbol: string,
  extra: Partial<INormalizedInstrument> = {}
): INormalizedInstrument {
  const isIN = country === 'IN';
  const isUS = country === 'US';
  return {
    id,
    symbol,
    ticker,
    name,
    exchange,
    exchangeCode: exchange,
    market,
    assetType,
    currency,
    country,
    timezone: isIN ? 'Asia/Kolkata' : isUS ? 'America/New_York' : 'UTC',
    session: assetType === 'crypto' || assetType === 'forex' ? '24/7' : isIN ? '09:15-15:30' : '09:30-16:00',
    status: 'active',
    basePrice,
    providerId,
    providerSymbol,
    ...extra,
  };
}

export const INSTRUMENT_CATALOG: INormalizedInstrument[] = [
  // --- STOCKS (India NSE & US NASDAQ/NYSE) ---
  makeInst('nse-reliance-eq', 'NSE:RELIANCE', 'RELIANCE', 'Reliance Industries Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1377.40, 'yahoo', 'RELIANCE.NS', { aliases: ['RIL', 'Reliance Inds'] }),
  makeInst('nse-tcs-eq', 'NSE:TCS', 'TCS', 'Tata Consultancy Services Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 2590.70, 'yahoo', 'TCS.NS', { aliases: ['Tata Consultancy'] }),
  makeInst('nse-infy-eq', 'NSE:INFY', 'INFY', 'Infosys Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1165.90, 'yahoo', 'INFY.NS'),
  makeInst('nse-hdfcbank-eq', 'NSE:HDFCBANK', 'HDFCBANK', 'HDFC Bank Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 870.35, 'yahoo', 'HDFCBANK.NS'),
  makeInst('nse-icicibank-eq', 'NSE:ICICIBANK', 'ICICIBANK', 'ICICI Bank Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1264.50, 'yahoo', 'ICICIBANK.NS'),
  makeInst('nse-sbin-eq', 'NSE:SBIN', 'SBIN', 'State Bank of India', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 825.40, 'yahoo', 'SBIN.NS'),
  makeInst('nse-bhartiartl-eq', 'NSE:BHARTIARTL', 'BHARTIARTL', 'Bharti Airtel Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1640.20, 'yahoo', 'BHARTIARTL.NS', { aliases: ['Airtel'] }),
  makeInst('nse-lt-eq', 'NSE:LT', 'LT', 'Larsen & Toubro Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 3620.00, 'yahoo', 'LT.NS', { aliases: ['Larsen Toubro'] }),
  makeInst('nse-tataelxsi-eq', 'NSE:TATAELXSI', 'TATAELXSI', 'Tata Elxsi Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 3851.70, 'yahoo', 'TATAELXSI.NS'),
  makeInst('nse-tatamotors-eq', 'NSE:TATAMOTORS', 'TATAMOTORS', 'Tata Motors Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 269.40, 'yahoo', 'TMPV.NS'),
  makeInst('nse-axisbank-eq', 'NSE:AXISBANK', 'AXISBANK', 'Axis Bank Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1142.50, 'yahoo', 'AXISBANK.NS'),
  makeInst('nse-kotakbank-eq', 'NSE:KOTAKBANK', 'KOTAKBANK', 'Kotak Mahindra Bank Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1765.00, 'yahoo', 'KOTAKBANK.NS'),
  makeInst('nse-itc-eq', 'NSE:ITC', 'ITC', 'ITC Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 478.20, 'yahoo', 'ITC.NS'),
  makeInst('nse-wipro-eq', 'NSE:WIPRO', 'WIPRO', 'Wipro Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 292.60, 'yahoo', 'WIPRO.NS'),
  makeInst('nse-tatasteel-eq', 'NSE:TATASTEEL', 'TATASTEEL', 'Tata Steel Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 148.30, 'yahoo', 'TATASTEEL.NS'),
  makeInst('nse-adanient-eq', 'NSE:ADANIENT', 'ADANIENT', 'Adani Enterprises Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 2480.00, 'yahoo', 'ADANIENT.NS'),
  makeInst('nse-bajfinance-eq', 'NSE:BAJFINANCE', 'BAJFINANCE', 'Bajaj Finance Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 6890.00, 'yahoo', 'BAJFINANCE.NS'),
  makeInst('nse-maruti-eq', 'NSE:MARUTI', 'MARUTI', 'Maruti Suzuki India Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 11240.00, 'yahoo', 'MARUTI.NS'),
  makeInst('nse-sunpharma-eq', 'NSE:SUNPHARMA', 'SUNPHARMA', 'Sun Pharmaceutical Industries', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 1795.00, 'yahoo', 'SUNPHARMA.NS'),
  makeInst('nse-titan-eq', 'NSE:TITAN', 'TITAN', 'Titan Company Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 3340.00, 'yahoo', 'TITAN.NS'),
  makeInst('nse-asianpaint-eq', 'NSE:ASIANPAINT', 'ASIANPAINT', 'Asian Paints Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 2475.00, 'yahoo', 'ASIANPAINT.NS'),
  makeInst('nse-hal-eq', 'NSE:HAL', 'HAL', 'Hindustan Aeronautics Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 4280.00, 'yahoo', 'HAL.NS'),
  makeInst('nse-bel-eq', 'NSE:BEL', 'BEL', 'Bharat Electronics Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 298.40, 'yahoo', 'BEL.NS'),
  makeInst('nse-trent-eq', 'NSE:TRENT', 'TRENT', 'Trent Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 6680.00, 'yahoo', 'TRENT.NS'),
  makeInst('nse-rpower-eq', 'NSE:RPOWER', 'RPOWER', 'Reliance Power Limited', 'NSE', 'India Equity', 'stock', 'INR', 'IN', 42.15, 'yahoo', 'RPOWER.NS'),
  makeInst('nyse-rs-eq', 'NYSE:RS', 'RS', 'Reliance, Inc.', 'NYSE', 'US Industrial', 'stock', 'USD', 'US', 298.50, 'yahoo', 'RS', { aliases: ['Reliance Steel'] }),
  makeInst('nasdaq-aapl-eq', 'NASDAQ:AAPL', 'AAPL', 'Apple Inc.', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 354.00, 'yahoo', 'AAPL'),
  makeInst('nasdaq-msft-eq', 'NASDAQ:MSFT', 'MSFT', 'Microsoft Corporation', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 425.20, 'yahoo', 'MSFT'),
  makeInst('nasdaq-nvda-eq', 'NASDAQ:NVDA', 'NVDA', 'NVIDIA Corporation', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 138.80, 'yahoo', 'NVDA'),
  makeInst('nasdaq-tsla-eq', 'NASDAQ:TSLA', 'TSLA', 'Tesla, Inc.', 'NASDAQ', 'US Auto/Tech', 'stock', 'USD', 'US', 413.73, 'yahoo', 'TSLA'),
  makeInst('nasdaq-googl-eq', 'NASDAQ:GOOGL', 'GOOGL', 'Alphabet Inc. (Class A)', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 178.50, 'yahoo', 'GOOGL', { aliases: ['Google'] }),
  makeInst('nasdaq-amzn-eq', 'NASDAQ:AMZN', 'AMZN', 'Amazon.com, Inc.', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 212.30, 'yahoo', 'AMZN'),
  makeInst('nasdaq-meta-eq', 'NASDAQ:META', 'META', 'Meta Platforms, Inc.', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 592.40, 'yahoo', 'META', { aliases: ['Facebook'] }),
  makeInst('nasdaq-amd-eq', 'NASDAQ:AMD', 'AMD', 'Advanced Micro Devices, Inc.', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 142.10, 'yahoo', 'AMD'),
  makeInst('nasdaq-nflx-eq', 'NASDAQ:NFLX', 'NFLX', 'Netflix, Inc.', 'NASDAQ', 'US Tech', 'stock', 'USD', 'US', 885.00, 'yahoo', 'NFLX'),

  // --- INDICES ---
  makeInst('nse-nifty-idx', 'NSE:NIFTY', 'NIFTY 50', 'NIFTY 50 Benchmark Index', 'NSE', 'India Benchmark', 'index', 'INR', 'IN', 25987.00, 'yahoo', '^NSEI', { aliases: ['NIFTY50', 'CNX NIFTY', 'NSEI'] }),
  makeInst('nse-banknifty-idx', 'NSE:BANKNIFTY', 'BANKNIFTY', 'NIFTY Bank Sectoral Index', 'NSE', 'India Benchmark', 'index', 'INR', 'IN', 64279.80, 'yahoo', '^NSEBANK', { aliases: ['NIFTY BANK', 'NSEBANK'] }),
  makeInst('nse-finnifty-idx', 'NSE:FINNIFTY', 'FINNIFTY', 'NIFTY Financial Services Index', 'NSE', 'India Benchmark', 'index', 'INR', 'IN', 24180.00, 'yahoo', 'NIFTY_FIN_SERVICE.NS', { aliases: ['NIFTY FIN', 'FIN NIFTY'] }),
  makeInst('nse-midcpnifty-idx', 'NSE:MIDCPNIFTY', 'MIDCPNIFTY', 'NIFTY Midcap Select Index', 'NSE', 'India Benchmark', 'index', 'INR', 'IN', 12840.00, 'yahoo', 'NIFTY_MID_SELECT.NS', { aliases: ['MIDCAP NIFTY'] }),
  makeInst('nse-niftyit-idx', 'NSE:NIFTYIT', 'NIFTY IT', 'NIFTY Information Technology Index', 'NSE', 'India Sector', 'index', 'INR', 'IN', 42810.00, 'yahoo', '^CNXIT', { aliases: ['CNXIT'] }),
  makeInst('bse-sensex-idx', 'BSE:SENSEX', 'SENSEX', 'S&P BSE SENSEX Index', 'BSE', 'India Benchmark', 'index', 'INR', 'IN', 85120.00, 'yahoo', '^BSESN', { aliases: ['BSE 30', 'BSESN'] }),
  makeInst('index-spx', 'INDEX:SPX', 'SPX', 'S&P 500 Index', 'SP', 'US Benchmark', 'index', 'USD', 'US', 6045.00, 'yahoo', '^GSPC', { aliases: ['SP500', 'GSPC', 'S&P 500'] }),
  makeInst('index-ndx', 'INDEX:NDX', 'NDX', 'Nasdaq-100 Index', 'NASDAQ', 'US Benchmark', 'index', 'USD', 'US', 21080.00, 'yahoo', '^NDX', { aliases: ['NASDAQ 100'] }),
  makeInst('index-dji', 'INDEX:DJI', 'DJI', 'Dow Jones Industrial Average', 'DJ', 'US Benchmark', 'index', 'USD', 'US', 44750.00, 'yahoo', '^DJI', { aliases: ['DOW', 'DOW JONES'] }),

  // --- FUNDS / ETFs ---
  makeInst('nse-niftybees-etf', 'NSE:NIFTYBEES', 'NIFTYBEES', 'Nippon India ETF Nifty 50 BeES', 'NSE', 'India ETF', 'fund', 'INR', 'IN', 284.50, 'yahoo', 'NIFTYBEES.NS'),
  makeInst('nse-bankbees-etf', 'NSE:BANKBEES', 'BANKBEES', 'Nippon India ETF Bank BeES', 'NSE', 'India ETF', 'fund', 'INR', 'IN', 536.20, 'yahoo', 'BANKBEES.NS'),
  makeInst('nyse-spy-etf', 'NYSE:SPY', 'SPY', 'SPDR S&P 500 ETF Trust', 'NYSE', 'US ETF', 'fund', 'USD', 'US', 602.10, 'yahoo', 'SPY'),
  makeInst('nasdaq-qqq-etf', 'NASDAQ:QQQ', 'QQQ', 'Invesco QQQ Trust Series 1', 'NASDAQ', 'US ETF', 'fund', 'USD', 'US', 514.80, 'yahoo', 'QQQ'),
  makeInst('nyse-gld-etf', 'NYSE:GLD', 'GLD', 'SPDR Gold Shares ETF', 'NYSE', 'Commodity ETF', 'fund', 'USD', 'US', 244.60, 'yahoo', 'GLD'),

  // --- FUTURES ---
  makeInst('nse-reliance-fut', 'NSE:RELIANCE_FUT', 'RELIANCE FUT', 'Reliance Industries Near-Month Futures', 'NSE', 'India Derivatives', 'futures', 'INR', 'IN', 1384.20, 'synthetic', 'RELIANCE_FUT', { underlying: 'NSE:RELIANCE', expiry: '2026-12-31', aliases: ['RELIANCE INDS FUTURES'] }),
  makeInst('nse-nifty-fut', 'NSE:NIFTY_FUT', 'NIFTY FUT', 'NIFTY 50 Near-Month Futures', 'NSE', 'India Derivatives', 'futures', 'INR', 'IN', 26085.00, 'synthetic', 'NIFTY_FUT', { underlying: 'NSE:NIFTY', expiry: '2026-12-31', aliases: ['NIFTY FUTURES'] }),
  makeInst('mcx-gold-fut', 'MCX:GOLD', 'GOLD', 'Gold Futures Continuous', 'MCX', 'Commodity Futures', 'futures', 'USD', 'GLOBAL', 3678.00, 'yahoo', 'GC=F', { underlying: 'XAU', expiry: 'CONT', aliases: ['GOLD FUTURES', 'XAU'] }),
  makeInst('mcx-silver-fut', 'MCX:SILVER', 'SILVER', 'Silver Futures Continuous', 'MCX', 'Commodity Futures', 'futures', 'USD', 'GLOBAL', 30.85, 'yahoo', 'SI=F', { underlying: 'XAG', expiry: 'CONT', aliases: ['SILVER FUTURES', 'XAG'] }),
  makeInst('nymex-cl-fut', 'NYMEX:CL', 'CL1!', 'WTI Crude Oil Futures', 'NYMEX', 'Energy Futures', 'futures', 'USD', 'US', 68.75, 'yahoo', 'CL=F', { underlying: 'WTI', expiry: 'CONT', aliases: ['CRUDE OIL', 'USOIL'] }),

  // --- FOREX (Majors, INR Pairs & Precious Metals Spot) ---
  makeInst('fx-xauusd', 'FX:XAUUSD', 'XAUUSD', 'Gold / US Dollar (Spot Gold)', 'FX', 'Forex Metals', 'forex', 'USD', 'GLOBAL', 3655.80, 'biquote', 'XAUUSD', { aliases: ['GOLD', 'XAU/USD', 'GOLD SPOT', 'GOLD FOREX'] }),
  makeInst('fx-xagusd', 'FX:XAGUSD', 'XAGUSD', 'Silver / US Dollar (Spot Silver)', 'FX', 'Forex Metals', 'forex', 'USD', 'GLOBAL', 30.85, 'yahoo', 'SI=F', { aliases: ['SILVER', 'XAG/USD', 'SILVER SPOT'] }),
  makeInst('fx-eurusd', 'FX:EURUSD', 'EURUSD', 'Euro / US Dollar', 'FX', 'Forex Major', 'forex', 'USD', 'GLOBAL', 1.0542, 'yahoo', 'EURUSD=X', { aliases: ['EUR/USD'] }),
  makeInst('fx-gbpusd', 'FX:GBPUSD', 'GBPUSD', 'British Pound / US Dollar', 'FX', 'Forex Major', 'forex', 'USD', 'GLOBAL', 1.2685, 'yahoo', 'GBPUSD=X', { aliases: ['GBP/USD', 'CABLE'] }),
  makeInst('fx-usdjpy', 'FX:USDJPY', 'USDJPY', 'US Dollar / Japanese Yen', 'FX', 'Forex Major', 'forex', 'JPY', 'GLOBAL', 150.25, 'yahoo', 'JPY=X', { aliases: ['USD/JPY'] }),
  makeInst('fx-usdinr', 'FX:USDINR', 'USDINR', 'US Dollar / Indian Rupee', 'FX', 'Forex INR', 'forex', 'INR', 'IN', 84.62, 'yahoo', 'INR=X', { aliases: ['USD/INR'] }),
  makeInst('fx-eurinr', 'FX:EURINR', 'EURINR', 'Euro / Indian Rupee', 'FX', 'Forex INR', 'forex', 'INR', 'IN', 89.20, 'yahoo', 'EURINR=X', { aliases: ['EUR/INR'] }),
  makeInst('fx-gbpinr', 'FX:GBPINR', 'GBPINR', 'British Pound / Indian Rupee', 'FX', 'Forex INR', 'forex', 'INR', 'IN', 107.35, 'yahoo', 'GBPINR=X', { aliases: ['GBP/INR'] }),
  makeInst('fx-audusd', 'FX:AUDUSD', 'AUDUSD', 'Australian Dollar / US Dollar', 'FX', 'Forex Major', 'forex', 'USD', 'GLOBAL', 0.6512, 'yahoo', 'AUDUSD=X', { aliases: ['AUD/USD'] }),
  makeInst('fx-usdcad', 'FX:USDCAD', 'USDCAD', 'US Dollar / Canadian Dollar', 'FX', 'Forex Major', 'forex', 'CAD', 'GLOBAL', 1.4025, 'yahoo', 'USDCAD=X', { aliases: ['USD/CAD'] }),
  makeInst('fx-usdchf', 'FX:USDCHF', 'USDCHF', 'US Dollar / Swiss Franc', 'FX', 'Forex Major', 'forex', 'CHF', 'GLOBAL', 0.8845, 'yahoo', 'USDCHF=X', { aliases: ['USD/CHF'] }),
  makeInst('fx-nzdusd', 'FX:NZDUSD', 'NZDUSD', 'New Zealand Dollar / US Dollar', 'FX', 'Forex Major', 'forex', 'USD', 'GLOBAL', 0.5910, 'yahoo', 'NZDUSD=X', { aliases: ['NZD/USD'] }),
  makeInst('fx-eurgbp', 'FX:EURGBP', 'EURGBP', 'Euro / British Pound', 'FX', 'Forex Cross', 'forex', 'GBP', 'GLOBAL', 0.8310, 'yahoo', 'EURGBP=X', { aliases: ['EUR/GBP'] }),
  makeInst('fx-eurjpy', 'FX:EURJPY', 'EURJPY', 'Euro / Japanese Yen', 'FX', 'Forex Cross', 'forex', 'JPY', 'GLOBAL', 158.40, 'yahoo', 'EURJPY=X', { aliases: ['EUR/JPY'] }),
  makeInst('fx-gbpjpy', 'FX:GBPJPY', 'GBPJPY', 'British Pound / Japanese Yen', 'FX', 'Forex Cross', 'forex', 'JPY', 'GLOBAL', 190.60, 'yahoo', 'GBPJPY=X', { aliases: ['GBP/JPY'] }),

  // --- CRYPTO ---
  makeInst('btc-usd', 'BTCUSD', 'BTCUSD', 'Bitcoin / US Dollar', 'CRYPTO', 'Crypto Spot', 'crypto', 'USD', 'GLOBAL', 0, 'yahoo', 'BTC-USD'),
  makeInst('binance-btcusdt', 'BINANCE:BTCUSDT', 'BTCUSDT', 'Bitcoin / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 60551.21, 'binance', 'BTCUSDT', { aliases: ['BTC', 'Bitcoin'] }),
  makeInst('binance-ethusdt', 'BINANCE:ETHUSDT', 'ETHUSDT', 'Ethereum / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 1701.57, 'binance', 'ETHUSDT', { aliases: ['ETH', 'Ethereum'] }),
  makeInst('binance-solusdt', 'BINANCE:SOLUSDT', 'SOLUSDT', 'Solana / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 215.50, 'binance', 'SOLUSDT', { aliases: ['SOL', 'Solana'] }),
  makeInst('binance-bnbusdt', 'BINANCE:BNBUSDT', 'BNBUSDT', 'BNB / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 642.10, 'binance', 'BNBUSDT', { aliases: ['BNB'] }),
  makeInst('binance-xrpusdt', 'BINANCE:XRPUSDT', 'XRPUSDT', 'XRP / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 2.38, 'binance', 'XRPUSDT', { aliases: ['XRP', 'Ripple'] }),
  makeInst('binance-adausdt', 'BINANCE:ADAUSDT', 'ADAUSDT', 'Cardano / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 0.98, 'binance', 'ADAUSDT', { aliases: ['ADA', 'Cardano'] }),
  makeInst('binance-dogeusdt', 'BINANCE:DOGEUSDT', 'DOGEUSDT', 'Dogecoin / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 0.39, 'binance', 'DOGEUSDT', { aliases: ['DOGE', 'Dogecoin'] }),
  makeInst('binance-avaxusdt', 'BINANCE:AVAXUSDT', 'AVAXUSDT', 'Avalanche / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 42.50, 'binance', 'AVAXUSDT', { aliases: ['AVAX', 'Avalanche'] }),
  makeInst('binance-dotusdt', 'BINANCE:DOTUSDT', 'DOTUSDT', 'Polkadot / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 8.45, 'binance', 'DOTUSDT', { aliases: ['DOT', 'Polkadot'] }),
  makeInst('binance-linkusdt', 'BINANCE:LINKUSDT', 'LINKUSDT', 'Chainlink / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 18.70, 'binance', 'LINKUSDT', { aliases: ['LINK', 'Chainlink'] }),
  makeInst('binance-tonusdt', 'BINANCE:TONUSDT', 'TONUSDT', 'Toncoin / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 6.15, 'binance', 'TONUSDT', { aliases: ['TON', 'Toncoin'] }),
  makeInst('binance-suiusdt', 'BINANCE:SUIUSDT', 'SUIUSDT', 'Sui / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 3.45, 'binance', 'SUIUSDT', { aliases: ['SUI'] }),
  makeInst('binance-ltcusdt', 'BINANCE:LTCUSDT', 'LTCUSDT', 'Litecoin / TetherUS', 'BINANCE', 'Crypto Spot', 'crypto', 'USDT', 'GLOBAL', 112.40, 'binance', 'LTCUSDT', { aliases: ['LTC', 'Litecoin'] }),

  // --- BONDS ---
  makeInst('govt-in10y-bond', 'GOVT:IN10Y', 'IN10Y', 'India 10-Year Government Bond Yield', 'CCIL', 'Sovereign Bond', 'bond', 'INR', 'IN', 6.78, 'synthetic', 'IN10Y', { couponRate: '6.79%', maturityDate: '2034-10-07' }),
  makeInst('govt-us10y-bond', 'GOVT:US10Y', 'US10Y', 'US 10-Year Treasury Yield', 'ICE', 'Sovereign Bond', 'bond', 'USD', 'US', 4.21, 'yahoo', '^TNX', { couponRate: '4.25%', maturityDate: '2034-11-15', aliases: ['TNX', '10Y Treasury'] }),

  // --- OPTIONS ---
  makeInst('nse-reliance-1400ce', 'NSE:RELIANCE_1400CE', 'RELIANCE 1400 CE', 'Reliance Industries Call Option 1400', 'NSE', 'India Options', 'options', 'INR', 'IN', 34.50, 'synthetic', 'RELIANCE_1400CE', { underlying: 'NSE:RELIANCE', expiry: '2026-12-31', strike: 1400, optionType: 'CE' }),
  makeInst('nse-nifty-26000ce', 'NSE:NIFTY_26000CE', 'NIFTY 26000 CE', 'NIFTY 50 Call Option 26000', 'NSE', 'India Options', 'options', 'INR', 'IN', 182.00, 'synthetic', 'NIFTY_26000CE', { underlying: 'NSE:NIFTY', expiry: '2026-12-31', strike: 26000, optionType: 'CE' }),
  makeInst('nse-nifty-25800pe', 'NSE:NIFTY_25800PE', 'NIFTY 25800 PE', 'NIFTY 50 Put Option 25800', 'NSE', 'India Options', 'options', 'INR', 'IN', 148.50, 'synthetic', 'NIFTY_25800PE', { underlying: 'NSE:NIFTY', expiry: '2026-12-31', strike: 25800, optionType: 'PE' }),
];

interface IndexedInstrument {
  inst: INormalizedInstrument;
  symbolLower: string;
  tickerLower: string;
  nameLower: string;
  exchangeLower: string;
  marketLower: string;
  aliasesLower: string[];
  underlyingLower: string;
}

const SEARCH_INDEX: IndexedInstrument[] = (() => {
  const seenIds = new Set<string>();
  const indexed: IndexedInstrument[] = [];
  for (const inst of INSTRUMENT_CATALOG) {
    if (seenIds.has(inst.id)) continue;
    seenIds.add(inst.id);
    indexed.push({
      inst,
      symbolLower: inst.symbol.toLowerCase(),
      tickerLower: inst.ticker.toLowerCase(),
      nameLower: inst.name.toLowerCase(),
      exchangeLower: inst.exchange.toLowerCase(),
      marketLower: inst.market.toLowerCase(),
      aliasesLower: (inst.aliases || []).map(a => a.toLowerCase()),
      underlyingLower: (inst.underlying || '').toLowerCase(),
    });
  }
  return indexed;
})();

const CATEGORY_LABELS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'stock', label: 'Stocks' },
  { id: 'fund', label: 'Funds' },
  { id: 'futures', label: 'Futures' },
  { id: 'forex', label: 'Forex' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'index', label: 'Indices' },
  { id: 'bond', label: 'Bonds' },
  { id: 'options', label: 'Options' },
];

export function getSupportedCategories(): CategorySummary[] {
  const counts = new Map<string, number>();
  for (const entry of SEARCH_INDEX) {
    counts.set(entry.inst.assetType, (counts.get(entry.inst.assetType) || 0) + 1);
  }
  return CATEGORY_LABELS.map(cat => ({
    id: cat.id,
    label: cat.label,
    count: cat.id === 'all' ? SEARCH_INDEX.length : (counts.get(cat.id) || 0),
    supported: cat.id === 'all' || (counts.get(cat.id) || 0) > 0,
  }));
}

function scoreEntry(entry: IndexedInstrument, q: string): number {
  if (!q) return 10;
  if (entry.tickerLower === q || entry.symbolLower === q) return 100;
  if (entry.aliasesLower.some(a => a === q)) return 90;
  if (entry.tickerLower.startsWith(q)) return 80;
  if (entry.symbolLower.startsWith(q)) return 75;
  if (entry.nameLower.startsWith(q) || entry.aliasesLower.some(a => a.startsWith(q))) return 65;
  if (entry.tickerLower.includes(q) || entry.symbolLower.includes(q)) return 45;
  if (entry.nameLower.includes(q) || entry.aliasesLower.some(a => a.includes(q))) return 30;
  if (entry.underlyingLower.includes(q) || entry.exchangeLower.includes(q) || entry.marketLower.includes(q)) return 15;
  return 0;
}

export function searchInstrumentsIndex(params: InstrumentSearchParams = {}): InstrumentSearchResponse {
  const q = (params.q || '').trim().toLowerCase();
  const exchange = (params.exchange || '').trim().toUpperCase();
  const assetType = (params.assetType || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(100, Number(params.limit) || 50));
  const offset = Math.max(0, Number(params.offset) || 0);

  const scored: { inst: INormalizedInstrument; score: number }[] = [];

  for (const entry of SEARCH_INDEX) {
    if (exchange && exchange !== 'ALL' && entry.inst.exchange.toUpperCase() !== exchange) continue;
    if (assetType && assetType !== 'all' && entry.inst.assetType !== assetType) continue;
    const score = scoreEntry(entry, q);
    if (score > 0) {
      scored.push({ inst: entry.inst, score });
    }
  }

  if (q) {
    scored.sort((a, b) => b.score - a.score || a.inst.ticker.localeCompare(b.inst.ticker));
  }

  const total = scored.length;
  const items = scored.slice(offset, offset + limit).map(s => s.inst);

  return {
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  };
}

export function findInstrumentByIdOrSymbol(idOrSymbol: string): INormalizedInstrument | undefined {
  const target = decodeURIComponent(idOrSymbol || '').trim().toUpperCase();
  if (!target) return undefined;
  return INSTRUMENT_CATALOG.find(
    i => i.id.toUpperCase() === target || i.symbol.toUpperCase() === target || i.ticker.toUpperCase() === target
  );
}
