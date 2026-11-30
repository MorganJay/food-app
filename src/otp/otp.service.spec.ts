import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { OtpService } from './otp.service';
import { Otp } from '../schemas/Otp.schema';

describe('OtpService', () => {
  let service: OtpService;
  let otpModel: {
    create: jest.Mock;
    findOne: jest.Mock;
    updateOne: jest.Mock;
  };

  beforeEach(async () => {
    otpModel = {
      create: jest.fn().mockResolvedValue({}),
      findOne: jest.fn(),
      updateOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ matchedCount: 1 }),
      }),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OtpService,
        {
          provide: getModelToken(Otp.name),
          useValue: otpModel,
        },
      ],
    }).compile();

    service = module.get<OtpService>(OtpService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates OTPs without marking them as successfully resent', async () => {
    await service.create('+100');

    expect(otpModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+100' }),
    );
    expect(otpModel.create.mock.calls[0][0]).not.toHaveProperty('isResend');
  });

  it('marks an OTP as resent only after delivery succeeds', async () => {
    await service.markResendSent('+100', '555555');

    expect(otpModel.updateOne).toHaveBeenCalledWith(
      { phone: '+100', code: '555555' },
      { $set: { isResend: true } },
    );
  });

  it('checks whether a resend was sent within the requested cooldown', async () => {
    const exec = jest.fn().mockResolvedValue({ _id: 'otp-1' });
    otpModel.findOne.mockReturnValue({ exec });

    await expect(service.lastResendWithin('+100', 60)).resolves.toBe(true);

    expect(otpModel.findOne).toHaveBeenCalledWith({
      phone: '+100',
      isResend: true,
      createdAt: { $gte: expect.any(Date) },
    });
  });
});
