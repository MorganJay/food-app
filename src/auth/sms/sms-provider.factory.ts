import { ConfigService } from '@nestjs/config';
import { SmsProvider } from '../interfaces/sms-provider.interface';
import { TermiiSmsProvider } from './termii.provider';

export function createSmsProvider(configService: ConfigService): SmsProvider {
  const providerName = (configService.get<string>('SMS_PROVIDER') || 'TERMII')
    .trim()
    .toUpperCase();

  if (providerName === 'TERMII') return new TermiiSmsProvider(configService);

  throw new Error(`Unsupported SMS_PROVIDER: ${providerName}`);
}
