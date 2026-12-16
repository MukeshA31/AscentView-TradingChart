import crypto from 'crypto';
import { config } from '../../config';
import { authStore, PaymentRecord, persistAuthStore, UserSubscriptionRecord } from './auth.store';
import { BillingCycle, SUBSCRIPTION_PLANS, SubscriptionPlanId } from './subscription.models';
import { ensureDefaultBasicSubscription } from './entitlement.service';

export function computeCheckoutSignature(
  transactionId: string,
  userId: string,
  planId: SubscriptionPlanId,
  billingCycle: BillingCycle,
  amountInr: number
): string {
  return crypto
    .createHmac('sha256', config.auth.paymentGatewaySecret)
    .update(`${transactionId}:${userId}:${planId}:${billingCycle}:${amountInr}`)
    .digest('hex');
}

export function computeWebhookSignature(rawPayload: string): string {
  return crypto
    .createHmac('sha256', config.auth.paymentWebhookSecret)
    .update(rawPayload)
    .digest('hex');
}

export function initiatePayment(
  userId: string,
  planId: SubscriptionPlanId,
  billingCycle: BillingCycle = 'monthly',
  provider: string = 'razorpay'
):
  | { ok: true; payment: PaymentRecord; checkoutSignature: string }
  | { ok: false; status: number; error: string } {
  if (planId !== 'pro' && planId !== 'elite') {
    return { ok: false, status: 400, error: 'Paid planId must be pro or elite' };
  }
  const plan = SUBSCRIPTION_PLANS[planId];
  const amountInr = billingCycle === 'annual' ? plan.priceAnnualINR : plan.priceMonthlyINR;
  const transactionId = `txn_${crypto.randomBytes(12).toString('hex')}`;
  const checkoutSignature = computeCheckoutSignature(transactionId, userId, planId, billingCycle, amountInr);

  const payment: PaymentRecord = {
    id: crypto.randomUUID(),
    userId,
    planId,
    billingCycle,
    provider,
    transactionId,
    amountInr,
    currency: 'INR',
    status: 'pending',
    createdAt: Date.now(),
  };

  authStore.payments.push(payment);
  persistAuthStore();

  return { ok: true, payment, checkoutSignature };
}

function activatePaidSubscription(
  userId: string,
  planId: SubscriptionPlanId,
  billingCycle: BillingCycle,
  paymentRef: string
): UserSubscriptionRecord {
  const now = Date.now();
  const durationMs =
    billingCycle === 'annual' ? 365 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;

  // Mark previous active subscriptions as replaced/expired
  for (const sub of authStore.subscriptions) {
    if (sub.userId === userId && sub.status === 'active') {
      sub.status = 'canceled';
      sub.cancelledAt = now;
      sub.updatedAt = now;
    }
  }

  const newSub: UserSubscriptionRecord = {
    id: crypto.randomUUID(),
    userId,
    planId,
    paymentRef,
    status: 'active',
    billingCycle,
    startedAt: now,
    expiresAt: now + durationMs,
    cancelAtPeriodEnd: false,
    createdAt: now,
    updatedAt: now,
  };
  authStore.subscriptions.push(newSub);
  persistAuthStore();
  return newSub;
}

export function verifyPaymentAndActivate(
  userId: string,
  transactionId: string,
  signature: string
):
  | { ok: true; payment: PaymentRecord; subscription: UserSubscriptionRecord }
  | { ok: false; status: number; error: string } {
  const payment = authStore.payments.find(p => p.transactionId === transactionId);
  if (!payment || payment.userId !== userId) {
    return { ok: false, status: 404, error: 'Payment transaction not found' };
  }

  const expectedSig = computeCheckoutSignature(
    payment.transactionId,
    payment.userId,
    payment.planId,
    payment.billingCycle,
    payment.amountInr
  );
  const actualBuf = Buffer.from(String(signature || ''), 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, status: 400, error: 'Invalid payment verification signature' };
  }

  if (payment.status === 'succeeded') {
    const existingSub = authStore.subscriptions.find(
      s => s.userId === userId && s.paymentRef === payment.transactionId && s.status === 'active'
    );
    return {
      ok: true,
      payment,
      subscription: existingSub || ensureDefaultBasicSubscription(userId),
    };
  }

  if (payment.status === 'failed' || payment.status === 'refunded') {
    return { ok: false, status: 400, error: `Payment is ${payment.status}` };
  }

  payment.status = 'succeeded';
  payment.verifiedAt = Date.now();
  const subscription = activatePaidSubscription(
    userId,
    payment.planId,
    payment.billingCycle,
    payment.transactionId
  );
  return { ok: true, payment, subscription };
}

