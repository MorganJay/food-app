import { formatOtpMessage } from './otp-message';

describe('formatOtpMessage', () => {
  it('uses the standard verification message with a 10-minute expiry', () => {
    expect(formatOtpMessage('123456')).toBe(
      'Your Chopbaze verification code is 123456. This code expires in 10 minutes. Do not share with anyone.',
    );
  });
});
