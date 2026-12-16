import crypto from 'crypto';
import { SaasPlanTier } from './saas.types';

export type PaymentProviderName = 'stripe' | 'razorpay';

export interface CheckoutSessionResult {
  provider: PaymentProviderName;
  sessionId: string;
  checkoutUrl: string;
  sandboxMode: boolean;
}

const processedWebhookIds = new Set<string>();

export class PaymentGatewayAdapter {
  readonly provider: PaymentProviderName;
  private readonly secretKey: string;
  private readonly webhookSecret: string;

  constructor(opts?: { provider?: PaymentProviderName; secretKey?: string; webhookSecret?: string }) {
    this.provider = opts?.provider ?? ((process.env.BILLING_PROVIDER as PaymentProviderName) || 'stripe');
    this.secretKey = opts?.secretKey ?? process.env.BILLING_SECRET_KEY ?? '';
    this.webhookSecret = opts?.webhookSecret ?? process.env.BILLING_WEBHOOK_SECRET ?? 'ascentview-dev-webhook-secret';
  }

  hasLiveCredentials(): boolean {
    return this.secretKey.length > 0 && !this.secretKey.includes('_test_') && !this.secretKey.startsWith('rzp_test_');
  }

  createCheckoutSession(params: { tenantId: string; planId: SaasPlanTier; billingCycle: 'monthly' | 'annual' }): CheckoutSessionResult {
    const sid = `chk_${this.provider}_${crypto.randomUUID().slice(0, 10)}`;
    return {
      provider: this.provider,
      sessionId: sid,
      checkoutUrl: `/saas/checkout/pending?session=${sid}&plan=${params.planId}`,
      sandboxMode: !this.hasLiveCredentials()
    };
  }

  verifySignedWebhook(params: {
    eventId: string;
    rawPayload: string;
    signatureHeader: string;
  }): { valid: boolean; duplicate: boolean } {
    if (processedWebhookIds.has(params.eventId)) {
      return { valid: true, duplicate: true };
    }

    const expected = crypto.createHmac('sha256', this.webhookSecret).update(params.rawPayload).digest('hex');
    const a = Buffer.from(params.signatureHeader || '', 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, duplicate: false };
    }

    processedWebhookIds.add(params.eventId);
    return { valid: true, duplicate: false };
  }
}

export function clearWebhookDedupsForTests(): void {
  processedWebhookIds.clear();
}
