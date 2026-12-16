import { StrategyFamilyContract, StrategyFamilyId } from './strategy-v2.types';

export const STRATEGY_FAMILIES_V2: StrategyFamilyContract[] = [
  {
    id: 'SHORT_PREMIUM',
    name: 'Short Premium (Defined-Risk Credit Spreads & Iron Condor)',
    version: '1.0.0',
    category: 'OPTIONS_INCOME',
    executionModel: 'MULTI_LEG_OPTIONS',
    paperTradingEligible: false,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Defined-risk options income structure (Bull Put Spread, Bear Call Spread, or Iron Condor) selecting OTM short strikes by target delta (0.10-0.16) with 30-45 DTE.',
    conceptSummary:
      'Collects net credit on defined-risk vertical spreads or Iron Condors; manages risk via profit-take %, stop-loss multiple of credit, and collateral checks. Requires historical option chains and bid/ask quotes.',
    supportedAssetClasses: ['options'],
    supportedTimeframes: ['1D'],
    requiredCapabilities: ['historicalOptionChains', 'historicalBidAsk', 'historicalImpliedVolatility', 'historicalGreeks'],
    optionalCapabilities: ['tradingCalendars'],
    requiredIndicators: ['Implied Volatility', 'Option Delta', 'Option Bid/Ask'],
    suitableRegime: 'Range-bound or moderate-volatility regimes after elevated IV rank',
    riskProfile: 'Asymmetric negative skew: high frequency of small wins with bounded tail losses at spread width minus credit.',
    entryRulesSummary: [
      'Select nearest expiry inside configured minDte..maxDte (default 30-45 days).',
      'Select short strike closest to targetDelta (0.10-0.16) and long protective leg at +/- spreadWidth.',
      'Reject if bid/ask spread exceeds maxBidAskSpreadPct or collateral exceeds maxPortfolioRiskPct.'
    ],
    exitRulesSummary: [
      'Close early at profitTargetPct (e.g. 50%) of net credit received.',
      'Exit at stopLossMultiplier (e.g. 2.0x) of credit or maxDteExit before expiration.',
      'Settle intrinsic value cleanly at expiration.'
    ],
    rejectionRulesSummary: ['Missing historical option chain (DATA_REQUIRED)', 'Wide bid/ask spread', 'Insufficient collateral'],
    parameters: [
      { key: 'variant', label: 'Spread Variant', type: 'select', defaultValue: 'IRON_CONDOR', options: ['BULL_PUT_SPREAD', 'BEAR_CALL_SPREAD', 'IRON_CONDOR'], description: 'Defined-risk options structure.' },
      { key: 'targetDte', label: 'Target DTE', type: 'number', defaultValue: 35, min: 7, max: 60, step: 1, description: 'Target days to expiration at entry.' },
      { key: 'targetDelta', label: 'Short Strike |Delta|', type: 'number', defaultValue: 0.14, min: 0.05, max: 0.35, step: 0.01, description: 'Target absolute delta for short leg.' },
      { key: 'spreadWidth', label: 'Spread Width', type: 'number', defaultValue: 200, min: 50, max: 2000, step: 50, description: 'Distance between short and long strikes.' },
      { key: 'profitTakePct', label: 'Profit Target (% Credit)', type: 'number', defaultValue: 50, min: 15, max: 95, step: 5, description: 'Close spread when this % of credit is captured.' },
      { key: 'stopLossMultiple', label: 'Stop Loss (x Credit)', type: 'number', defaultValue: 2.0, min: 1.0, max: 5.0, step: 0.25, description: 'Stop loss multiple of received net credit.' },
      { key: 'maxPortfolioRiskPct', label: 'Max Risk (% Equity)', type: 'number', defaultValue: 5, min: 1, max: 25, step: 1, description: 'Maximum collateral allocated per spread.' },
      { key: 'maxBidAskSpreadPct', label: 'Max Bid/Ask %', type: 'number', defaultValue: 18, min: 1, max: 50, step: 1, description: 'Liquidity filter rejecting wide option quotes.' }
    ]
  },
  {
    id: 'WHEEL_INCOME',
    name: 'The Wheel (CSP -> Assignment -> Covered Call)',
    version: '1.0.0',
    category: 'OPTIONS_INCOME',
    executionModel: 'WHEEL_LIFECYCLE',
    paperTradingEligible: false,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Stateful cash-secured put and covered-call income lifecycle tracking cash reservation, assignment share inventory, adjusted cost basis, and buy-and-hold comparison.',
    conceptSummary:
      'Transitions deterministically through CASH_AVAILABLE -> CASH_SECURED_PUT_OPEN -> PUT_ASSIGNED -> SHARES_HELD -> COVERED_CALL_OPEN -> SHARES_CALLED_AWAY -> CYCLE_COMPLETED.',
    supportedAssetClasses: ['options'],
    supportedTimeframes: ['1D'],
    requiredCapabilities: ['historicalOhlcv', 'historicalOptionChains', 'historicalBidAsk', 'historicalGreeks'],
    optionalCapabilities: ['corporateActions'],
    requiredIndicators: ['Put Delta', 'Call Delta', 'Adjusted Cost Basis'],
    suitableRegime: 'Neutral-to-moderately-bullish long-term equity accumulation markets (physically settled equities)',
    riskProfile: 'Carries full downside equity exposure below net put strike minus collected premiums.',
    entryRulesSummary: [
      'When CASH_AVAILABLE: sell cash-secured put with delta near putDelta and sufficient reserved cash.',
      'When SHARES_HELD: sell covered call against exact share lot at max(adjustedCostBasis, callStrike).'
    ],
    exitRulesSummary: [
      'Take early profit at profitTakePct or hold to expiration settlement / assignment / called-away.',
      'Account explicitly for exercise/assignment fees and track buy-and-hold benchmark.'
    ],
    rejectionRulesSummary: ['Missing option chains (DATA_REQUIRED)', 'Cash insufficient for 1 lot assignment', 'Settlement policy incompatible'],
    parameters: [
      { key: 'putDelta', label: 'CSP Target |Delta|', type: 'number', defaultValue: 0.25, min: 0.1, max: 0.45, step: 0.05, description: 'Target delta for Cash-Secured Put.' },
      { key: 'callDelta', label: 'CC Target |Delta|', type: 'number', defaultValue: 0.25, min: 0.1, max: 0.45, step: 0.05, description: 'Target delta for Covered Call.' },
      { key: 'profitTakePct', label: 'Early Close (% Credit)', type: 'number', defaultValue: 50, min: 20, max: 95, step: 5, description: 'Take profit percentage on short options.' },
      { key: 'minPremiumPct', label: 'Min Premium (% Strike)', type: 'number', defaultValue: 0.4, min: 0.05, max: 5, step: 0.05, description: 'Minimum annualized/cycle yield filter.' },
      { key: 'assignmentFee', label: 'Assignment Fee ($)', type: 'number', defaultValue: 5, min: 0, max: 50, step: 1, description: 'Per-assignment/exercise fee.' }
    ]
  },
  {
    id: 'RSI2_MEAN_REVERSION',
    name: 'RSI(2) Short-Term Mean Reversion',
    version: '1.0.0',
    category: 'MEAN_REVERSION',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Connors-style short-term mean reversion buying acute oversold pullbacks inside an established long-term uptrend (Close > SMA 200, RSI(2) < 10) with next-open execution.',
    conceptSummary:
      'Evaluates closed daily/swing candles: enters at next open when Close > SMA(200) and RSI(2) < entryThreshold; exits on RSI(2) > exitThreshold, Close > SMA(5), maxHoldingBars, or optional stop loss.',
    supportedAssetClasses: ['indian', 'crypto'],
    supportedTimeframes: ['1D', '4h'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: ['corporateActions', 'tradingCalendars'],
    requiredIndicators: ['SMA(200)', 'SMA(5)', 'RSI(2)'],
    suitableRegime: 'Bullish primary trend experiencing short-term panic/oversold pullbacks',
    riskProfile: 'Short holding period (1-5 bars); unhedged variants without hard stops carry gap risk.',
    entryRulesSummary: [
      'Signal candle closed with Close > SMA(longSmaPeriod).',
      'RSI(rsiPeriod) strictly below entryRsiThreshold.',
      'Executed cleanly at bar i+1 Open.'
    ],
    exitRulesSummary: [
      'RSI(rsiPeriod) > exitRsiThreshold OR Close > SMA(exitSmaPeriod) (if enabled).',
      'Time stop at maxHoldBars OR protective stopLossPct (if stopEnabled).'
    ],
    rejectionRulesSummary: ['Price below long-term SMA(200) downtrend filter', 'Insufficient warm-up bars (< longSmaPeriod)'],
    parameters: [
      { key: 'longSmaPeriod', label: 'Trend SMA Period', type: 'number', defaultValue: 200, min: 20, max: 250, step: 10, description: 'Long-term uptrend filter.' },
      { key: 'rsiPeriod', label: 'RSI Period', type: 'number', defaultValue: 2, min: 2, max: 14, step: 1, description: 'Short-term RSI lookback.' },
      { key: 'entryRsi', label: 'Entry RSI Threshold', type: 'number', defaultValue: 10, min: 2, max: 35, step: 1, description: 'Enter long below this RSI.' },
      { key: 'exitRsi', label: 'Exit RSI Threshold', type: 'number', defaultValue: 70, min: 45, max: 95, step: 5, description: 'Exit long above this RSI.' },
      { key: 'exitSmaPeriod', label: 'Exit SMA Period', type: 'number', defaultValue: 5, min: 3, max: 20, step: 1, description: 'Alternative close above SMA exit.' },
      { key: 'useSmaExit', label: 'Use Close > SMA Exit', type: 'boolean', defaultValue: true, description: 'Exit when bar closes above short SMA.' },
      { key: 'maxHoldBars', label: 'Max Hold Bars', type: 'number', defaultValue: 5, min: 2, max: 20, step: 1, description: 'Time-based exit.' },
      { key: 'stopLossPct', label: 'Protective Stop (%)', type: 'number', defaultValue: 4.0, min: 0, max: 20, step: 0.5, description: '0 disables hard stop (research only).' }
    ]
  },
  {
    id: 'TIGHT_TARGET_SCALPING',
    name: 'Tight-Target Intraday Scalping (0.3R)',
    version: '1.0.0',
    category: 'SCALPING',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'High-frequency 1m/5m pullback scalp aligned with EMA(20) using tight profit targets (0.3x risk), explicit bid/ask spread, commission, slippage, daily loss stop, and cooldown limits.',
    conceptSummary:
      'Models realistic friction sensitivity so researchers immediately observe how spread + slippage affect high-win-rate / 0.3R payoff scalping and how many wins recover 1 full stop.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['1m', '5m'],
    requiredCapabilities: ['historicalOhlcv', 'historicalIntraday'],
    optionalCapabilities: ['historicalBidAsk', 'historicalTick'],
    requiredIndicators: ['EMA(20)', 'ATR(14)'],
    suitableRegime: 'High-liquidity active trading sessions with tight spreads',
    riskProfile: 'Negative R:R (0.3:1): 1 stop loss erases ~3-4 winning trades before transaction costs.',
    entryRulesSummary: [
      'Trend filter: Close above EMA(emaPeriod) for Long, below for Short.',
      'Pullback bar reverses toward trend with spread <= maxSpreadPts.',
      'Trade count < maxTradesPerSession & cooldown not active.'
    ],
    exitRulesSummary: [
      'Target at entry +/- targetRiskMultiple * stopDistance.',
      'Conservative stop-first ordering on same-candle SL+TP hits.',
      'Max holding bars & daily loss limit circuit breaker.'
    ],
    rejectionRulesSummary: ['Max daily loss reached', 'Post-loss cooldown active', 'Spread filter exceeded'],
    parameters: [
      { key: 'emaPeriod', label: 'Trend EMA Period', type: 'number', defaultValue: 20, min: 5, max: 50, step: 1, description: 'Intraday trend reference.' },
      { key: 'stopAtrMult', label: 'Stop ATR Mult', type: 'number', defaultValue: 1.0, min: 0.3, max: 3.0, step: 0.1, description: 'Initial stop distance in ATRs.' },
      { key: 'targetR', label: 'Target (x Risk)', type: 'number', defaultValue: 0.3, min: 0.15, max: 1.5, step: 0.05, description: 'Tight profit target multiple.' },
      { key: 'maxTradesPerSession', label: 'Max Trades / Day', type: 'number', defaultValue: 8, min: 1, max: 30, step: 1, description: 'Session trade cap.' },
      { key: 'maxHoldBars', label: 'Max Hold Bars', type: 'number', defaultValue: 6, min: 2, max: 30, step: 1, description: 'Time stop for scalps.' },
      { key: 'cooldownLosses', label: 'Cooldown After Losses', type: 'number', defaultValue: 2, min: 1, max: 5, step: 1, description: 'Pause after N consecutive stops.' },
      { key: 'maxDailyLossPct', label: 'Max Daily Loss %', type: 'number', defaultValue: 2.0, min: 0.5, max: 10, step: 0.5, description: 'Halts scalping for session.' }
    ]
  },
  {
    id: 'GRID_MARTINGALE_RESEARCH',
    name: 'Grid & Bounded Averaging Research (Sandbox Only)',
    version: '1.0.0',
    category: 'GRID_RESEARCH',
    executionModel: 'INVENTORY_GRID',
    paperTradingEligible: false,
    liveExecutionAllowed: false,
    sandboxOnly: true,
    description:
      'Strictly bounded inventory research simulator for Fixed Grid, Bounded Averaging Down, and Capped Martingale (multiplier <= 2.0, hard level & capital caps, forced liquidation stress tests).',
    conceptSummary:
      'Reveals true unrealized inventory drawdown, capital exhaustion events, and tail-loss blowup risk under trending markets — live execution is permanently blocked.',
    supportedAssetClasses: ['crypto', 'forex'],
    supportedTimeframes: ['5m', '15m', '1h'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: ['fundingRates'],
    requiredIndicators: ['Grid Levels', 'Inventory Cost Basis', 'Unrealized Drawdown'],
    suitableRegime: 'Range-bound oscillating markets (fails sharply during unidirectional trends)',
    riskProfile: 'EXTREME TAIL RISK: High count of small realized wins can mask catastrophic unrealized inventory drawdowns.',
    entryRulesSummary: [
      'Opens initial base unit at anchor price.',
      'Adds inventory only on gridSpacingPct steps down, strictly bounded by maxLevels, maxPositionUnits & maxCapitalPct.'
    ],
    exitRulesSummary: [
      'Realizes profit when price bounces by gridSpacingPct above tranche entry or average cost.',
      'Triggers emergency forced liquidation if unrealized drawdown breaches emergencyLiquidationPct.'
    ],
    rejectionRulesSummary: ['Max grid levels reached', 'Capital exhausted', 'Emergency liquidation triggered'],
    parameters: [
      { key: 'mode', label: 'Grid Mode', type: 'select', defaultValue: 'FIXED_GRID', options: ['FIXED_GRID', 'BOUNDED_AVERAGING', 'CAPPED_MARTINGALE'], description: 'Size scaling mode (capped).' },
      { key: 'gridSpacingPct', label: 'Grid Step (%)', type: 'number', defaultValue: 1.0, min: 0.25, max: 10, step: 0.25, description: 'Distance between grid levels.' },
      { key: 'maxLevels', label: 'Max Grid Levels', type: 'number', defaultValue: 5, min: 2, max: 12, step: 1, description: 'Strict finite cap on additions.' },
      { key: 'sizeMultiplier', label: 'Size Multiplier (<=2x)', type: 'number', defaultValue: 1.0, min: 1.0, max: 2.0, step: 0.25, description: 'Multiplier per level (hard capped at 2.0x).' },
      { key: 'maxCapitalPct', label: 'Max Capital Alloc %', type: 'number', defaultValue: 50, min: 10, max: 90, step: 5, description: 'Maximum capital committed before exhaustion.' },
      { key: 'emergencyLiquidationPct', label: 'Emergency Liq DD %', type: 'number', defaultValue: 25, min: 5, max: 60, step: 5, description: 'Forced liquidation threshold.' }
    ]
  },
  {
    id: 'PAIRS_STAT_ARB',
    name: 'Pairs Trading & Statistical Arbitrage',
    version: '1.0.0',
    category: 'STAT_ARB',
    executionModel: 'MULTI_INSTRUMENT_PAIRS',
    paperTradingEligible: false,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Dual-instrument market-neutral spread strategy synchronizing Asset A and Asset B timestamps, estimating rolling OLS hedge ratio without future leakage, and trading Z-score mean reversion.',
    conceptSummary:
      'Monitors rolling correlation and spread cointegration proxy; enters simultaneous two-leg long/short spreads when |Z| > entryZ and exits on |Z| < exitZ or breakdown stop |Z| > stopZ.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['15m', '1h', '1D'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: ['borrowingCosts', 'fundingRates'],
    requiredIndicators: ['Rolling Correlation', 'OLS Hedge Ratio', 'Spread Z-Score'],
    suitableRegime: 'Co-moving fundamentally linked assets with stable spread stationarity',
    riskProfile: 'Spread divergence & regime structural break risk; tracks both leg P&L + short borrow fees.',
    entryRulesSummary: [
      'Synchronize closed timestamps of Instrument A & B.',
      'Estimate hedge ratio strictly over trailing lookbackBars (no future leakage).',
      'Require rolling correlation >= minCorrelation and enter when |Z| >= entryZ.'
    ],
    exitRulesSummary: [
      'Exit both legs simultaneously when |Z| <= exitZ (mean reversion).',
      'Stop out if |Z| >= stopZ or correlation breaks below minCorrelation * 0.6.'
    ],
    rejectionRulesSummary: ['Desynchronized series', 'Correlation breakdown', 'Short borrowing unavailable'],
    parameters: [
      { key: 'lookbackBars', label: 'Rolling Lookback', type: 'number', defaultValue: 60, min: 20, max: 200, step: 5, description: 'Rolling hedge ratio & Z-score window.' },
      { key: 'entryZ', label: 'Entry |Z-Score|', type: 'number', defaultValue: 2.0, min: 1.0, max: 3.5, step: 0.1, description: 'Spread divergence threshold.' },
      { key: 'exitZ', label: 'Exit |Z-Score|', type: 'number', defaultValue: 0.5, min: 0.0, max: 1.5, step: 0.1, description: 'Spread reversion exit.' },
      { key: 'stopZ', label: 'Stop |Z-Score|', type: 'number', defaultValue: 3.5, min: 2.5, max: 6.0, step: 0.25, description: 'Divergence stop-loss Z-score.' },
      { key: 'minCorrelation', label: 'Min Correlation', type: 'number', defaultValue: 0.5, min: 0.0, max: 0.95, step: 0.05, description: 'Stability gate for pair trading.' },
      { key: 'borrowFeeBpsPerDay', label: 'Short Borrow (bps/day)', type: 'number', defaultValue: 2, min: 0, max: 50, step: 1, description: 'Daily short-leg borrowing cost.' }
    ]
  },
  {
    id: 'VWAP_BOLLINGER_REVERSION',
    name: 'VWAP & Bollinger Range Reversion',
    version: '1.0.0',
    category: 'MEAN_REVERSION',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Regime-filtered range reversion requiring ADX <= maxAdx, extreme excursion beyond Bollinger Band(20, 2) / VWAP, RSI exhaustion, and closed-candle snapback back inside range.',
    conceptSummary:
      'Avoids catching falling knives in strong trends via ADX regime filter; targets session VWAP or Bollinger middle band and enforces session boundaries.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['5m', '15m'],
    requiredCapabilities: ['historicalOhlcv', 'historicalIntraday'],
    optionalCapabilities: ['historicalTradeAggressor'],
    requiredIndicators: ['Bollinger(20,2)', 'Session VWAP', 'ADX(14)', 'RSI(14)', 'ATR(14)'],
    suitableRegime: 'Low-ADX ranging markets (ADX < 20)',
    riskProfile: 'Balanced risk/reward reverting to mean; invalidates if regime transitions into trend.',
    entryRulesSummary: [
      'ADX(adxPeriod) <= maxAdx (ranging regime).',
      'Previous bar pierced outer Bollinger Band with RSI extreme; current closed bar re-enters inside band.'
    ],
    exitRulesSummary: [
      'Target Session VWAP or Bollinger Middle Band.',
      'Exit immediately if ADX surges above maxAdx + 8 (trend transition) when configured.'
    ],
    rejectionRulesSummary: ['Trending market (ADX > maxAdx)', 'No outer-band excursion + snapback'],
    parameters: [
      { key: 'bbPeriod', label: 'Bollinger Period', type: 'number', defaultValue: 20, min: 10, max: 50, step: 1, description: 'Moving average window.' },
      { key: 'bbStd', label: 'Std Dev Mult', type: 'number', defaultValue: 2.0, min: 1.5, max: 3.0, step: 0.1, description: 'Band width multiplier.' },
      { key: 'maxAdx', label: 'Max ADX (Range)', type: 'number', defaultValue: 22, min: 12, max: 35, step: 1, description: 'Reject entries in strong trends.' },
      { key: 'rsiPeriod', label: 'RSI Period', type: 'number', defaultValue: 14, min: 5, max: 21, step: 1, description: 'Exhaustion oscillator.' },
      { key: 'stopAtrMult', label: 'Stop ATR Mult', type: 'number', defaultValue: 1.5, min: 0.5, max: 4.0, step: 0.25, description: 'Protective stop multiplier.' },
      { key: 'targetMode', label: 'Mean Target', type: 'select', defaultValue: 'VWAP_OR_MID', options: ['VWAP_OR_MID', 'BB_MIDDLE', 'VWAP'], description: 'Mean reversion target reference.' }
    ]
  },
  {
    id: 'LIQUIDITY_SWEEP_OB_REVERSAL',
    name: 'Liquidity Sweep + Order Block Reversal',
    version: '1.0.0',
    category: 'SMC_REVERSAL',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Smart-money structural reversal combining swept buy/sell-side liquidity, level reclaim, displacement impulse, BOS/CHoCH, and valid Order Block retest with strict zero-future swing confirmation.',
    conceptSummary:
      'Never uses unconfirmed future swing pivots; computes structure & zones strictly on closed bars up to index i and targets opposing structural liquidity.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['5m', '15m', '1h'],
    requiredCapabilities: ['historicalOhlcv', 'historicalIntraday'],
    optionalCapabilities: ['historicalOrderBook', 'historicalTradeAggressor'],
    requiredIndicators: ['Market Structure (BOS/CHoCH)', 'Liquidity Sweeps', 'SMC Order Blocks', 'ATR(14)'],
    suitableRegime: 'Stop-hunt reversals around equal highs/lows & key session liquidity pools',
    riskProfile: 'Selective high-R:R reversal setups; requires confirmed reclaim + displacement to filter trend runs.',
    entryRulesSummary: [
      'Equal-low/swing-low swept and reclaimed (Bullish) or swing-high swept & rejected (Bearish).',
      'Confirmed displacement + BOS/CHoCH + eligible unmitigated Order Block zone.'
    ],
    exitRulesSummary: [
      'Stop loss placed strictly beyond sweep extremity + ATR buffer.',
      'Target opposing liquidity / configured minRewardRisk R-multiple.'
    ],
    rejectionRulesSummary: ['Sweep without reclaim', 'No displacement / structural BOS', 'R:R below minimum threshold'],
    parameters: [
      { key: 'minDisplacementAtr', label: 'Min Displacement ATR', type: 'number', defaultValue: 1.1, min: 0.5, max: 3.0, step: 0.1, description: 'Minimum impulse candle size.' },
      { key: 'minRewardRisk', label: 'Min Reward:Risk', type: 'number', defaultValue: 1.8, min: 1.0, max: 5.0, step: 0.2, description: 'Minimum setup R:R.' },
      { key: 'stopBufferAtr', label: 'Stop Buffer ATR', type: 'number', defaultValue: 0.3, min: 0.1, max: 1.5, step: 0.1, description: 'Stop buffer beyond swept extremity.' }
    ]
  },
  {
    id: 'TREND_PULLBACK',
    name: 'EMA / Structure Trend Pullback',
    version: '1.0.0',
    category: 'TREND',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Trend continuation entering controlled pullbacks toward EMA(20)/EMA(50) while aligned with EMA(200) and ADX >= minAdx, rejecting choppy low-ADX regimes.',
    conceptSummary:
      'Combines EMA(20/50/200) alignment, ADX trend strength filter, pullback touch inside EMA band, and confirmation close with optional trailing stop.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['15m', '1h', '4h'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: ['tradingCalendars'],
    requiredIndicators: ['EMA(20)', 'EMA(50)', 'EMA(200)', 'ADX(14)', 'ATR(14)'],
    suitableRegime: 'Ordered trending markets (ADX >= 25)',
    riskProfile: 'Balanced continuation profile (typical 1:2 R:R); avoids sideways chop via ADX threshold.',
    entryRulesSummary: [
      'Long: EMA20 > EMA50, Close > EMA200, ADX >= minAdx.',
      'Previous bar pulled back toward/below EMA20 (without breaking EMA50/200) and signal candle closed bullish.'
    ],
    exitRulesSummary: [
      'Stop behind pullback swing or stopAtrMult * ATR.',
      'Target targetR multiple (default 2.0R) with optional breakeven/trailing step.'
    ],
    rejectionRulesSummary: ['Choppy market (ADX < minAdx)', 'EMAs tangled / unaligned', 'Pullback invalidated EMA200'],
    parameters: [
      { key: 'fastEma', label: 'Fast EMA', type: 'number', defaultValue: 20, min: 8, max: 50, step: 1, description: 'Fast pullback reference.' },
      { key: 'slowEma', label: 'Slow EMA', type: 'number', defaultValue: 50, min: 20, max: 100, step: 5, description: 'Medium trend EMA.' },
      { key: 'longEma', label: 'Macro EMA', type: 'number', defaultValue: 200, min: 50, max: 250, step: 10, description: 'Primary trend bias EMA.' },
      { key: 'minAdx', label: 'Min ADX Trend', type: 'number', defaultValue: 22, min: 15, max: 40, step: 1, description: 'Chop rejection filter.' },
      { key: 'stopAtrMult', label: 'Stop ATR Mult', type: 'number', defaultValue: 1.5, min: 0.5, max: 4.0, step: 0.25, description: 'Stop distance in ATR.' },
      { key: 'targetR', label: 'Target R-Multiple', type: 'number', defaultValue: 2.0, min: 1.0, max: 5.0, step: 0.25, description: 'Reward-to-risk ratio.' }
    ]
  },
  {
    id: 'BREAKOUT_TREND_FOLLOWING',
    name: 'Breakout & Trend Following (12-Variant Engine)',
    version: '1.0.0',
    category: 'BREAKOUT',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description:
      'Reuses the 12-strategy Breakout Intelligence Engine (ORB 5m/15m/30m/60m, Prev Day H/L, N-Day, Bull/Bear Flag, Vol Compression, Consolidation, OB Retest, VWAP Reclaim, Failed Breakout Reversal).',
    conceptSummary:
      'Strictly preserves closed-candle breakout rules, distinguishes failed-breakout reversals from trend continuations, and targets 1:3 R:R structure extensions.',
    supportedAssetClasses: ['indian', 'crypto', 'forex'],
    supportedTimeframes: ['5m', '15m', '1h', '4h'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: ['historicalTradeAggressor', 'tradingCalendars'],
    requiredIndicators: ['12 Breakout Detectors', 'ATR(14)', 'RVOL', 'Opening Range / Donchian'],
    suitableRegime: 'Volatility compression expansions & session range breakouts',
    riskProfile: 'Positive skew (3R targets) with lower win rate during choppy consolidations.',
    entryRulesSummary: [
      'Evaluates selected variant strictly on closed bars up to bar i using breakout-strategies.ts.',
      'Optional RVOL >= rvolThreshold confirmation where traded volume exists.'
    ],
    exitRulesSummary: [
      'Structure-based stop loss and targetR extension (default 3.0R) or breakout detector Target1.'
    ],
    rejectionRulesSummary: ['Wick-only fakeout without candle close', 'Insufficient RVOL when volume available'],
    parameters: [
      {
        key: 'variant',
        label: 'Breakout Variant',
        type: 'select',
        defaultValue: 'N_DAY_BREAKOUT',
        options: [
          'ORB_5M',
          'ORB_15M',
          'ORB_30M',
          'ORB_60M',
          'PREV_DAY_HL',
          'N_DAY_BREAKOUT',
          'BULL_BEAR_FLAG',
          'VOLATILITY_COMPRESSION',
          'CONSOLIDATION_RANGE',
          'ORDER_BLOCK_RETEST',
          'VWAP_RECLAIM',
          'FAILED_BREAKOUT_REVERSAL'
        ],
        description: 'Select any of the 12 Breakout Intelligence detectors.'
      },
      { key: 'rvolThreshold', label: 'Min RVOL', type: 'number', defaultValue: 1.2, min: 0.5, max: 3.0, step: 0.1, description: 'Minimum relative volume when available.' },
      { key: 'targetR', label: 'Target R-Multiple', type: 'number', defaultValue: 3.0, min: 1.2, max: 6.0, step: 0.25, description: 'Trend-following reward target.' }
    ]
  }
];

export function getStrategyFamilyContract(id: StrategyFamilyId | string): StrategyFamilyContract | undefined {
  return STRATEGY_FAMILIES_V2.find(s => s.id === id);
}
