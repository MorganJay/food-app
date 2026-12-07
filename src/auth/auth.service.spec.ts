import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { VendorsService } from '../vendors/vendors.service';
import { OtpService } from '../otp/otp.service';
import { OtpDeliveryService } from './otp-delivery.service';
import { UserRole } from '../schemas/User.schema';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: {} },
        { provide: VendorsService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: OtpService, useValue: {} },
        { provide: OtpDeliveryService, useValue: {} },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a vendor placeholder name without appending phone digits', async () => {
    const usersService = {
      findByPhoneNumber: jest.fn().mockResolvedValue(null),
      findDuplicate: jest.fn().mockResolvedValue(null),
      createByPhoneNumber: jest
        .fn()
        .mockResolvedValue({ id: 'vendor-user-id' }),
    };
    const vendorsService = { createVendor: jest.fn().mockResolvedValue({}) };
    const otpService = {
      lastSentWithin: jest.fn().mockResolvedValue(false),
      create: jest.fn().mockResolvedValue('123456'),
    };
    const otpDelivery = {
      sendOtp: jest.fn().mockResolvedValue({ mode: 'SMS' }),
    };
    const authService = new AuthService(
      usersService as any,
      vendorsService as any,
      {} as any,
      otpService as any,
      otpDelivery as any,
    );

    await authService.register({
      username: 'Adeoluwa',
      firstName: 'Adeoluwa',
      lastName: 'Adebayo',
      phoneNumber: '+2348012340964',
      email: 'adeoluwa@example.com',
      role: UserRole.VENDOR,
    });

    expect(vendorsService.createVendor).toHaveBeenCalledWith(
      'vendor-user-id',
      expect.objectContaining({ businessName: "Adeoluwa's Kitchen" }),
    );
  });
});
