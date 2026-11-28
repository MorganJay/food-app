import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserRole } from '../../schemas/User.schema';
import { ResendOtpDto } from './otp.dto';

describe('ResendOtpDto', () => {
  it('accepts requests from older clients that omit role', async () => {
    const dto = plainToInstance(ResendOtpDto, {
      phoneNumber: '+2348012345678',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('normalizes customer to the stored consumer role', async () => {
    const dto = plainToInstance(ResendOtpDto, {
      phoneNumber: '+2348012345678',
      role: 'Customer',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto.role).toBe(UserRole.CONSUMER);
  });
});
