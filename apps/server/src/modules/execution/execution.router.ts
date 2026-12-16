import { Router, Request, Response } from 'express';
import {
  approvePendingOrder,
  connectBrokerAccount,
  getExecutionControlCenterState,
  reconcileWithBroker,
  setExecutionMode,
  submitThroughExecutionPipeline,
  triggerEmergencyControl,
  updateAutomationControls
} from './execution-pipeline.service';

export const executionRouter = Router();

executionRouter.get('/state', (_req: Request, res: Response) => {
  res.json({ ok: true, state: getExecutionControlCenterState() });
});

executionRouter.post('/accounts', async (req: Request, res: Response) => {
  try {
    const account = await connectBrokerAccount({
      brokerType: 'SANDBOX',
      credentials: {
        apiKey: String(req.body?.apiKey ?? ''),
        apiSecret: String(req.body?.apiSecret ?? ''),
        passphrase: req.body?.passphrase
      },
      liveAuthorized: Boolean(req.body?.liveAuthorized)
    });
    res.json({ ok: true, account });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Account connection failed' });
  }
});

executionRouter.post('/mode', (req: Request, res: Response) => {
  try {
    const mode = setExecutionMode({
      mode: req.body?.mode,
      accountId: req.body?.accountId,
      explicitLiveConfirmation: Boolean(req.body?.explicitLiveConfirmation)
    });
    res.json({ ok: true, mode });
  } catch (err: any) {
    res.status(403).json({ ok: false, error: err?.message ?? 'Mode switch denied' });
  }
});

executionRouter.put('/controls', (req: Request, res: Response) => {
  const controls = updateAutomationControls(req.body ?? {});
  res.json({ ok: true, controls });
});

executionRouter.post('/orders', async (req: Request, res: Response) => {
  const result = await submitThroughExecutionPipeline({
    ...req.body,
    priceTimestamp: typeof req.body?.priceTimestamp === 'number' ? req.body.priceTimestamp : Date.now(),
    idempotencyKey: String(req.body?.idempotencyKey ?? `idem_${Date.now()}`)
  });
  const code = result.status === 'REJECTED' ? 422 : 200;
  res.status(code).json({ ok: result.status !== 'REJECTED', result });
});

executionRouter.post('/orders/:clientOrderId/approve', async (req: Request, res: Response) => {
  try {
    const result = await approvePendingOrder(String(req.params.clientOrderId));
    res.json({ ok: result.status !== 'REJECTED', result });
  } catch (err: any) {
    res.status(404).json({ ok: false, error: err?.message ?? 'Approval failed' });
  }
});

executionRouter.post('/reconcile', async (req: Request, res: Response) => {
  try {
    const accountId = String(req.body?.accountId ?? '');
    const report = await reconcileWithBroker(accountId);
    res.json({ ok: true, report });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Reconciliation failed' });
  }
});

executionRouter.post('/emergency', (req: Request, res: Response) => {
  try {
    const state = triggerEmergencyControl(req.body ?? {});
    res.json({ ok: true, emergency: state });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Emergency control failed' });
  }
});
