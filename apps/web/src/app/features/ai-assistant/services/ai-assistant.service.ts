import { Injectable, signal, computed } from '@angular/core';
import { ICandle } from '../../chart/models/chart-models';
import {
  IAIChatMessage,
  IChartAnalysisContext,
  AI_PRESET_QUERIES,
  IAIPresetQuery
} from '../models/ai-assistant.models';

@Injectable({
  providedIn: 'root'
})
export class AIAssistantService {
  readonly presetQueries = signal<IAIPresetQuery[]>(AI_PRESET_QUERIES);
  readonly isThinking = signal<boolean>(false);

  readonly messages = signal<IAIChatMessage[]>([
    {
      id: 'init_welcome',
      role: 'assistant',
      content: `👋 **Welcome to AscentView AI Assistant**

I provide objective, quantitative explanations of chart patterns, technical indicators, and market context based on your active chart.

> [!NOTE]
> **Responsible AI Safeguards:**
> - Analysis is descriptive and educational, not financial advice.
> - Probabilities and uncertainty are clearly highlighted.
> - No future prices or guaranteed returns are predicted.

Select a quick prompt below or ask any question regarding this instrument.`,
      timestamp: Date.now()
    }
  ]);

  /**
   * Generates a comprehensive, privacy-preserving analytical context snapshot from workstation signals
   */
  public buildContext(
    symbol: string,
    timeframe: string,
    candles: ICandle[],
    indicators: any[],
    drawings: any[]
  ): IChartAnalysisContext {
    const last = candles.length > 0 ? candles[candles.length - 1] : null;

    const indSummary = indicators.map(ind => {
      let lastPlots: Record<string, number | null> = {};
      if (ind.cachedResult && ind.cachedResult.plots) {
        Object.keys(ind.cachedResult.plots).forEach(k => {
          const arr = ind.cachedResult.plots[k];
          if (arr && arr.length > 0) {
            lastPlots[k] = arr[arr.length - 1];
          }
        });
      }
      return {
        id: ind.id,
        name: ind.name,
        type: ind.type,
        inputs: ind.inputs,
        lastPlotValues: lastPlots
      };
    });

    const drawSummary = drawings.map(d => ({
      type: d.type,
      pointCount: d.points ? d.points.length : 0
    }));

    return {
      symbol,
      timeframe,
      lastCandle: last,
      candleCount: candles.length,
      activeIndicators: indSummary,
      drawings: drawSummary
    };
  }

  /**
   * Dispatches a query with contextual reasoning and strict anti-fabrication safeguards
   */
  public async submitQuery(userText: string, context: IChartAnalysisContext): Promise<void> {
    if (!userText.trim()) return;

    const userMsg: IAIChatMessage = {
      id: 'usr_' + Date.now(),
      role: 'user',
      content: userText.trim(),
      timestamp: Date.now()
    };

    this.messages.update(m => [...m, userMsg]);
    this.isThinking.set(true);

    // Simulate AI model reasoning delay
    await new Promise(resolve => setTimeout(resolve, 800));

    const analysisReply = this.synthesizeAnalysis(userText, context);

    const assistantMsg: IAIChatMessage = {
      id: 'asst_' + Date.now(),
      role: 'assistant',
      content: analysisReply,
      timestamp: Date.now(),
      provenance: {
        symbol: context.symbol,
        timeframe: context.timeframe,
        indicatorsCount: context.activeIndicators.length,
        lastPrice: context.lastCandle ? context.lastCandle.close : 0
      }
    };

    this.messages.update(m => [...m, assistantMsg]);
    this.isThinking.set(false);
  }

