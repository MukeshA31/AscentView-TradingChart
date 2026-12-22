import { INSTRUMENT_CATALOG } from '../market/instrument.catalog';
import { toFixedNumber } from '../persistence/decimal-math';
import {
  computeNotionalValue,
  computeRequiredMargin,
  computeRiskBasedQuantity,
  roundDownToStep
} from './paper-math.service';
import {
  InstrumentRiskSpec,
  KillSwitchState,
  PaperAccount,
  PaperOrder,
  PaperPosition,
  PositionSizingResult,
  RiskConfig,
  RiskValidationResult,
  TradeProposal
} from './risk.types';

export const DEFAULT_PAPER_RISK_CONFIG: RiskConfig = {
  maxRiskPerTradePct: 0.25,
  maxDailyLossPct: 1.0,
  maxWeeklyLossPct: 2.5,
  maxOpenPortfolioRiskPct: 1.0,
  maxConcurrentPositions: 25,
  maxCorrelatedExposurePct: 2.0,
  maxLeverage: 50,
  maxExposureUsd: 500_000,
  minRiskRewardRatio: 1.5,
  requireStopLoss: false,
  maxSpreadPoints: 50,
  maxSlippageBps: 25,
  maxPriceAgeMs: 60_000,
  allowedSessions: ['ALL'],
  blockNewsEvents: false
};

export const FX_REFERENCE_RATES_TO_USD: Record<string, number> = {
  USD: 1,
  USDT: 1,
  INR: 0.012,       // Fixed fallback: 1 INR = 0.012 USD (~83.33 INR/USD)
  JPY: 1 / 155      // Fixed fallback: 1 JPY = 0.00645 USD (~155 JPY/USD)
};

