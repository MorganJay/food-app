import { OtpDeliveryService } from './otp-delivery.service';
import { TermiiSmsProvider } from './sms/termii.provider';

describe('OtpDeliveryService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('defaults to RESPONSE mode and never calls providers', async () => {
    const mockConfig: any = {
      get: jest.fn().mockReturnValue(undefined),
    };

    const smsSpy = jest.spyOn(TermiiSmsProvider.prototype, 'sendOtp');

    const svc = new OtpDeliveryService(mockConfig);
    const result = await svc.sendOtp(
      { phoneNumber: '+1000000000', email: 'a@b.com' },
      '123456',
    );

    expect(result).toEqual({ mode: 'RESPONSE', code: '123456' });
    expect(smsSpy).not.toHaveBeenCalled();
  });

  it('sends OTPs through SMS only and never returns the OTP', async () => {
    const mockConfig: any = {
      get: jest.fn((key: string) => {
        if (key === 'SMS_PROVIDER') return 'TERMII';
        if (key === 'OTP_CHANNELS') return 'SMS,EMAIL,WHATSAPP';
        if (key === 'OTP_DELIVERY_MODE') return 'SMS';
        return undefined;
      }),
    };

    const termiiSpy = jest
      .spyOn(TermiiSmsProvider.prototype, 'sendOtp')
      .mockResolvedValue({ success: true, messageId: 'termii-1' });
    const svc = new OtpDeliveryService(mockConfig);
    const result = await svc.sendOtp(
      { phoneNumber: '+1000000000', email: 'a@b.com' },
      '999999',
    );

    expect(termiiSpy).toHaveBeenCalledWith('+1000000000', '999999');
    expect(result).toEqual([
      { success: true, messageId: 'termii-1', channel: 'sms' },
    ]);
    expect(JSON.stringify(result)).not.toContain('999999');
  });

  it('rejects email-only OTP delivery without contacting Infobip', async () => {
    const mockConfig: any = {
      get: jest.fn((key: string) => {
        if (key === 'SMS_PROVIDER') return 'TERMII';
        if (key === 'OTP_CHANNELS') return 'EMAIL';
        if (key === 'OTP_DELIVERY_MODE') return 'SMS';
        return undefined;
      }),
    };
    const svc = new OtpDeliveryService(mockConfig);
    await expect(
      svc.sendOtp({ phoneNumber: '+1000000000', email: 'a@b.com' }, '123456'),
    ).rejects.toThrow('Unable to deliver OTP');
  });
});
