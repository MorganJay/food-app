import { ConfigService } from '@nestjs/config';
import { InfobipProvider } from './infobip.provider';
import { SmsProvider } from '../interfaces/sms-provider.interface';
import { TermiiSmsProvider } from './termii.provider';

export function createSmsProvider(
  configService: ConfigService,
  infobipProvider: InfobipProvider,
): SmsProvider {
  const providerName = (configService.get<string>('SMS_PROVIDER') || 'INFOBIP')
    .trim()
    .toUpperCase();

  if (providerName === 'INFOBIP') return infobipProvider;
  if (providerName === 'TERMII') return new TermiiSmsProvider(configService);

  throw new Error(`Unsupported SMS_PROVIDER: ${providerName}`);
}
