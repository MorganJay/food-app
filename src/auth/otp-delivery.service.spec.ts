import { OtpDeliveryService } from './otp-delivery.service';
import { InfobipProvider } from './sms/infobip.provider';
import { TermiiSmsProvider } from './sms/termii.provider';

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

  it('routes OTP SMS through Termii while keeping OTP email on Infobip', async () => {
    const mockConfig: any = {
      get: jest.fn((key: string) => {
        if (key === 'SMS_PROVIDER') return 'TERMII';
        if (key === 'OTP_CHANNELS') return 'SMS,EMAIL';
        if (key === 'OTP_DELIVERY_MODE') return 'SMS';
        return undefined;
      }),
    };
    const termiiSendOtp = jest
      .spyOn(TermiiSmsProvider.prototype, 'sendOtp')
      .mockResolvedValue({ success: true, messageId: 'termii-1' });
    const infobipSendOtp = jest
      .spyOn(InfobipProvider.prototype, 'sendOtp')
      .mockResolvedValue({ success: true, messageId: 'infobip-sms-1' });
    const infobipSendEmailOtp = jest
      .spyOn(InfobipProvider.prototype, 'sendEmailOtp')
      .mockResolvedValue({
        success: true,
        messageId: 'infobip-email-1',
      } as any);

    const svc = new OtpDeliveryService(mockConfig);
    await svc.sendOtp(
      { phoneNumber: '+1000000000', email: 'a@b.com' },
      '123456',
    );

    expect(termiiSendOtp).toHaveBeenCalledWith('+1000000000', '123456');
    expect(infobipSendOtp).not.toHaveBeenCalled();
    expect(infobipSendEmailOtp).toHaveBeenCalledWith('a@b.com', '123456');
  });
});
