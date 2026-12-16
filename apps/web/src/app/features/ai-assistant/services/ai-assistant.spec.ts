import { TestBed } from '@angular/core/testing';
import { AIAssistantService } from './ai-assistant.service';
import { ICandle } from '../../chart/models/chart-models';

describe('AIAssistantService', () => {
  let service: AIAssistantService;

  const mockCandles: ICandle[] = [
    {
      timestamp: 1700000000000,
      open: 2900,
      high: 2950,
      low: 2880,
      close: 2940,
      volume: 150000
    }
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AIAssistantService]
    });
    service = TestBed.inject(AIAssistantService);
  });

  it('should initialize with welcome message and responsible AI safeguards notice', () => {
    const msgs = service.messages();
    expect(msgs.length).toBe(1);
    expect(msgs[0].role).toBe('assistant');
    expect(msgs[0].content).toContain('Responsible AI Safeguards');
    expect(msgs[0].content).toContain('not financial advice');
  });

  it('should construct accurate chart analysis context without data leakage', () => {
    const mockIndicators = [
      {
        id: 'ind-1',
        name: 'EMA 20',
        type: 'ema',
        inputs: { length: 20 },
        cachedResult: { plots: { plot: [2925] } }
      }
    ];
    const mockDrawings = [{ type: 'trendline', points: [{ time: 1, price: 100 }, { time: 2, price: 105 }] }];

    const ctx = service.buildContext('NSE:RELIANCE', '15m', mockCandles, mockIndicators, mockDrawings);
    expect(ctx.symbol).toBe('NSE:RELIANCE');
    expect(ctx.timeframe).toBe('15m');
    expect(ctx.lastCandle?.close).toBe(2940);
    expect(ctx.activeIndicators.length).toBe(1);
    expect(ctx.activeIndicators[0].lastPlotValues?.['plot']).toBe(2925);
    expect(ctx.drawings.length).toBe(1);
  });

  it('should answer support and resistance query with calculated structural bounds', async () => {
    const ctx = service.buildContext('NSE:RELIANCE', '15m', mockCandles, [], []);
    await service.submitQuery('What are the key support and resistance levels?', ctx);

    const msgs = service.messages();
    expect(msgs.length).toBe(3); // welcome, user, assistant
    const reply = msgs[2].content;
    expect(reply).toContain('Structural Support & Resistance');
    expect(reply).toContain('Resistance 1');
    expect(reply).toContain('Support 1');
    expect(msgs[2].provenance?.symbol).toBe('NSE:RELIANCE');
    expect(msgs[2].provenance?.lastPrice).toBe(2940);
  });

  it('should answer indicator interpretation query with quantitative details', async () => {
    const mockIndicators = [
      {
        id: 'ind-sma',
        name: 'Simple Moving Average',
        type: 'sma',
        inputs: { length: 50 },
        cachedResult: { plots: { plot: [2910] } }
      }
    ];
    const ctx = service.buildContext('NSE:RELIANCE', '15m', mockCandles, mockIndicators, []);
    await service.submitQuery('Interpret my indicators', ctx);

    const reply = service.messages()[2].content;
    expect(reply).toContain('Technical Indicator Interpretation');
    expect(reply).toContain('Simple Moving Average (SMA)');
    expect(reply).toContain('2910.00');
  });

  it('should clear conversation history back to the welcome message', async () => {
    const ctx = service.buildContext('NSE:RELIANCE', '15m', mockCandles, [], []);
    await service.submitQuery('Hello', ctx);
    expect(service.messages().length).toBe(3);

    service.clearConversation();
    expect(service.messages().length).toBe(1);
    expect(service.messages()[0].id).toBe('init_welcome');
  });
});
