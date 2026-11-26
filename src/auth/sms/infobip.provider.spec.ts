import { ConfigService } from '@nestjs/config';
import { formatOtpMessage } from '../otp-message';
import { InfobipProvider } from './infobip.provider';

describe('InfobipProvider OTP message', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends the requested OTP copy', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ messageId: 'infobip-message-1' }] }),
    } as Response);
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'INFOBIP_API_KEY') return 'test-api-key';
        if (key === 'INFOBIP_SMS_SENDER_ID') return 'Chopbaze';
        return undefined;
      }),
    } as unknown as ConfigService;

    const provider = new InfobipProvider(configService);
    await provider.sendOtp('+2348012345678', '123456');

    const fetchCall = jest.mocked(globalThis.fetch).mock.calls[0];
    const body = JSON.parse(fetchCall[1]?.body as string);
    expect(body.messages[0].content.text).toBe(formatOtpMessage('123456'));
  });
});
