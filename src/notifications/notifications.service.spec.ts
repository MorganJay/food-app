import { ConfigService } from '@nestjs/config';
import { InfobipProvider } from '../auth/sms/infobip.provider';
import { TermiiSmsProvider } from '../auth/sms/termii.provider';
import { NotificationsService } from './notifications.service';

describe('NotificationsService SMS', () => {
  let service: NotificationsService;
  let sendSms: jest.SpyInstance;
  let configService: ConfigService;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string) =>
        key === 'SMS_PROVIDER' ? 'INFOBIP' : 'configured',
      ),
    } as unknown as ConfigService;
    service = new NotificationsService(configService);
    sendSms = jest.spyOn(InfobipProvider.prototype, 'sendSms');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes valid phone numbers before calling Infobip', async () => {
    sendSms.mockResolvedValue({ success: true, messageId: 'message-1' });

    await service.sendSms({
      to: ' +234 (801) 234-5678 ',
      message: 'Order ORD-1 was accepted.',
      eventType: 'OrderAcceptedEvent',
      recipientId: 'consumer-1',
    });

    expect(sendSms).toHaveBeenCalledWith(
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
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('reports Infobip failures to the caller for contextual handling', async () => {
    sendSms.mockRejectedValue(new Error('Infobip unavailable'));

    await expect(
      service.sendSms({
        to: '+2348012345678',
        message: 'Order ORD-1 was accepted.',
        eventType: 'OrderAcceptedEvent',
        recipientId: 'consumer-1',
      }),
    ).rejects.toThrow('Infobip unavailable');
  });

  it('routes transactional SMS to Termii when configured', async () => {
    const termiiSendSms = jest
      .spyOn(TermiiSmsProvider.prototype, 'sendSms')
      .mockResolvedValue({ success: true, messageId: 'termii-1' });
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
    expect(sendSms).not.toHaveBeenCalled();
  });
});
