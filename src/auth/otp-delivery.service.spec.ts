import { OtpDeliveryService } from './otp-delivery.service';
import { InfobipProvider } from './sms/infobip.provider';

describe('OtpDeliveryService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('defaults to RESPONSE mode and never calls providers', async () => {
    const mockConfig: any = {
      get: jest.fn().mockReturnValue(undefined),
    };

    const smsSpy = jest
      .spyOn(InfobipProvider.prototype, 'sendOtp')
      .mockResolvedValue({ success: true, messageId: 'm1' } as any);
    const emailSpy = jest
      .spyOn(InfobipProvider.prototype, 'sendEmailOtp')
      .mockResolvedValue({ success: true, messageId: 'e1' } as any);

    const svc = new OtpDeliveryService(mockConfig);
    const result = await svc.sendOtp(
      { phoneNumber: '+1000000000', email: 'a@b.com' },
      '123456',
    );

    expect(result).toEqual({ mode: 'RESPONSE', code: '123456' });
    expect(smsSpy).not.toHaveBeenCalled();
    expect(emailSpy).not.toHaveBeenCalled();
  });

  it('sends through SMS and email in delivery mode and never returns the OTP', async () => {
    const mockConfig: any = {
      get: jest.fn((key: string) => {
        if (key === 'OTP_CHANNELS') return 'SMS,EMAIL,WHATSAPP';
        if (key === 'OTP_DELIVERY_MODE') return 'SMS';
        return undefined;
      }),
    };

    const smsSpy = jest
      .spyOn(InfobipProvider.prototype, 'sendOtp')
      .mockResolvedValue({ success: true, messageId: 'msg-1' });
    const emailSpy = jest
      .spyOn(InfobipProvider.prototype, 'sendEmailOtp')
      .mockResolvedValue({ success: true, messageId: 'email-1', details: {} });
    const whatsappSpy = jest.spyOn(
      InfobipProvider.prototype,
      'sendWhatsAppOtp',
    );

    const svc = new OtpDeliveryService(mockConfig);
    const result = await svc.sendOtp(
      { phoneNumber: '+1000000000', email: 'a@b.com' },
      '999999',
    );

    expect(smsSpy).toHaveBeenCalled();
    expect(emailSpy).toHaveBeenCalled();
    expect(whatsappSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('999999');
  });
});
