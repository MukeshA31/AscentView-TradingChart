import { Router, Request, Response } from 'express';
import { askCopilot, buildAiMarketSummary, listAiAuditLogs } from './ai-intelligence.service';

export const aiRouter = Router();

aiRouter.get('/summary', async (req: Request, res: Response) => {
  const instrument = String(req.query.instrument ?? 'XAUUSD');
  const timeframe = String(req.query.timeframe ?? '15m');
  const summary = await buildAiMarketSummary(instrument, timeframe);
  res.json({ ok: true, summary });
});

aiRouter.get('/regime', async (req: Request, res: Response) => {
  const instrument = String(req.query.instrument ?? 'XAUUSD');
  const timeframe = String(req.query.timeframe ?? '15m');
  const summary = await buildAiMarketSummary(instrument, timeframe, [timeframe]);
  res.json({ ok: true, regime: summary.regime });
});

aiRouter.get('/confluence', async (req: Request, res: Response) => {
  const instrument = String(req.query.instrument ?? 'XAUUSD');
  const timeframe = String(req.query.timeframe ?? '15m');
  const summary = await buildAiMarketSummary(instrument, timeframe);
  res.json({ ok: true, confluence: summary.confluence });
});

aiRouter.post('/copilot', async (req: Request, res: Response) => {
  const question = String(req.body?.question ?? '').trim();
  if (!question) {
    res.status(400).json({ ok: false, error: 'Question is required' });
    return;
  }
  try {
    const response = await askCopilot(
      {
        sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined,
        instrument: String(req.body?.instrument ?? 'XAUUSD'),
        timeframe: String(req.body?.timeframe ?? '15m'),
        question
      },
      req.ip ?? 'default'
    );
    res.json({ ok: true, response });
  } catch (err: any) {
    res.status(429).json({ ok: false, error: err?.message ?? 'Copilot request failed' });
  }
});

aiRouter.get('/audit', (_req: Request, res: Response) => {
  res.json({ ok: true, logs: listAiAuditLogs() });
});
