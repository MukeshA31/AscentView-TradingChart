export interface StrategyGuideEntry {
  id: string;
  title: string;
  summary: string;
  bullishRule: string;
  bearishRule: string;
  suitable: string;
  unsuitable: string;
  invalidation: string;
  falseSignals: string;
}

export const STRATEGY_GUIDE_ENTRIES: StrategyGuideEntry[] = [
  {
    id: 'ORB_5M',
    title: 'Opening Range Breakout (5m)',
    summary: 'Captures early momentum when price closes outside the initial 5-minute opening range.',
    bullishRule: 'Closed candle > Opening Range High with RVOL >= 1.2x.',
    bearishRule: 'Closed candle < Opening Range Low with RVOL >= 1.2x.',
    suitable: 'High-volume trending opens and gap-and-go sessions.',
    unsuitable: 'Wide opening ranges (> 2x ATR) or low-volume holiday sessions.',
    invalidation: 'Close back inside Opening Range Midpoint.',
    falseSignals: 'Wick spikes above/below the range without a candle close.'
  },
  {
    id: 'ORB_15M',
    title: 'Opening Range Breakout (15m)',
    summary: 'Classic institutional ORB waiting for the first 15 minutes of price discovery to complete.',
    bullishRule: 'Closed candle > 15m OR High + volume confirmation.',
    bearishRule: 'Closed candle < 15m OR Low + volume confirmation.',
    suitable: 'Balanced intraday trends with clear VWAP alignment.',
    unsuitable: 'Choppy inside-day sessions with overlapping candles.',
    invalidation: 'Close below OR Midpoint (bullish) or above OR Midpoint (bearish).',
    falseSignals: 'News-driven whipsaws during the first 15 minutes.'
  },
  {
    id: 'ORB_30M',
    title: 'Opening Range Breakout (30m)',
    summary: 'Slower ORB filtering out early open noise by establishing a 30-minute range.',
    bullishRule: 'Closed candle > 30m OR High.',
    bearishRule: 'Closed candle < 30m OR Low.',
    suitable: 'Steady directional sessions after initial open volatility settles.',
    unsuitable: 'Late-afternoon low-volatility drift.',
    invalidation: 'Return inside the 30m OR midpoint.',
    falseSignals: 'Midday low-volume breakouts without RVOL expansion.'
  },
  {
    id: 'ORB_60M',
    title: 'Opening Range Breakout (60m)',
    summary: 'First-hour range breakout often aligning with higher-timeframe institutional flows.',
    bullishRule: 'Closed candle > 60m OR High.',
    bearishRule: 'Closed candle < 60m OR Low.',
    suitable: 'Strong trend days and post-consolidation afternoon breakouts.',
    unsuitable: 'Range-bound markets after a huge first-hour move.',
    invalidation: 'Close back through the 60m OR midpoint.',
    falseSignals: 'End-of-day profit-taking reversals.'
  },
  {
    id: 'PREV_DAY_HL',
    title: 'Previous Day High / Low Breakout',
    summary: 'Trades acceptance beyond the prior completed session high or low.',
    bullishRule: 'Closed candle > Previous Session High.',
    bearishRule: 'Closed candle < Previous Session Low.',
    suitable: 'Multi-day momentum continuations.',
    unsuitable: 'Exhausted gaps far above prior day range.',
    invalidation: 'Failure to hold above PDH / below PDL by >= 1.2x ATR.',
    falseSignals: 'Liquidity sweeps just above PDH that close back inside.'
  },
  {
    id: 'N_DAY_BREAKOUT',
    title: 'N-Day Closing Breakout (20D)',
    summary: 'Detects closing-price breakouts above/below the 20-bar closing high or low.',
    bullishRule: 'Closed candle > 20-bar highest close.',
    bearishRule: 'Closed candle < 20-bar lowest close.',
    suitable: 'Swing breakouts from multi-session bases.',
    unsuitable: 'Mean-reverting sideways regimes.',
    invalidation: 'Close back inside the broken 20-bar level -/+ 1.2x ATR.',
    falseSignals: 'Intraday spikes that fail to close beyond the N-day level.'
  },
  {
    id: 'BULL_BEAR_FLAG',
    title: 'Bull / Bear Flag Breakout',
    summary: 'Detects a strong impulse flagpole (>= 0.4%) followed by tight consolidation and breakout.',
    bullishRule: 'Bullish flagpole >= +0.4% + tight flag + close > Flag High.',
    bearishRule: 'Bearish flagpole <= -0.4% + tight flag + close < Flag Low.',
    suitable: 'Clean trending markets with orderly pullbacks.',
    unsuitable: 'Deep retracements (> 61.8% of flagpole) or erratic chop.',
    invalidation: 'Close beyond the opposite boundary of the flag.',
    falseSignals: 'Weak flagpole with declining volume on the breakout.'
  },
  {
    id: 'VOLATILITY_COMPRESSION',
    title: 'Volatility Compression Breakout',
    summary: 'Identifies ATR contraction (< 0.9x baseline) followed by range expansion.',
    bullishRule: 'ATR contraction + closed candle > Compression Box High.',
    bearishRule: 'ATR contraction + closed candle < Compression Box Low.',
    suitable: 'Pre-breakout squeezes before directional expansion.',
    unsuitable: 'Already expanded high-ATR environments.',
    invalidation: 'Close back through the opposite side of the compression box.',
    falseSignals: 'Head-fake expansion before real direction.'
  },
  {
    id: 'CONSOLIDATION_RANGE',
    title: 'Consolidation Range Breakout',
    summary: 'Detects horizontal box highs/lows and confirmed range exits.',
    bullishRule: 'Close > Consolidation High with volume support.',
    bearishRule: 'Close < Consolidation Low with volume support.',
    suitable: 'Multi-touch horizontal support/resistance boxes.',
    unsuitable: 'Choppy diagonal channels.',
    invalidation: 'Return inside the consolidation box.',
    falseSignals: 'Low-volume pokes outside the box.'
  },
  {
    id: 'ORDER_BLOCK_RETEST',
    title: 'Order Block Breakout & Retest',
    summary: 'Combines displacement Order Blocks with pullback retest acceptance.',
    bullishRule: 'Unmitigated Bullish OB within 1.5% + price holding inside/above zone.',
    bearishRule: 'Unmitigated Bearish OB within 1.5% + price holding inside/below zone.',
    suitable: 'Pullback entries into institutional origin zones.',
    unsuitable: 'Already mitigated zones or late-day 14:30+ retests.',
    invalidation: 'Close beyond OB far edge -/+ 0.5x ATR.',
    falseSignals: 'Zones wider than 2.5x ATR.'
  },
  {
    id: 'VWAP_RECLAIM',
    title: 'VWAP Reclaim & Breakdown',
    summary: 'Tracks institutional acceptance above or below session VWAP.',
    bullishRule: 'Closed candle reclaims and holds above VWAP.',
    bearishRule: 'Closed candle breaks and holds below VWAP.',
    suitable: 'Intraday trend shifts around fair value.',
    unsuitable: 'Flat VWAP in tight sideways chop.',
    invalidation: 'Close back across VWAP +/- 1.0x ATR.',
    falseSignals: 'Repeated VWAP crosses during lunch hour.'
  },
  {
    id: 'FAILED_BREAKOUT_REVERSAL',
    title: 'Failed Breakout Reversal',
    summary: 'Fades liquidity sweeps that wick beyond a prior extreme and close back inside.',
    bullishRule: 'Wick < Prior Low followed by close > Prior Low.',
    bearishRule: 'Wick > Prior High followed by close < Prior High.',
    suitable: 'Range-bound markets and crowded breakout traps.',
    unsuitable: 'Strong high-RVOL trend days.',
    invalidation: 'New close beyond the sweep wick extreme.',
    falseSignals: 'Temporary pause before continuation.'
  }
];
