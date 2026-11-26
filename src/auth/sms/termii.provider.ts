import {
  Injectable,
  Inject,
  Logger,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SmsProvider } from '../interfaces/sms-provider.interface';
import { formatOtpMessage } from '../otp-message';

@Injectable()
export class TermiiSmsProvider implements SmsProvider {
  private readonly logger = new Logger(TermiiSmsProvider.name);
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly senderId: string;

  constructor(@Inject(ConfigService) private configService: ConfigService) {
    this.apiKey = this.configService.get<string>('TERMII_API_KEY') || '';
    this.baseUrl = (
      this.configService.get<string>('TERMII_BASE_URL') ||
      'https://api.ng.termii.com/api'
    ).replace(/\/$/, '');
    this.senderId =
      this.configService.get<string>('TERMII_SENDER_ID') || 'OE Alert';
  }

  async sendOtp(phone: string, code: string) {
    return this.sendSms(phone, formatOtpMessage(code));
  }

  async sendSms(phone: string, message: string) {
    if (!this.apiKey) {
      this.logger.error('TERMII_API_KEY is not configured');
      return { success: false, reason: 'No API key configured' };
    }

    try {
      const response = await fetch(`${this.baseUrl}/sms/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: this.apiKey,
          to: phone,
          from: this.senderId,
          sms: message,
          type: 'plain',
          channel: 'dnd',
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new BadRequestException(result.message || 'Failed to send SMS');
      }

      if (!result.message_id) {
        throw new BadRequestException('SMS failed: No message ID returned');
      }

      this.logger.log(`Termii accepted SMS; messageId=${result.message_id}`);
      return { success: true, messageId: result.message_id };
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }
      this.logger.error(
        `Termii SMS request failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
      throw new InternalServerErrorException(
        error instanceof Error ? error.message : 'SMS delivery failed',
      );
    }
  }
}
