export type OptionsBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type IvRegime = 'LOW' | 'NORMAL' | 'HIGH';

export type OptionsStrategyId =
  | 'long_call'
  | 'long_put'
  | 'bull_call_spread'
  | 'bear_put_spread'
  | 'bull_put_spread'
  | 'bear_call_spread'
  | 'long_straddle'
  | 'long_strangle'
  | 'iron_condor';

export interface OptionsStrategyDef {
  id: OptionsStrategyId;
  name: string;
  bias: OptionsBias;
  idealIv: IvRegime;
  legs: number;
  summary: string;
}

export interface OptionsPayoffInput {
  strategyId: OptionsStrategyId;
  spot: number;
  strike1: number;
  strike2: number;
  strike3?: number;
  strike4?: number;
  netPremium: number; // positive = debit paid, negative = credit received (per share)
  lotSize: number;
}

export interface OptionsPayoffResult {
  strategy: OptionsStrategyDef;
  maxProfit: number | 'UNLIMITED';
  maxLoss: number | 'UNLIMITED';
  breakEvens: number[];
  points: Array<{ price: number; pnl: number }>;
  svgPath: string;
  zeroLineY: number;
}

export const OPTIONS_STRATEGIES: OptionsStrategyDef[] = [
  { id: 'long_call', name: 'Long Call', bias: 'BULLISH', idealIv: 'LOW', legs: 1, summary: 'Unlimited upside, capped loss at premium paid.' },
  { id: 'long_put', name: 'Long Put', bias: 'BEARISH', idealIv: 'LOW', legs: 1, summary: 'Downside protection/speculation, capped loss at premium.' },
  { id: 'bull_call_spread', name: 'Bull Call Spread', bias: 'BULLISH', idealIv: 'NORMAL', legs: 2, summary: 'Buy K1 Call + Sell K2 Call (K1 < K2). Defined risk & reward.' },
  { id: 'bear_put_spread', name: 'Bear Put Spread', bias: 'BEARISH', idealIv: 'NORMAL', legs: 2, summary: 'Buy K2 Put + Sell K1 Put (K1 < K2). Defined risk & reward.' },
  { id: 'bull_put_spread', name: 'Bull Put Credit Spread', bias: 'BULLISH', idealIv: 'HIGH', legs: 2, summary: 'Sell K2 Put + Buy K1 Put (K1 < K2). Profits from time decay.' },
  { id: 'bear_call_spread', name: 'Bear Call Credit Spread', bias: 'BEARISH', idealIv: 'HIGH', legs: 2, summary: 'Sell K1 Call + Buy K2 Call (K1 < K2). Profits from time decay.' },
  { id: 'long_straddle', name: 'Long Straddle', bias: 'NEUTRAL', idealIv: 'LOW', legs: 2, summary: 'Buy ATM Call + Put at K1. Profits from large breakout either way.' },
  { id: 'long_strangle', name: 'Long Strangle', bias: 'NEUTRAL', idealIv: 'LOW', legs: 2, summary: 'Buy OTM Put K1 + OTM Call K2. Cheaper breakout play.' },
  { id: 'iron_condor', name: 'Iron Condor', bias: 'NEUTRAL', idealIv: 'HIGH', legs: 4, summary: 'Sell Put Spread (K1/K2) + Sell Call Spread (K3/K4). Range-bound income.' },
];

export function recommendStrategies(bias: OptionsBias, iv: IvRegime): OptionsStrategyDef[] {
  const exact = OPTIONS_STRATEGIES.filter(s => s.bias === bias && s.idealIv === iv);
  if (exact.length > 0) return exact;
  return OPTIONS_STRATEGIES.filter(s => s.bias === bias);
}

