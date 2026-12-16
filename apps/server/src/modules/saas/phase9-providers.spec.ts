import crypto from 'crypto';
import { LlmProviderAdapter } from '../ai/ai-provider.adapter';
import { clearWebhookDedupsForTests, PaymentGatewayAdapter } from '../saas/payment-gateway.adapter';

describe('Phase 9.7: External AI & Billing Provider Adapters', () => {
  beforeEach(() => {
    clearWebhookDedupsForTests();
  });

  test('LlmProviderAdapter reports unconfigured status cleanly when API key is missing and never invents completion', async () => {
    const fallback = new LlmProviderAdapter({ provider: 'openai', apiKey: '' });
    expect(fallback.hasCredentials()).toBe(false);
    const hc = await fallback.healthCheck();
    expect(hc.configured).toBe(false);
    expect(hc.provider).toBe('grounded-fallback');
    expect(await fallback.completeGroundedPrompt('sys', 'user')).toBeNull();
  });

  test('PaymentGatewayAdapter creates sandbox checkout session and enforces idempotent HMAC webhook verification', () => {
    const gw = new PaymentGatewayAdapter({ provider: 'stripe', secretKey: 'sk_test_123', webhookSecret: 'whsec_test' });
    expect(gw.hasLiveCredentials()).toBe(false);

    const chk = gw.createCheckoutSession({ tenantId: 'org1', planId: 'pro', billingCycle: 'monthly' });
    expect(chk.sandboxMode).toBe(true);
    expect(chk.checkoutUrl).toContain('pro');

    const payload = JSON.stringify({ eventId: 'evt_1', tenantId: 'org1', status: 'paid' });
    const sig = crypto.createHmac('sha256', 'whsec_test').update(payload).digest('hex');

    expect(gw.verifySignedWebhook({ eventId: 'evt_1', rawPayload: payload, signatureHeader: 'bad' })).toEqual({ valid: false, duplicate: false });
    expect(gw.verifySignedWebhook({ eventId: 'evt_1', rawPayload: payload, signatureHeader: sig })).toEqual({ valid: true, duplicate: false });
    expect(gw.verifySignedWebhook({ eventId: 'evt_1', rawPayload: payload, signatureHeader: sig })).toEqual({ valid: true, duplicate: true });
  });
});