const INSTRUMENT_SPECS: Record<string, InstrumentRiskSpec> = {
  // ===== 5 FOREX / METALS — MT5 Standard Broker Lots =====
  XAUUSD: {
    instrument: 'XAUUSD',
    displayName: 'Gold Spot / US Dollar',
    assetClass: 'METALS',
    correlationGroup: 'PRECIOUS_METALS',
    contractSize: 100,
    lotSize: 100,
    minQuantity: 0.01,
    maxQuantity: 100,
    quantityStep: 0.01,
    pricePrecision: 3,
    quantityPrecision: 2,
    tickSize: 0.01,
    tickValue: 1,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.02,
    defaultLeverage: 50,
    maxLeverage: 100,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'FIXED_LOTS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY', 'VOLATILITY_ADJUSTED']
  },
  EURUSD: {
    instrument: 'EURUSD',
    displayName: 'Euro / US Dollar',
    assetClass: 'FOREX',
    correlationGroup: 'USD_MAJORS',
    contractSize: 100_000,
    lotSize: 100_000,
    minQuantity: 0.01,
    maxQuantity: 500,
    quantityStep: 0.01,
    pricePrecision: 5,
    quantityPrecision: 2,
    tickSize: 0.0001,
    tickValue: 10,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.02,
    defaultLeverage: 50,
    maxLeverage: 100,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_LOTS', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  GBPUSD: {
    instrument: 'GBPUSD',
    displayName: 'British Pound / US Dollar',
    assetClass: 'FOREX',
    correlationGroup: 'USD_MAJORS',
    contractSize: 100_000,
    lotSize: 100_000,
    minQuantity: 0.01,
    maxQuantity: 500,
    quantityStep: 0.01,
    pricePrecision: 5,
    quantityPrecision: 2,
    tickSize: 0.0001,
    tickValue: 10,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.02,
    defaultLeverage: 50,
    maxLeverage: 100,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_LOTS', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  USDJPY: {
    instrument: 'USDJPY',
    displayName: 'US Dollar / Japanese Yen',
    assetClass: 'FOREX',
    correlationGroup: 'USD_MAJORS',
    contractSize: 100_000,
    lotSize: 100_000,
    minQuantity: 0.01,
    maxQuantity: 500,
    quantityStep: 0.01,
    pricePrecision: 3,
    quantityPrecision: 2,
    tickSize: 0.01,
    tickValue: 1000,
    quoteCurrency: 'JPY',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.JPY,
    marginRate: 0.02,
    defaultLeverage: 50,
    maxLeverage: 100,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_LOTS', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  AUDUSD: {
    instrument: 'AUDUSD',
    displayName: 'Australian Dollar / US Dollar',
    assetClass: 'FOREX',
    correlationGroup: 'USD_MAJORS',
    contractSize: 100_000,
    lotSize: 100_000,
    minQuantity: 0.01,
    maxQuantity: 500,
    quantityStep: 0.01,
    pricePrecision: 5,
    quantityPrecision: 2,
    tickSize: 0.0001,
    tickValue: 10,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.02,
    defaultLeverage: 50,
    maxLeverage: 100,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_LOTS', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  // ===== 5 CRYPTO (USD / USDT) =====
  BTCUSDT: {
    instrument: 'BTCUSDT',
    displayName: 'Bitcoin / TetherUS',
    assetClass: 'CRYPTO',
    correlationGroup: 'CRYPTO_MAJORS',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 0.001,
    maxQuantity: 100,
    quantityStep: 0.001,
    pricePrecision: 2,
    quantityPrecision: 4,
    tickSize: 0.01,
    tickValue: 0.01,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.1,
    defaultLeverage: 10,
    maxLeverage: 20,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  ETHUSDT: {
    instrument: 'ETHUSDT',
    displayName: 'Ethereum / TetherUS',
    assetClass: 'CRYPTO',
    correlationGroup: 'CRYPTO_MAJORS',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 0.01,
    maxQuantity: 1000,
    quantityStep: 0.01,
    pricePrecision: 2,
    quantityPrecision: 3,
    tickSize: 0.01,
    tickValue: 0.01,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.1,
    defaultLeverage: 10,
    maxLeverage: 20,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  SOLUSDT: {
    instrument: 'SOLUSDT',
    displayName: 'Solana / TetherUS',
    assetClass: 'CRYPTO',
    correlationGroup: 'CRYPTO_MAJORS',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 0.01,
    maxQuantity: 10000,
    quantityStep: 0.01,
    pricePrecision: 2,
    quantityPrecision: 2,
    tickSize: 0.01,
    tickValue: 0.01,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.1,
    defaultLeverage: 10,
    maxLeverage: 20,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  BNBUSDT: {
    instrument: 'BNBUSDT',
    displayName: 'BNB / TetherUS',
    assetClass: 'CRYPTO',
    correlationGroup: 'CRYPTO_MAJORS',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 0.01,
    maxQuantity: 5000,
    quantityStep: 0.01,
    pricePrecision: 2,
    quantityPrecision: 2,
    tickSize: 0.01,
    tickValue: 0.01,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.1,
    defaultLeverage: 10,
    maxLeverage: 20,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  XRPUSDT: {
    instrument: 'XRPUSDT',
    displayName: 'Ripple / TetherUS',
    assetClass: 'CRYPTO',
    correlationGroup: 'CRYPTO_MAJORS',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 4,
    quantityPrecision: 0,
    tickSize: 0.0001,
    tickValue: 0.0001,
    quoteCurrency: 'USD',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.USD,
    marginRate: 0.1,
    defaultLeverage: 10,
    maxLeverage: 20,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  // ===== 5 INDIAN EQUITIES (INR) =====
  'NSE:RELIANCE': {
    instrument: 'NSE:RELIANCE',
    displayName: 'Reliance Industries Ltd.',
    assetClass: 'EQUITY',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.INR,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NSE:TCS': {
    instrument: 'NSE:TCS',
    displayName: 'Tata Consultancy Services Ltd.',
    assetClass: 'EQUITY',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.INR,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NSE:INFY': {
    instrument: 'NSE:INFY',
    displayName: 'Infosys Ltd.',
    assetClass: 'EQUITY',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.INR,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NSE:HDFCBANK': {
    instrument: 'NSE:HDFCBANK',
    displayName: 'HDFC Bank Ltd.',
    assetClass: 'EQUITY',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.INR,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NSE:ICICIBANK': {
    instrument: 'NSE:ICICIBANK',
    displayName: 'ICICI Bank Ltd.',
    assetClass: 'EQUITY',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: FX_REFERENCE_RATES_TO_USD.INR,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NSE:NIFTY': {
    instrument: 'NSE:NIFTY',
    displayName: 'NIFTY 50 Index',
    assetClass: 'INDEX',
    correlationGroup: 'INDIA_EQUITY',
    contractSize: 1,
    lotSize: 25,
    minQuantity: 1,
    maxQuantity: 10000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.05,
    tickValue: 0.05,
    quoteCurrency: 'INR',
    fxRateToAccount: 0.012,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'FIXED_CONTRACTS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  },
  'NASDAQ:AAPL': {
    instrument: 'NASDAQ:AAPL',
    displayName: 'Apple Inc.',
    assetClass: 'EQUITY',
    correlationGroup: 'US_TECH',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 10000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: 0.01,
    tickValue: 0.01,
    quoteCurrency: 'USD',
    fxRateToAccount: 1,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  }
};

export function getInstrumentRiskSpec(instrument: string): InstrumentRiskSpec | null {
  const upper = instrument.trim().toUpperCase();
  const clean = upper.replace(/^(FX|BINANCE|CRYPTO):/i, '');
  const exact = INSTRUMENT_SPECS[clean] ?? INSTRUMENT_SPECS[upper];
  if (exact) return exact;

  const cat = INSTRUMENT_CATALOG.find(
    i =>
      i.symbol.toUpperCase() === upper ||
      i.symbol.toUpperCase() === clean ||
      i.ticker.toUpperCase() === upper ||
      i.ticker.toUpperCase() === clean ||
      i.providerSymbol?.toUpperCase() === upper
  );
  if (!cat) return null;

  if (cat.assetType === 'crypto') {
    return {
      instrument: cat.symbol,
      displayName: cat.name,
      assetClass: 'CRYPTO',
      correlationGroup: 'CRYPTO_MAJORS',
      contractSize: 1,
      lotSize: 1,
      minQuantity: 0.001,
      maxQuantity: 10000,
      quantityStep: 0.001,
      pricePrecision: 2,
      quantityPrecision: 3,
      tickSize: 0.01,
      tickValue: 0.01,
      quoteCurrency: 'USD',
      fxRateToAccount: 1,
      marginRate: 0.1,
      defaultLeverage: 10,
      maxLeverage: 20,
      supportedSizingModes: ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
    };
  }
  if (cat.assetType === 'forex') {
    const isJpy = cat.ticker.includes('JPY');
    return {
      instrument: cat.symbol,
      displayName: cat.name,
      assetClass: 'FOREX',
      correlationGroup: 'FX_MAJORS',
      contractSize: 100_000,
      lotSize: 100_000,
      minQuantity: 0.01,
      maxQuantity: 500,
      quantityStep: 0.01,
      pricePrecision: isJpy ? 3 : 5,
      quantityPrecision: 2,
      tickSize: isJpy ? 0.01 : 0.0001,
      tickValue: isJpy ? 1000 : 10,
      quoteCurrency: isJpy ? 'JPY' : 'USD',
      fxRateToAccount: isJpy ? FX_REFERENCE_RATES_TO_USD.JPY : FX_REFERENCE_RATES_TO_USD.USD,
      marginRate: 0.02,
      defaultLeverage: 50,
      maxLeverage: 100,
      supportedSizingModes: ['FIXED_QTY', 'FIXED_LOTS', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
    };
  }
  const isInr = cat.currency === 'INR' || cat.exchangeCode === 'NSE' || cat.exchangeCode === 'BSE';
  const isFutures = cat.assetType === 'futures';
  return {
    instrument: cat.symbol,
    displayName: cat.name,
    assetClass: isFutures ? 'FUTURES' : cat.assetType === 'index' ? 'INDEX' : 'EQUITY',
    correlationGroup: isInr ? 'INDIA_EQUITY' : 'US_EQUITY',
    contractSize: 1,
    lotSize: 1,
    minQuantity: 1,
    maxQuantity: 100_000,
    quantityStep: 1,
    pricePrecision: 2,
    quantityPrecision: 0,
    tickSize: isInr ? 0.05 : 0.01,
    tickValue: isInr ? 0.05 : 0.01,
    quoteCurrency: isInr ? 'INR' : 'USD',
    fxRateToAccount: isInr ? 0.012 : 1,
    marginRate: 0.2,
    defaultLeverage: 5,
    maxLeverage: 10,
    supportedSizingModes: isFutures
      ? ['FIXED_QTY', 'FIXED_CONTRACTS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
      : ['FIXED_QTY', 'FIXED_UNITS', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY']
  };
}

export function computePositionSize(
  account: PaperAccount,
  spec: InstrumentRiskSpec | null,
  proposal: TradeProposal,
  config: RiskConfig,
  feeBps = 5
): PositionSizingResult {
  if (!spec || spec.contractSize <= 0 || spec.tickSize <= 0 || spec.tickValue <= 0 || spec.fxRateToAccount <= 0) {
    return {
      valid: false,
      quantity: 0,
      riskAmount: 0,
      stopDistance: 0,
      notionalValue: 0,
      estimatedMargin: 0,
      leverage: 1,
      estimatedCommission: 0,
      estimatedSpreadCost: 0,
      potentialLoss: 0,
      potentialReward: 0,
      riskRewardRatio: 0,
      rejectionReason: 'Missing instrument contract specification or currency conversion rate'
    };
  }

  const effectiveEntry = proposal.orderType === 'STOP_LIMIT'
    ? (proposal.limitPrice ?? proposal.entryPrice)
    : proposal.entryPrice;

  const hasStopLoss = typeof proposal.stopLoss === 'number' && proposal.stopLoss > 0;
  const hasTakeProfit = typeof proposal.takeProfit === 'number' && proposal.takeProfit > 0;
  const stopDistance = hasStopLoss ? Math.abs(effectiveEntry - proposal.stopLoss!) : 0;

  const isRiskSized =
    proposal.sizingMode === 'FIXED_RISK' ||
    proposal.sizingMode === 'PERCENT_EQUITY' ||
    proposal.sizingMode === 'VOLATILITY_ADJUSTED';

  if (isRiskSized && stopDistance <= 0) {
    return {
      valid: false,
      quantity: 0,
      riskAmount: 0,
      stopDistance: 0,
      notionalValue: 0,
      estimatedMargin: 0,
      leverage: proposal.leverage ?? spec.defaultLeverage,
      estimatedCommission: 0,
      estimatedSpreadCost: 0,
      potentialLoss: 0,
      potentialReward: 0,
      riskRewardRatio: 0,
      rejectionReason: 'Stop-loss distance must be > 0 for risk-based sizing'
    };
  }

  const leverage = Math.min(
    Math.max(1, proposal.leverage ?? spec.defaultLeverage),
    Math.min(spec.maxLeverage, config.maxLeverage)
  );

  let quantity = 0;
  const defaultRiskPct = proposal.riskPctOverride ?? config.maxRiskPerTradePct;

  switch (proposal.sizingMode) {
    case 'FIXED_QTY':
    case 'FIXED_UNITS':
    case 'FIXED_CONTRACTS':
      quantity = proposal.fixedQuantity ?? 0;
      break;
    case 'FIXED_LOTS':
      quantity = (proposal.fixedQuantity ?? 0) * (spec.assetClass === 'FOREX' ? 1 : spec.lotSize);
      break;
    case 'TRADE_VALUE': {
      const targetVal = proposal.tradeValueAmount ?? 0;
      const unitVal = effectiveEntry * spec.contractSize * spec.fxRateToAccount;
      quantity = unitVal > 0 ? targetVal / unitVal : 0;
      break;
    }
    case 'MARGIN_AMOUNT': {
      const targetMargin = proposal.marginAmount ?? 0;
      const unitMargin = (effectiveEntry * spec.contractSize * spec.fxRateToAccount) / leverage;
      quantity = unitMargin > 0 ? targetMargin / unitMargin : 0;
      break;
    }
    case 'FIXED_RISK':
      quantity = computeRiskBasedQuantity({
        riskBudget: proposal.fixedRiskAmount ?? 0,
        entryPrice: effectiveEntry,
        stopLoss: proposal.stopLoss!,
        spec,
        feeBps: 0
      });
      break;
    case 'PERCENT_EQUITY': {
      const targetRisk = account.equity * (defaultRiskPct / 100);
      quantity = computeRiskBasedQuantity({
        riskBudget: targetRisk,
        entryPrice: effectiveEntry,
        stopLoss: proposal.stopLoss!,
        spec,
        feeBps: 0
      });
      break;
    }
    case 'VOLATILITY_ADJUSTED': {
      const targetRisk = account.equity * (defaultRiskPct / 100);
      const volDist = Math.max(stopDistance, (proposal.atr ?? stopDistance) * 1.5);
      const volRiskPerUnit = volDist * spec.contractSize * spec.fxRateToAccount;
      quantity = volRiskPerUnit > 0 ? targetRisk / volRiskPerUnit : 0;
      break;
    }
  }

  quantity = roundDownToStep(quantity, spec.quantityStep, spec.quantityPrecision);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return {
      valid: false,
      quantity: 0,
      riskAmount: 0,
      stopDistance,
      notionalValue: 0,
      estimatedMargin: 0,
      leverage,
      estimatedCommission: 0,
      estimatedSpreadCost: 0,
      potentialLoss: 0,
      potentialReward: 0,
      riskRewardRatio: 0,
      rejectionReason: 'Calculated position quantity is <= 0'
    };
  }

  const notionalValue = computeNotionalValue({
    price: effectiveEntry,
    quantity,
    contractMultiplier: spec.contractSize,
    fxRateToAccount: spec.fxRateToAccount,
    decimals: 6
  });
  const estimatedMargin = computeRequiredMargin(notionalValue, leverage, 6);
  const estimatedCommission = toFixedNumber(notionalValue * (feeBps / 10_000), 4);
  const estimatedSpreadCost = toFixedNumber(
    (proposal.spreadPoints ?? 0) * spec.tickSize * quantity * spec.contractSize * spec.fxRateToAccount,
    4
  );

  const riskPerUnit = stopDistance > 0 ? stopDistance * spec.contractSize * spec.fxRateToAccount : 0;
  const riskAmount = hasStopLoss ? toFixedNumber(quantity * riskPerUnit, 4) : 0;
  const rewardDistance = hasTakeProfit ? Math.abs(proposal.takeProfit! - effectiveEntry) : 0;
  const potentialReward = hasTakeProfit
    ? toFixedNumber(quantity * rewardDistance * spec.contractSize * spec.fxRateToAccount, 4)
    : 0;
  const riskRewardRatio = stopDistance > 0 && rewardDistance > 0 ? toFixedNumber(rewardDistance / stopDistance, 2) : 0;

  return {
    valid: true,
    quantity,
    riskAmount,
    stopDistance: toFixedNumber(stopDistance, spec.pricePrecision),
    notionalValue,
    estimatedMargin,
    leverage,
    estimatedCommission,
    estimatedSpreadCost,
    potentialLoss: riskAmount,
    potentialReward,
    riskRewardRatio
  };
}

export function validateTradeProposal(params: {
  account: PaperAccount;
  proposal: TradeProposal;
  config: RiskConfig;
  openPositions: PaperPosition[];
  pendingOrders: PaperOrder[];
  killSwitch: KillSwitchState;
  nowMs?: number;
  feeBps?: number;
}): RiskValidationResult {
  const { account, proposal, config, openPositions, pendingOrders, killSwitch } = params;
  const now = params.nowMs ?? Date.now();
  const rejectionCodes: string[] = [];
  const reasons: string[] = [];

  const spec = getInstrumentRiskSpec(proposal.instrument);
  const sizing = computePositionSize(account, spec, proposal, config, params.feeBps ?? 5);

  const existingSameSymbol = openPositions.find(p => p.instrument === (spec?.instrument ?? proposal.instrument));
  const isRiskReducing =
    existingSameSymbol &&
    existingSameSymbol.direction !== proposal.direction &&
    sizing.quantity <= existingSameSymbol.quantity;

  if (killSwitch.active && !isRiskReducing) {
    rejectionCodes.push('KILL_SWITCH_ACTIVE');
    reasons.push('Global trading kill switch is active');
  }

  if (!spec) {
    rejectionCodes.push('INSTRUMENT_UNAVAILABLE');
    reasons.push(`Instrument specifications unavailable for ${proposal.instrument}`);
  }

  if (now - proposal.priceTimestamp > config.maxPriceAgeMs) {
    rejectionCodes.push('STALE_PRICE');
    reasons.push(`Market price is stale (${now - proposal.priceTimestamp}ms > ${config.maxPriceAgeMs}ms)`);
  }

  if (!Number.isFinite(proposal.entryPrice) || proposal.entryPrice <= 0) {
    rejectionCodes.push('INVALID_PRICES');
    reasons.push('Entry/trigger price must be positive');
  }

  if (proposal.orderType === 'STOP_LIMIT' && (!proposal.limitPrice || proposal.limitPrice <= 0)) {
    rejectionCodes.push('INVALID_LIMIT_PRICE');
    reasons.push('Stop-limit orders require a positive limit price');
  }

  const hasSl = typeof proposal.stopLoss === 'number' && proposal.stopLoss > 0;
  const hasTp = typeof proposal.takeProfit === 'number' && proposal.takeProfit > 0;

  if (config.requireStopLoss && !hasSl && !isRiskReducing) {
    rejectionCodes.push('STOP_LOSS_REQUIRED');
    reasons.push('Account risk policy requires a Stop Loss on all opening orders');
  }

  const refPrice = proposal.orderType === 'STOP_LIMIT' ? (proposal.limitPrice ?? proposal.entryPrice) : proposal.entryPrice;

  if (proposal.direction === 'LONG') {
    if (hasSl && proposal.stopLoss! >= refPrice) {
      rejectionCodes.push('INVALID_STOP_LOSS');
      reasons.push('LONG stop-loss must be below entry price');
    }
    if (hasTp && proposal.takeProfit! <= refPrice) {
      rejectionCodes.push('INVALID_TAKE_PROFIT');
      reasons.push('LONG take-profit must be above entry price');
    }
  } else {
    if (hasSl && proposal.stopLoss! <= refPrice) {
      rejectionCodes.push('INVALID_STOP_LOSS');
      reasons.push('SHORT stop-loss must be above entry price');
    }
    if (hasTp && proposal.takeProfit! >= refPrice) {
      rejectionCodes.push('INVALID_TAKE_PROFIT');
      reasons.push('SHORT take-profit must be below entry price');
    }
  }

  if (spec && proposal.leverage != null && (proposal.leverage < 1 || proposal.leverage > Math.min(spec.maxLeverage, config.maxLeverage))) {
    rejectionCodes.push('INVALID_LEVERAGE');
    reasons.push(`Leverage ${proposal.leverage}x exceeds permitted max ${Math.min(spec.maxLeverage, config.maxLeverage)}x`);
  }

  if (!sizing.valid) {
    rejectionCodes.push('INVALID_POSITION_SIZE');
    reasons.push(sizing.rejectionReason ?? 'Invalid position sizing');
  } else if (spec) {
    if (sizing.quantity < spec.minQuantity || sizing.quantity > spec.maxQuantity) {
      rejectionCodes.push('QUANTITY_OUT_OF_BOUNDS');
      reasons.push(`Quantity ${sizing.quantity} must be between ${spec.minQuantity} and ${spec.maxQuantity}`);
    }

    if (hasSl && !isRiskReducing) {
      const riskPct = account.equity > 0 ? (sizing.riskAmount / account.equity) * 100 : 100;
      if (riskPct > config.maxRiskPerTradePct + 0.0001) {
        rejectionCodes.push('MAX_RISK_PER_TRADE_EXCEEDED');
        reasons.push(`Trade risk ${riskPct.toFixed(2)}% exceeds max ${config.maxRiskPerTradePct}%`);
      }

      if (hasTp && sizing.riskRewardRatio < config.minRiskRewardRatio) {
        rejectionCodes.push('MIN_RR_NOT_MET');
        reasons.push(`R:R ${sizing.riskRewardRatio} is below minimum ${config.minRiskRewardRatio}`);
      }

      const openRiskTotal = openPositions.reduce((s, p) => s + p.riskAmount, 0) + sizing.riskAmount;
      const openRiskPct = account.equity > 0 ? (openRiskTotal / account.equity) * 100 : 100;
      if (openRiskPct > config.maxOpenPortfolioRiskPct + 0.0001) {
        rejectionCodes.push('MAX_PORTFOLIO_RISK_EXCEEDED');
        reasons.push(`Open portfolio risk ${openRiskPct.toFixed(2)}% exceeds max ${config.maxOpenPortfolioRiskPct}%`);
      }

      const corrRisk =
        openPositions
          .filter(p => p.correlationGroup === spec.correlationGroup)
          .reduce((s, p) => s + p.riskAmount, 0) + sizing.riskAmount;
      const corrPct = account.equity > 0 ? (corrRisk / account.equity) * 100 : 100;
      if (corrPct > config.maxCorrelatedExposurePct + 0.0001) {
        rejectionCodes.push('MAX_CORRELATED_EXPOSURE_EXCEEDED');
        reasons.push(`Correlated group (${spec.correlationGroup}) risk ${corrPct.toFixed(2)}% exceeds max ${config.maxCorrelatedExposurePct}%`);
      }
    }

    if (!isRiskReducing && sizing.estimatedMargin > account.availableMargin) {
      rejectionCodes.push('INSUFFICIENT_MARGIN');
      reasons.push(`Required margin $${sizing.estimatedMargin.toFixed(2)} exceeds available $${account.availableMargin.toFixed(2)}`);
    }
  }

  if (!isRiskReducing && !existingSameSymbol && openPositions.length >= config.maxConcurrentPositions) {
    rejectionCodes.push('MAX_CONCURRENT_POSITIONS');
    reasons.push(`Max concurrent positions (${config.maxConcurrentPositions}) reached`);
  }

  const dailyLossLimitAbs = account.startingCapital * (config.maxDailyLossPct / 100);
  if (!isRiskReducing && account.dailyPnl <= -dailyLossLimitAbs) {
    rejectionCodes.push('DAILY_LOSS_LOCKOUT');
    reasons.push(`Daily loss limit (${config.maxDailyLossPct}%) reached`);
  }

  const weeklyLossLimitAbs = account.startingCapital * (config.maxWeeklyLossPct / 100);
  if (!isRiskReducing && account.weeklyPnl <= -weeklyLossLimitAbs) {
    rejectionCodes.push('WEEKLY_LOSS_LOCKOUT');
    reasons.push(`Weekly loss limit (${config.maxWeeklyLossPct}%) reached`);
  }

  if (proposal.spreadPoints != null && proposal.spreadPoints > config.maxSpreadPoints) {
    rejectionCodes.push('MAX_SPREAD_EXCEEDED');
    reasons.push(`Spread ${proposal.spreadPoints} exceeds max ${config.maxSpreadPoints}`);
  }

  if (proposal.slippageBps != null && proposal.slippageBps > config.maxSlippageBps) {
    rejectionCodes.push('MAX_SLIPPAGE_EXCEEDED');
    reasons.push(`Slippage ${proposal.slippageBps} bps exceeds max ${config.maxSlippageBps} bps`);
  }

  if (proposal.newsRestricted && config.blockNewsEvents) {
    rejectionCodes.push('NEWS_EVENT_RESTRICTED');
    reasons.push('Trading restricted during configured news/event window');
  }

  const activePendingStatuses = new Set(['PENDING', 'WORKING', 'TRIGGERED', 'ACCEPTED']);
  const dedup = proposal.idempotencyKey ?? proposal.dedupKey;
  if (dedup && pendingOrders.some(o => (o.idempotencyKey === dedup || o.dedupKey === dedup) && activePendingStatuses.has(o.status))) {
    rejectionCodes.push('DUPLICATE_ORDER');
    reasons.push(`Duplicate order for key ${dedup}`);
  }

  return {
    status: rejectionCodes.length === 0 ? 'APPROVED' : 'REJECTED',
    rejectionCodes,
    reasons,
    sizing,
    evaluatedAt: now
  };
}
