import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { config } from '../../config';

export type EmailTemplateKind =
  | 'account_verification'
  | 'login_otp'
  | 'password_reset'
  | 'security_notification'
  | 'new_device_login'
  | 'session_invalidated';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  kind: EmailTemplateKind;
}

export interface IEmailProvider {
  send(msg: EmailMessage): Promise<{ delivered: boolean; provider: string }>;
}

class DevConsoleEmailProvider implements IEmailProvider {
  async send(msg: EmailMessage): Promise<{ delivered: boolean; provider: string }> {
    if (process.env.NODE_ENV !== 'test') {
      // Never log OTP codes or secret tokens — only delivery metadata
      console.info(`[EmailService] Dispatched "${msg.kind}" email to ${msg.to.replace(/(.{2}).+(@.+)/, '$1***$2')}`);
      if (config.auth.localOtpMailbox) {
        const dir = '/tmp/ascentview-mail';
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(dir, 'latest'), msg.text, { mode: 0o600 });
      } else if (config.nodeEnv === 'development' && !config.auth.smtpHost) {
        try {
          const dataDir = path.resolve(process.cwd(), 'data');
          if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
          const mailboxPath = path.join(dataDir, 'dev-mailbox.txt');
          const entry = `[${new Date().toISOString()}] To: ${msg.to} | Subject: ${msg.subject}\n${msg.text}\n${'-'.repeat(60)}\n`;
          fs.writeFileSync(mailboxPath, entry, 'utf8');
        } catch {
          // Ignore dev mailbox write errors
        }
      }
    }
    return { delivered: true, provider: 'dev-log' };
  }
}

export interface SentEmailAudit {
  to: string;
  subject: string;
  kind: EmailTemplateKind;
  sentAt: number;
}

class SmtpEmailProvider implements IEmailProvider {
  private transporter: ReturnType<typeof nodemailer.createTransport>;

  constructor() {
    const port = Number(process.env.SMTP_PORT || 587);
    this.transporter = nodemailer.createTransport({
      host: config.auth.smtpHost || 'smtp.gmail.com',
      port,
      secure: port === 465,
      requireTLS: config.nodeEnv === 'production' && port !== 465,
      auth: {
        user: config.auth.smtpUser,
        pass: config.auth.smtpPass,
      },
    });
  }

  async send(msg: EmailMessage): Promise<{ delivered: boolean; provider: string }> {
    await this.transporter.sendMail({
      from: config.auth.emailFrom,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    return { delivered: true, provider: 'smtp' };
  }
}

class EmailServiceImpl {
  private provider: IEmailProvider =
    config.nodeEnv !== 'test' && config.auth.smtpUser && config.auth.smtpPass
      ? new SmtpEmailProvider()
      : new DevConsoleEmailProvider();
  private sentAudit: SentEmailAudit[] = [];

  public setProvider(provider: IEmailProvider): void {
    this.provider = provider;
  }

  public getSentAuditForTest(): SentEmailAudit[] {
    return this.sentAudit;
  }

  public clearAuditForTest(): void {
    this.sentAudit = [];
  }

  public async sendTemplate(
    to: string,
    kind: EmailTemplateKind,
    vars: Record<string, string | number>
  ): Promise<{ delivered: boolean; provider: string }> {
    const { subject, html, text } = this.renderTemplate(kind, vars);
    const result = await this.provider.send({ to, subject, html, text, kind });
    this.sentAudit.push({ to, subject, kind, sentAt: Date.now() });
    if (this.sentAudit.length > 200) this.sentAudit.shift();
    return result;
  }

  private renderTemplate(
    kind: EmailTemplateKind,
    vars: Record<string, string | number>
  ): { subject: string; html: string; text: string } {
    const brand = 'AscentView';
    switch (kind) {
      case 'account_verification':
        return {
          subject: `${brand} — Verify your email address`,
          text: `Your AscentView verification code is ${vars.otp}. It expires in ${vars.expiryMinutes} minutes.`,
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>Verify your ${brand} account</h2><p>Enter this 6-digit verification code:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#D1A450">${vars.otp}</p><p>Expires in ${vars.expiryMinutes} minutes. Never share this code.</p></div>`,
        };
      case 'login_otp':
        return {
          subject: `${brand} — Your sign-in verification code`,
          text: `Your AscentView sign-in code is ${vars.otp}. It expires in ${vars.expiryMinutes} minutes.`,
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>Sign-in verification</h2><p>Use this 6-digit code to complete sign-in:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#D1A450">${vars.otp}</p><p>Expires in ${vars.expiryMinutes} minutes.</p></div>`,
        };
      case 'password_reset':
        return {
          subject: `${brand} — Password reset verification code`,
          text: `Your AscentView password reset code is ${vars.otp}. It expires in ${vars.expiryMinutes} minutes.`,
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>Password Reset</h2><p>Use this code to reset your password:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#D1A450">${vars.otp}</p><p>Expires in ${vars.expiryMinutes} minutes.</p></div>`,
        };
      case 'new_device_login':
        return {
          subject: `${brand} — New device sign-in detected`,
          text: `A new sign-in occurred on ${vars.deviceName} (${vars.browser} on ${vars.os}). Previous device sessions were signed out.`,
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>New Device Sign-In</h2><p>Device: <strong>${vars.deviceName}</strong> (${vars.browser} / ${vars.os})</p><p>Any previous active device session has been signed out per your single-device security policy.</p></div>`,
        };
      case 'session_invalidated':
        return {
          subject: `${brand} — Your session was signed out`,
          text: `Your AscentView session was signed out because: ${vars.reason}.`,
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>Session Signed Out</h2><p>Reason: ${vars.reason}</p><p>If this wasn't you, reset your password immediately.</p></div>`,
        };
      case 'security_notification':
      default:
        return {
          subject: `${brand} — Security notification`,
          text: String(vars.message || 'Security update on your AscentView account.'),
          html: `<div style="font-family:sans-serif;padding:24px;background:#120E0A;color:#FFF5E1"><h2>Security Alert</h2><p>${vars.message || 'Security update on your AscentView account.'}</p></div>`,
        };
    }
  }
}

export const emailService = new EmailServiceImpl();
export const configuredEmailFrom = config.auth.emailFrom;