export function handlePaymentWebhook(
  rawBody: string,
  signatureHeader: string,
  payload: {
    eventId: string;
    eventType: 'payment.succeeded' | 'payment.failed' | 'subscription.cancelled' | 'payment.refunded';
    transactionId: string;
  }
): { ok: true; duplicate?: boolean; status: string } | { ok: false; status: number; error: string } {
  const expectedSig = computeWebhookSignature(rawBody);
  const actualBuf = Buffer.from(String(signatureHeader || ''), 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, status: 401, error: 'Invalid webhook signature' };
  }

  if (!payload.eventId || !payload.transactionId) {
    return { ok: false, status: 400, error: 'Missing eventId or transactionId' };
  }

  if (authStore.processedWebhookEvents.includes(payload.eventId)) {
    return { ok: true, duplicate: true, status: 'already_processed' };
  }

  const payment = authStore.payments.find(p => p.transactionId === payload.transactionId);
  if (!payment) {
    return { ok: false, status: 404, error: 'Transaction not found' };
  }

  authStore.processedWebhookEvents.push(payload.eventId);

  if (payload.eventType === 'payment.succeeded') {
    if (payment.status !== 'succeeded') {
      payment.status = 'succeeded';
      payment.verifiedAt = Date.now();
      payment.webhookEventId = payload.eventId;
      activatePaidSubscription(payment.userId, payment.planId, payment.billingCycle, payment.transactionId);
    }
  } else if (payload.eventType === 'payment.failed') {
    payment.status = 'failed';
    payment.webhookEventId = payload.eventId;
  } else if (payload.eventType === 'payment.refunded' || payload.eventType === 'subscription.cancelled') {
    payment.status = payload.eventType === 'payment.refunded' ? 'refunded' : payment.status;
    for (const sub of authStore.subscriptions) {
      if (sub.userId === payment.userId && sub.status === 'active' && sub.planId !== 'free') {
        sub.status = 'canceled';
        sub.cancelledAt = Date.now();
        sub.updatedAt = Date.now();
      }
    }
    ensureDefaultBasicSubscription(payment.userId);
  }

  persistAuthStore();
  return { ok: true, status: payload.eventType };
}

export function cancelUserSubscription(userId: string, immediate: boolean = false): UserSubscriptionRecord {
  const activePaid = authStore.subscriptions.find(
    s => s.userId === userId && s.status === 'active' && s.planId !== 'free'
  );
  if (!activePaid) {
    return ensureDefaultBasicSubscription(userId);
  }
  const now = Date.now();
  if (immediate) {
    activePaid.status = 'canceled';
    activePaid.cancelledAt = now;
    activePaid.updatedAt = now;
    persistAuthStore();
    return ensureDefaultBasicSubscription(userId);
  }
  activePaid.cancelAtPeriodEnd = true;
  activePaid.cancelledAt = now;
  activePaid.updatedAt = now;
  persistAuthStore();
  return activePaid;
}

export function downgradeUserSubscription(userId: string, targetPlanId: SubscriptionPlanId): UserSubscriptionRecord {
  const active = authStore.subscriptions.find(s => s.userId === userId && s.status === 'active');
  if (!active || active.planId === 'free') {
    return ensureDefaultBasicSubscription(userId);
  }
  if (targetPlanId === 'free') {
    return cancelUserSubscription(userId, true);
  }
  active.pendingDowngradePlanId = targetPlanId;
  active.updatedAt = Date.now();
  persistAuthStore();
  return active;
}
