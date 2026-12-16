import crypto from 'crypto';
import {
  BrokerAccountInfo,
  BrokerCredentialsInput,
  EncryptedSecretEnvelope,
  SanitizedBrokerAccount
} from './execution.types';

const VAULT_SECRET = process.env.BROKER_VAULT_SECRET || 'ascentview-dev-vault-key-change-in-prod';
const AES_KEY = crypto.createHash('sha256').update(VAULT_SECRET).digest();

export function encryptCredentials(credentials: BrokerCredentialsInput): EncryptedSecretEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const plaintext = JSON.stringify(credentials);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('hex')
  };
}

export function decryptCredentials(envelope: EncryptedSecretEnvelope): BrokerCredentialsInput {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    AES_KEY,
    Buffer.from(envelope.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
    decipher.final()
  ]);
  return JSON.parse(decrypted.toString('utf8')) as BrokerCredentialsInput;
}

export function redactAccountForClient(params: {
  id: string;
  info: BrokerAccountInfo;
  liveAuthorized: boolean;
  rawKeyPreview: string;
}): SanitizedBrokerAccount {
  const tail = params.rawKeyPreview.slice(-4) || '****';
  return {
    id: params.id,
    brokerName: params.info.brokerName,
    accountType: params.info.accountType,
    connected: params.info.connected,
    liveAuthorized: params.liveAuthorized,
    balance: params.info.balance,
    equity: params.info.equity,
    usedMargin: params.info.usedMargin,
    availableMargin: params.info.availableMargin,
    supportedInstruments: params.info.supportedInstruments,
    supportedOrderTypes: params.info.supportedOrderTypes,
    lastHeartbeatAt: params.info.lastHeartbeatAt,
    credentialsMasked: `****${tail}`
  };
}
