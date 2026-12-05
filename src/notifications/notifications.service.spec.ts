import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { TermiiSmsProvider } from '../auth/sms/termii.provider';
import { NotificationsService } from './notifications.service';

describe('NotificationsService SMS', () => {
  let service: NotificationsService;
  let termiiSendSms: jest.SpyInstance;
  let configService: ConfigService;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string) =>
        key === 'SMS_PROVIDER' ? 'TERMII' : 'configured',
      ),
    } as unknown as ConfigService;
    service = new NotificationsService(configService);
    termiiSendSms = jest.spyOn(TermiiSmsProvider.prototype, 'sendSms');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes valid phone numbers before calling Termii', async () => {
    termiiSendSms.mockResolvedValue({
      success: true,
      messageId: 'message-1',
    });

    await service.sendSms({
      to: ' +234 (801) 234-5678 ',
      message: 'Order ORD-1 was accepted.',
      eventType: 'OrderAcceptedEvent',
      recipientId: 'consumer-1',
    });

    expect(termiiSendSms).toHaveBeenCalledWith(
      '+2348012345678',
      'Order ORD-1 was accepted.',
    );
  });

  it('skips invalid phone numbers without calling Infobip', async () => {
    const result = await service.sendSms({
      to: '0801234',
      message: 'Order ORD-1 was accepted.',
      eventType: 'OrderAcceptedEvent',
      recipientId: 'consumer-1',
    });

    expect(result).toEqual({
      success: false,
      reason: 'Invalid phone number',
    });
    expect(termiiSendSms).not.toHaveBeenCalled();
  });

  it('reports Termii failures to the caller for contextual handling', async () => {
    termiiSendSms.mockRejectedValue(new Error('Termii unavailable'));

    await expect(
      service.sendSms({
        to: '+2348012345678',
        message: 'Order ORD-1 was accepted.',
        eventType: 'OrderAcceptedEvent',
        recipientId: 'consumer-1',
      }),
    ).rejects.toThrow('Termii unavailable');
  });

  it('never selects Infobip even if configured', () => {
    expect(
      () =>
        new NotificationsService({
          get: jest.fn((key: string) =>
            key === 'SMS_PROVIDER' ? 'INFOBIP' : 'configured',
          ),
        } as unknown as ConfigService),
    ).toThrow('Unsupported SMS_PROVIDER: INFOBIP');
  });

  it('rejects email and WhatsApp delivery while Infobip is disabled', async () => {
    await expect(
      service.sendEmail({
        to: 'user@example.com',
        subject: 'Test',
        body: 'Test',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(
      service.sendWhatsApp({ to: '+2348012345678', message: 'Test' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('routes transactional SMS through Termii', async () => {
    termiiSendSms.mockResolvedValue({ success: true, messageId: 'termii-1' });
    const termiiService = new NotificationsService({
      get: jest.fn((key: string) =>
        key === 'SMS_PROVIDER' ? 'TERMII' : 'configured',
      ),
    } as unknown as ConfigService);

    await termiiService.sendSms({
      to: '+2348012345678',
      message: 'Order ORD-1 was accepted.',
    });

    expect(termiiSendSms).toHaveBeenCalledWith(
      '+2348012345678',
      'Order ORD-1 was accepted.',
    );
  });
});