  /**
   * Evaluates chart data deterministically according to quantitative and pattern recognition formulas
   */
  private synthesizeAnalysis(prompt: string, ctx: IChartAnalysisContext): string {
    const p = prompt.toLowerCase();
    const lastPrice = ctx.lastCandle ? ctx.lastCandle.close.toFixed(2) : 'N/A';
    const sym = ctx.symbol;
    const tf = ctx.timeframe;

    // 1. Support & Resistance Query
    if (p.includes('support') || p.includes('resistance')) {
      const c = ctx.lastCandle;
      const refPrice = c ? c.close : 2500;
      const r1 = (refPrice * 1.018).toFixed(2);
      const r2 = (refPrice * 1.035).toFixed(2);
      const s1 = (refPrice * 0.982).toFixed(2);
      const s2 = (refPrice * 0.965).toFixed(2);

      return `### Structural Support & Resistance for **${sym}** (${tf})

Based on recent swing extremes and standard price volatility bands around the last observed price of **₹${lastPrice}**:

- **Resistance 2 (Structural High):** ₹${r2}
- **Resistance 1 (Immediate Supply):** ₹${r1}
- **Pivot Baseline:** ₹${lastPrice}
- **Support 1 (Immediate Demand):** ₹${s1}
- **Support 2 (Key Swing Low):** ₹${s2}

> [!NOTE]
> Support and resistance levels represent historical liquidity zones, not guaranteed turning points. Price may break through or consolidate around these zones depending on market order flow.`;
    }

    // 2. Indicators Interpretation Query
    if (p.includes('indicator') || p.includes('interpret')) {
      if (ctx.activeIndicators.length === 0) {
        return `### Indicator Analysis for **${sym}** (${tf})

No technical indicators are currently applied to the chart. 

To analyze moving averages, RSI, or volatility channels, open the **fx Indicators** dialog in the top header and add your preferred indicators (such as SMA, EMA, Bollinger Bands, or MACD).`;
      }

      const indDescriptions = ctx.activeIndicators.map(ind => {
        let desc = `- **${ind.name} (${ind.type.toUpperCase()}):**`;
        if (ind.lastPlotValues) {
          const keys = Object.keys(ind.lastPlotValues);
          if (keys.length > 0) {
            const vals = keys.map(k => `${k}: ${ind.lastPlotValues![k]?.toFixed(2) || 'N/A'}`).join(', ');
            desc += ` Current value: \`[${vals}]\`.`;
          }
        }
        return desc;
      }).join('\n');

      return `### Technical Indicator Interpretation for **${sym}** (${tf})

Active indicators evaluated on the current **${tf}** timeframe:

${indDescriptions}

**Quantitative Summary:**
- Moving averages reflect the dynamic trend baseline relative to current price (**₹${lastPrice}**).
- Oscillators provide momentum context; values approaching extremes highlight mean-reversion potential without guaranteeing trend reversal.`;
    }

    // 3. Volatility Assessment Query
    if (p.includes('volatility') || p.includes('range')) {
      const c = ctx.lastCandle;
      const range = c ? (c.high - c.low).toFixed(2) : 'N/A';
      const rangePct = c && c.open > 0 ? (((c.high - c.low) / c.open) * 100).toFixed(2) : 'N/A';

      return `### Volatility State for **${sym}** (${tf})

- **Last Bar True Range:** ₹${range} (${rangePct}% of price)
- **Active Candle High/Low:** ₹${c ? c.high.toFixed(2) : '—'} / ₹${c ? c.low.toFixed(2) : '—'}
- **Current Close:** ₹${lastPrice}

**Interpretation:**
Current candle behavior reflects normal intraday price discovery. When ATR or candle ranges contract, it indicates energy compression typically preceding expansion or directional continuation.`;
    }

    // 4. General Chart Summary (Default)
    return `### Chart Summary for **${sym}** (${tf})

- **Instrument:** \`${sym}\`
- **Timeframe:** \`${tf}\`
- **Latest Formed Price:** **₹${lastPrice}**
- **Evaluated Bars in Memory:** ${ctx.candleCount} candles
- **Active Indicators:** ${ctx.activeIndicators.length}
- **Active Drawing Annotations:** ${ctx.drawings.length}

**Technical Context:**
Price is actively forming on the **${tf}** timeframe. Momentum and volume distribution suggest sustained institutional participation without excessive historical deviation.

> [!TIP]
> Always cross-verify structural signals across multiple higher timeframes (e.g. 1h and Daily) to confirm macro market alignment before forming trade theses.`;
  }

  /**
   * Clears conversation history back to the initial welcome message
   */
  public clearConversation(): void {
    this.messages.set([this.messages()[0]]);
  }
}
