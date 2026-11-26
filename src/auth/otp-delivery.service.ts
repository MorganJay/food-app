import {
  Injectable,
  Logger,
  Inject,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InfobipProvider } from './sms/infobip.provider';
import { SmsProvider } from './interfaces/sms-provider.interface';
import { createSmsProvider } from './sms/sms-provider.factory';

export interface OtpRecipient {
  phoneNumber: string;
  email: string;
}

@Injectable()
export class OtpDeliveryService {
  private readonly logger = new Logger(OtpDeliveryService.name);
  private readonly channels: string[];
  private readonly deliveryMode: string;
  private readonly infobipProvider: InfobipProvider;
  private readonly smsProvider: SmsProvider;

  constructor(@Inject(ConfigService) private configService: ConfigService) {
    this.deliveryMode = (
      this.configService.get<string>('OTP_DELIVERY_MODE') || 'RESPONSE'
    )
      .trim()
      .toUpperCase();

    this.channels = (
      this.configService.get<string>('OTP_CHANNELS') || 'SMS,EMAIL'
    )
      .split(',')
      .map((item) => item.trim().toUpperCase())
      .filter((channel) => channel === 'SMS' || channel === 'EMAIL')
      .filter(Boolean);

    this.infobipProvider = new InfobipProvider(this.configService);
    this.smsProvider = createSmsProvider(
      this.configService,
      this.infobipProvider,
    );
  }

  async sendOtp(recipient: OtpRecipient, code: string) {
    if (this.deliveryMode === 'RESPONSE') {
      this.logger.log('OTP_DELIVERY_MODE=RESPONSE; skipping provider delivery');
      return { mode: 'RESPONSE', code };
    }

    const senders = [] as Promise<any>[];
    const smsRequired =
      this.channels.includes('SMS') && Boolean(recipient.phoneNumber);

    if (this.channels.includes('SMS') && recipient.phoneNumber) {
      this.logger.log(`Sending OTP via SMS to ${recipient.phoneNumber}`);
      senders.push(
        this.smsProvider
          .sendOtp(recipient.phoneNumber, code)
          .then((result) => ({ ...result, channel: 'sms' }))
          .catch((err) => {
            this.logger.error(`SMS failed: ${err.message}`);
            return { success: false, channel: 'sms', error: err.message };
          }),
      );
    }

    if (this.channels.includes('EMAIL') && recipient.email) {
      this.logger.log(`Sending OTP via email to ${recipient.email}`);
      senders.push(
        this.infobipProvider
          .sendEmailOtp(recipient.email, code)
          .then((result) => ({ ...result, channel: 'email' }))
          .catch((err) => {
            this.logger.error(`Email failed: ${err.message}`);
            return { success: false, channel: 'email', error: err.message };
          }),
      );
    }

    if (senders.length === 0) {
      this.logger.warn(
        'No OTP delivery channels configured or recipient information missing',
      );
      throw new InternalServerErrorException(
        'Unable to deliver OTP: no configured channel has recipient information',
      );
    }

    const results = await Promise.all(senders);

    this.logger.log('OTP delivery results:', results);

    if (smsRequired) {
      const smsResult = results.find((result) => result?.channel === 'sms');
      if (!smsResult?.success) {
        const reason =
          smsResult?.error || smsResult?.reason || 'SMS delivery failed';
        throw new InternalServerErrorException(
          `Unable to send OTP via SMS: ${reason}`,
        );
      }
    }

    return results;
  }
}
