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
      lastResendWithin: jest.fn().mockResolvedValue(false),
      create: jest.fn().mockResolvedValue('555555'),
      markResendSent: jest.fn().mockResolvedValue(undefined),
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

  it('starts registration and tells the user to verify their phone', async () => {
    const dto: any = {
      phoneNumber: '+100',
      username: 'u',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    };
    const result = await auth.register(dto);
    expect(result).toEqual({
      message:
        'Registration started. OTP sent. Please verify your phone number using it.',
      otp: '555555',
    });
    expect(otpDelivery.sendOtp).toHaveBeenCalled();
    expect(otpService.create).toHaveBeenCalledWith('+100');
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

    expect(result).toEqual({
      message:
        'Registration started. OTP sent. Please verify your phone number using it.',
    });
  });

  it('resends an OTP when the same phone retries an unverified registration', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: false,
      isActive: true,
    });
    const result = await auth.register({
      phoneNumber: '+100',
      username: 'u',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    } as any);

    expect(result).toEqual({
      message:
        'Registration is pending. A new OTP was sent; please verify your phone number using it.',
      otp: '555555',
    });
    expect(usersService.createByPhoneNumber).not.toHaveBeenCalled();
    expect(otpService.create).toHaveBeenCalledWith('+100');
    expect(otpService.markResendSent).toHaveBeenCalledWith('+100', '555555');
    expect(otpDelivery.sendOtp).toHaveBeenCalledWith(
      { phoneNumber: '+100', email: 'a@b.com' },
      '555555',
    );
  });

  it('resumes registration after OTP delivery fails after the user was saved', async () => {
    const pendingUser = {
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: false,
      isActive: true,
    };
    usersService.findByPhoneNumber
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(pendingUser);
    otpDelivery.sendOtp
      .mockRejectedValueOnce(new Error('SMS provider timeout'))
      .mockResolvedValueOnce({ mode: 'RESPONSE', code: '555555' });
    const dto = {
      phoneNumber: '+100',
      username: 'u',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
    } as any;

    await expect(auth.register(dto)).rejects.toThrow('SMS provider timeout');
    await expect(auth.register(dto)).resolves.toMatchObject({
      message:
        'Registration is pending. A new OTP was sent; please verify your phone number using it.',
      otp: '555555',
    });

    expect(usersService.createByPhoneNumber).toHaveBeenCalledTimes(1);
    expect(otpService.create).toHaveBeenNthCalledWith(1, '+100');
    expect(otpService.create).toHaveBeenNthCalledWith(2, '+100');
    expect(otpService.markResendSent).toHaveBeenCalledTimes(1);
  });

  it('does not resend automatically when a retry OTP was sent within the last minute', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: false,
    });
    otpService.lastResendWithin.mockResolvedValue(true);

    await expect(
      auth.register({
        phoneNumber: '+100',
        username: 'u',
        email: 'a@b.com',
        role: UserRole.CONSUMER,
      } as any),
    ).rejects.toThrow(
      'Please verify your phone number using the most recent OTP',
    );

    expect(otpService.create).not.toHaveBeenCalled();
    expect(otpDelivery.sendOtp).not.toHaveBeenCalled();
  });

  it('does not start the resend cooldown when OTP delivery fails', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: false,
    });
    otpDelivery.sendOtp.mockRejectedValue(new Error('SMS provider timeout'));

    await expect(
      auth.register({
        phoneNumber: '+100',
        username: 'u',
        email: 'a@b.com',
        role: UserRole.CONSUMER,
      } as any),
    ).rejects.toThrow('SMS provider timeout');

    expect(otpService.markResendSent).not.toHaveBeenCalled();
  });

  it('directs verified duplicate accounts to log in', async () => {
    usersService.findByPhoneNumber.mockResolvedValue({
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: true,
    });

    await expect(
      auth.register({
        phoneNumber: '+100',
        username: 'u',
        email: 'a@b.com',
        role: UserRole.CONSUMER,
      } as any),
    ).rejects.toThrow(
      'This phone number is already registered. Please log in.',
    );

    expect(otpService.create).not.toHaveBeenCalled();
    expect(otpDelivery.sendOtp).not.toHaveBeenCalled();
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

  it('recovers a concurrent same-phone registration after the unique index rejects one request', async () => {
    const pendingUser = {
      id: 'u1',
      phoneNumber: '+100',
      email: 'a@b.com',
      role: UserRole.CONSUMER,
      isPhoneVerified: false,
    };
    usersService.findByPhoneNumber
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(pendingUser);
    usersService.createByPhoneNumber.mockRejectedValueOnce({ code: 11000 });

    await expect(
      auth.register({
        phoneNumber: '+100',
        username: 'u',
        email: 'a@b.com',
        role: UserRole.CONSUMER,
      } as any),
    ).resolves.toMatchObject({
      message:
        'Registration is pending. A new OTP was sent; please verify your phone number using it.',
    });

    expect(usersService.createByPhoneNumber).toHaveBeenCalledTimes(1);
    expect(otpService.create).toHaveBeenCalledWith('+100');
    expect(otpService.markResendSent).toHaveBeenCalledWith('+100', '555555');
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