export function computeOptionsPayoff(input: OptionsPayoffInput): OptionsPayoffResult {
  const strategy = OPTIONS_STRATEGIES.find(s => s.id === input.strategyId) ?? OPTIONS_STRATEGIES[0];
  const lot = Math.max(1, input.lotSize || 1);
  const k1 = Math.min(input.strike1, input.strike2 || input.strike1);
  const k2 = Math.max(input.strike1, input.strike2 || input.strike1);
  const k3 = input.strike3 ?? k2 + Math.max(1, Math.round((k2 - k1) || input.spot * 0.02));
  const k4 = input.strike4 ?? k3 + Math.max(1, Math.round((k2 - k1) || input.spot * 0.02));
  const prem = input.netPremium;

  const evalPnl = (s: number): number => {
    switch (strategy.id) {
      case 'long_call':
        return (Math.max(0, s - k1) - prem) * lot;
      case 'long_put':
        return (Math.max(0, k1 - s) - prem) * lot;
      case 'bull_call_spread':
        return (Math.max(0, s - k1) - Math.max(0, s - k2) - prem) * lot;
      case 'bear_put_spread':
        return (Math.max(0, k2 - s) - Math.max(0, k1 - s) - prem) * lot;
      case 'bull_put_spread': {
        const credit = Math.abs(prem);
        return (credit - (Math.max(0, k2 - s) - Math.max(0, k1 - s))) * lot;
      }
      case 'bear_call_spread': {
        const credit = Math.abs(prem);
        return (credit - (Math.max(0, s - k1) - Math.max(0, s - k2))) * lot;
      }
      case 'long_straddle':
        return (Math.max(0, s - k1) + Math.max(0, k1 - s) - prem) * lot;
      case 'long_strangle':
        return (Math.max(0, k1 - s) + Math.max(0, s - k2) - prem) * lot;
      case 'iron_condor': {
        const credit = Math.abs(prem);
        const putLoss = Math.max(0, k2 - s) - Math.max(0, k1 - s);
        const callLoss = Math.max(0, s - k3) - Math.max(0, s - k4);
        return (credit - putLoss - callLoss) * lot;
      }
    }
  };

  const minP = Math.max(1, input.spot * 0.85);
  const maxP = input.spot * 1.15;
  const steps = 40;
  const points: Array<{ price: number; pnl: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const price = minP + ((maxP - minP) * i) / steps;
    points.push({ price: Number(price.toFixed(2)), pnl: Number(evalPnl(price).toFixed(2)) });
  }

  let maxProfit: number | 'UNLIMITED' = 0;
  let maxLoss: number | 'UNLIMITED' = 0;
  const breakEvens: number[] = [];
  const credit = Math.abs(prem);
  const width = Math.max(0.01, k2 - k1);

  switch (strategy.id) {
    case 'long_call':
      maxProfit = 'UNLIMITED';
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k1 + prem).toFixed(2)));
      break;
    case 'long_put':
      maxProfit = Number(((k1 - prem) * lot).toFixed(2));
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k1 - prem).toFixed(2)));
      break;
    case 'bull_call_spread':
      maxProfit = Number(((width - prem) * lot).toFixed(2));
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k1 + prem).toFixed(2)));
      break;
    case 'bear_put_spread':
      maxProfit = Number(((width - prem) * lot).toFixed(2));
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k2 - prem).toFixed(2)));
      break;
    case 'bull_put_spread':
      maxProfit = Number((credit * lot).toFixed(2));
      maxLoss = Number(((width - credit) * lot).toFixed(2));
      breakEvens.push(Number((k2 - credit).toFixed(2)));
      break;
    case 'bear_call_spread':
      maxProfit = Number((credit * lot).toFixed(2));
      maxLoss = Number(((width - credit) * lot).toFixed(2));
      breakEvens.push(Number((k1 + credit).toFixed(2)));
      break;
    case 'long_straddle':
      maxProfit = 'UNLIMITED';
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k1 - prem).toFixed(2)), Number((k1 + prem).toFixed(2)));
      break;
    case 'long_strangle':
      maxProfit = 'UNLIMITED';
      maxLoss = Number((prem * lot).toFixed(2));
      breakEvens.push(Number((k1 - prem).toFixed(2)), Number((k2 + prem).toFixed(2)));
      break;
    case 'iron_condor': {
      const callW = Math.max(0.01, k4 - k3);
      const maxW = Math.max(width, callW);
      maxProfit = Number((credit * lot).toFixed(2));
      maxLoss = Number(((maxW - credit) * lot).toFixed(2));
      breakEvens.push(Number((k2 - credit).toFixed(2)), Number((k3 + credit).toFixed(2)));
      break;
    }
  }

  const w = 260;
  const h = 84;
  const pnls = points.map(p => p.pnl);
  const minY = Math.min(0, ...pnls);
  const maxY = Math.max(0, ...pnls);
  const spanY = Math.max(1, maxY - minY);
  const toY = (v: number) => h - 6 - ((v - minY) / spanY) * (h - 12);
  const zeroLineY = Number(toY(0).toFixed(1));
  const svgPath = points
    .map((p, idx) => {
      const x = (idx / steps) * (w - 8) + 4;
      const y = toY(p.pnl);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return { strategy, maxProfit, maxLoss, breakEvens, points, svgPath, zeroLineY };
}
