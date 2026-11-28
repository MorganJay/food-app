import { AuthService } from './auth.service';
import { UserRole } from '../schemas/User.schema';

describe('AuthService register', () => {
  let auth: AuthService;
  let usersService: any;
  let otpService: any;
  let otpDelivery: any;

  beforeEach(() => {
    usersService = {
      findDuplicate: jest.fn().mockResolvedValue(null),
      createByPhoneNumber: jest.fn().mockResolvedValue({ id: 'u1' }),
      findByPhoneNumber: jest.fn().mockResolvedValue(null),
    };

    const vendorsService: any = {
      createVendor: jest.fn().mockResolvedValue({}),
    };

    const jwtService: any = {};

    otpService = {
      lastSentWithin: jest.fn().mockResolvedValue(false),
      create: jest.fn().mockResolvedValue('555555'),
      verify: jest.fn().mockResolvedValue(true),
    };

    otpDelivery = {
      sendOtp: jest
        .fn()
        .mockResolvedValue({ mode: 'RESPONSE', code: '555555' }),
    };

    auth = new AuthService(
      usersService,
      vendorsService,
      jwtService,
      otpService,
      otpDelivery,
    );
  });

  it('returns OTP in registration response only when RESPONSE mode is active', async () => {
    const dto: any = {
      phoneNumber: '+100',
      username: 'u',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    };
    const result = await auth.register(dto);
    expect(result).toEqual({ message: 'OTP sent', otp: '555555' });
    expect(otpDelivery.sendOtp).toHaveBeenCalled();
  });

  it('does not include OTP in registration response for SMS/email delivery', async () => {
    otpDelivery.sendOtp.mockResolvedValue([
      { channel: 'sms', success: true },
      { channel: 'email', success: true },
    ]);

    const result = await auth.register({
      phoneNumber: '+100',
      username: 'u',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    } as any);

    expect(result).toEqual({ message: 'OTP sent' });
  });

  it('rejects registering an existing phone number under another role before sending OTP', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      phoneNumber: '+100',
      role: UserRole.CONSUMER,
    });

    await expect(
      auth.register({
        phoneNumber: '+100',
        username: 'vendor',
        firstName: 'Vendor',
        lastName: 'Test',
        email: 'vendor@example.com',
        role: UserRole.VENDOR,
      } as any),
    ).rejects.toThrow('Please log in through the Customer app');

    expect(usersService.createByPhoneNumber).not.toHaveBeenCalled();
    expect(otpService.create).not.toHaveBeenCalled();
    expect(otpDelivery.sendOtp).not.toHaveBeenCalled();
  });

  it('rejects vendor OTP requests for customer accounts before creating or sending OTP', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      phoneNumber: '+100',
      role: UserRole.CONSUMER,
    });

    await expect(
      auth.sendVerificationCode('+100', UserRole.VENDOR),
    ).rejects.toThrow('Please log in through the Customer app');

    expect(otpService.create).not.toHaveBeenCalled();
    expect(otpDelivery.sendOtp).not.toHaveBeenCalled();
  });

  it('allows legacy resend requests without a role field', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    });

    await expect(auth.resendOtp('+100')).resolves.toEqual({
      message: 'OTP resent',
      otp: '555555',
    });
    expect(otpDelivery.sendOtp).toHaveBeenCalled();
  });

  it('does not send OTP to a deleted or inactive account', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isActive: false,
      isDeleted: true,
    });

    await expect(auth.resendOtp('+100')).rejects.toThrow(
      'This account is inactive',
    );
    expect(otpService.create).not.toHaveBeenCalled();
    expect(otpDelivery.sendOtp).not.toHaveBeenCalled();
  });

  it('omits OTP from resend, verification, and password-reset responses in delivery mode', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    });
    otpDelivery.sendOtp.mockResolvedValue([{ channel: 'sms', success: true }]);

    await expect(auth.resendOtp('+100', UserRole.CONSUMER)).resolves.toEqual({
      message: 'OTP resent',
    });
    await expect(
      auth.sendVerificationCode('+100', UserRole.CONSUMER),
    ).resolves.toEqual({ message: 'Verification code sent' });
    await expect(auth.requestPasswordReset('+100')).resolves.toEqual({
      message: 'Password reset code sent',
    });
  });

  it('checks role before consuming an OTP during verification', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      phoneNumber: '+100',
      role: UserRole.CONSUMER,
    });

    await expect(
      auth.verifyOtp('+100', '123456', UserRole.VENDOR),
    ).rejects.toThrow('Please log in through the Customer app');
    expect(otpService.verify).not.toHaveBeenCalled();
  });
});
