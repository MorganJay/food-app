import { ConfigService } from '@nestjs/config';
import { formatOtpMessage } from '../otp-message';
import { TermiiSmsProvider } from './termii.provider';

describe('TermiiSmsProvider', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uses the configured sender ID in the SMS request', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ message_id: 'termii-message-1' }),
    } as Response);
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'TERMII_API_KEY') return 'test-api-key';
        if (key === 'TERMII_SENDER_ID') return 'OE Alert';
        return undefined;
      }),
    } as unknown as ConfigService;

    const provider = new TermiiSmsProvider(configService);
    const result = await provider.sendOtp('+2348012345678', '123456');

    expect(result).toEqual({
      success: true,
      messageId: 'termii-message-1',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.ng.termii.com/api/sms/send',
      expect.objectContaining({
        body: expect.stringContaining('"from":"OE Alert"'),
      }),
    );
    expect(fetchSpy.mock.calls[0][1]?.body).toContain(
      formatOtpMessage('123456'),
    );
  });
});
