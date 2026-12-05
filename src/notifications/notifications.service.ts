import {
  Injectable,
  Logger,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SmsProvider } from '../auth/interfaces/sms-provider.interface';
import { createSmsProvider } from '../auth/sms/sms-provider.factory';

export interface SmsNotification {
  to: string;
  message: string;
  eventType?: string;
  recipientId?: string;
}

export interface EmailNotification {
  to: string;
  subject: string;
  body: string;
}

export interface WhatsAppNotification {
  to: string;
  message: string;
}

export interface PushNotification {
  token: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly smsProvider: SmsProvider;
  private readonly smsProviderName: string;

  constructor(@Inject(ConfigService) private configService: ConfigService) {
    this.smsProvider = createSmsProvider(configService);
    this.smsProviderName = (
      configService.get<string>('SMS_PROVIDER') || 'TERMII'
    ).toUpperCase();
  }

  async sendSms(notification: SmsNotification) {
    const eventType = notification.eventType || 'unspecified';
    const recipientId = notification.recipientId || 'unknown';
    const phone = notification.to?.trim().replace(/[\s()-]/g, '');
    const e164Phone = phone?.startsWith('+') ? phone : `+${phone || ''}`;

    if (!/^\+[1-9]\d{7,14}$/.test(e164Phone)) {
      this.logger.warn(
        `SMS skipped: event=${eventType} recipientId=${recipientId} channel=sms reason=invalid_phone_number`,
      );
      return { success: false, reason: 'Invalid phone number' };
    }

    try {
      const result = await this.smsProvider.sendSms(
        e164Phone,
        notification.message,
      );
      if (result?.success) {
        this.logger.log(
          `SMS accepted by ${this.smsProviderName}; delivery not confirmed: event=${eventType} recipientId=${recipientId} channel=sms messageId=${result.messageId || 'unavailable'}`,
        );
      } else {
        this.logger.warn(
          `SMS not accepted by ${this.smsProviderName}: event=${eventType} recipientId=${recipientId} channel=sms reason=${result?.reason || 'unknown'}`,
        );
      }
      return result;
    } catch (error) {
      const details = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(
        `SMS failed: event=${eventType} recipientId=${recipientId} channel=sms error=${details}`,
      );
      throw error;
    }
  }

  async sendEmail(notification: EmailNotification) {
    this.logger.warn(
      `Email notification not sent: Infobip delivery is disabled; subject=${notification.subject}`,
    );
    throw new ServiceUnavailableException(
      'Email notifications are temporarily unavailable',
    );
  }

  async sendWhatsApp(notification: WhatsAppNotification) {
    this.logger.warn(
      `WhatsApp notification not sent: delivery is disabled; messageLength=${notification.message.length}`,
    );
    throw new ServiceUnavailableException(
      'WhatsApp notifications are temporarily unavailable',
    );
  }

  async sendPush(notification: PushNotification) {
    console.log(
      `[PUSH OUTGOING] Token: ${notification.token} | Title: ${notification.title}`,
    );
    console.log(`[PUSH BODY]: ${notification.body}`);
    this.logger.log(`Sending push to ${notification.token}`);
    // TODO: Integrate real push provider (Firebase FCM, etc.)
    return { success: true, messageId: `push-${Date.now()}` };
  }

  async sendBulkSms(notifications: SmsNotification[]) {
    const results = await Promise.all(
      notifications.map((n) => this.sendSms(n)),
    );
    return results;
  }
}
