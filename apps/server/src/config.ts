import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:4200',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'ascentview_user',
    password: process.env.DB_PASSWORD || 'ascentview_secure_password',
    name: process.env.DB_NAME || 'ascentview_db',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET || 'ascentview-dev-jwt-secret-change-in-prod-32bytes',
    jwtIssuer: process.env.JWT_ISSUER || 'ascentview.io',
    jwtAudience: process.env.JWT_AUDIENCE || 'ascentview-web',
    accessTokenTtlSeconds: parseInt(process.env.ACCESS_TOKEN_TTL_SECONDS || '900', 10),
    refreshTokenTtlSeconds: parseInt(process.env.REFRESH_TOKEN_TTL_SECONDS || '604800', 10),
    otpSecret: process.env.OTP_SECRET || 'ascentview-dev-otp-hmac-secret-32bytes',
    otpExpirySeconds: parseInt(process.env.OTP_EXPIRY_SECONDS || '300', 10),
    otpResendCooldownSeconds: parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS || '30', 10),
    otpMaxAttempts: parseInt(process.env.OTP_MAX_ATTEMPTS || '5', 10),
    otpMaxResends: parseInt(process.env.OTP_MAX_RESENDS || '5', 10),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || 'ascentview-dev-webhook-secret',
    paymentGatewaySecret: process.env.PAYMENT_GATEWAY_SECRET || 'ascentview-dev-gateway-secret',
    smtpHost: process.env.SMTP_HOST || '',
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    emailFrom: process.env.EMAIL_FROM || 'no-reply@ascentview.io',
    adminEmail: process.env.ADMIN_EMAIL || 'admin@ascentview.io',
    adminPassword: process.env.ADMIN_PASSWORD || 'AscentAdmin@2026!',
    // Local development convenience toggle (strictly inactive in production & test).
    // Set LOCAL_NO_LOGIN=false or NODE_ENV=production before deploying to production.
    localNoLogin:
      (process.env.NODE_ENV || 'development') === 'development' &&
      process.env.LOCAL_NO_LOGIN === 'true',
    requireLogin: !(
      (process.env.NODE_ENV || 'development') === 'development' &&
      process.env.LOCAL_NO_LOGIN === 'true'
    ),
  },
  ascentAi: {
    provider: process.env.AI_PROVIDER || 'ollama',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || '',
    ollamaModel: process.env.OLLAMA_MODEL || 'qwen3.5:4b',
    ollamaEmbedModel: process.env.OLLAMA_EMBED_MODEL || '',
    contextLength: Math.min(8192, Math.max(1024, parseInt(process.env.AI_CONTEXT_LENGTH || '4096', 10))),
    maxOutputTokens: Math.min(2048, Math.max(64, parseInt(process.env.AI_MAX_OUTPUT_TOKENS || '512', 10))),
    maxConcurrentRequests: Math.max(1, parseInt(process.env.AI_MAX_CONCURRENT_REQUESTS || '1', 10)),
    requestTimeoutMs: Math.max(5000, parseInt(process.env.AI_REQUEST_TIMEOUT_MS || '120000', 10)),
    maxToolCalls: Math.min(12, Math.max(1, parseInt(process.env.AI_MAX_TOOL_CALLS || '6', 10))),
    agentEnabled: process.env.AI_AGENT_ENABLED !== 'false',
    selfLearningEnabled: process.env.AI_SELF_LEARNING_ENABLED !== 'false',
    autoRetrainEnabled: process.env.AI_AUTO_RETRAIN_ENABLED === 'true',
    autoModelPromotionEnabled: process.env.AI_AUTO_MODEL_PROMOTION_ENABLED === 'true',
    paperExecutionEnabled: process.env.AI_PAPER_EXECUTION_ENABLED === 'true',
    // Security invariant: Live-money execution is permanently disabled in software.
    liveExecutionEnabled: false as const,
    minNewLabelsForRetrain: Math.max(20, parseInt(process.env.AI_MIN_NEW_LABELS_FOR_RETRAIN || '500', 10)),
    retrainCheckIntervalHours: Math.max(1, parseInt(process.env.AI_RETRAIN_CHECK_INTERVAL_HOURS || '24', 10)),
    maxConcurrentTrainingJobs: 1,
    trainingCpuThreads: Math.max(1, Math.min(4, parseInt(process.env.AI_TRAINING_CPU_THREADS || '2', 10))),
  }
};
