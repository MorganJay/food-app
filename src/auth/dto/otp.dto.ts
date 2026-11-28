import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsPhoneNumber,
  IsString,
  Length,
} from 'class-validator';
import { UserRole } from '../../schemas/User.schema';

function normalizeRole(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const role = value.trim().toLowerCase();
  return role === 'customer' ? UserRole.CONSUMER : role;
}

export class VerifyOtpDto {
  @ApiProperty({
    example: '+2348012345678',
    description: 'User phone number used during registration',
  })
  @IsPhoneNumber()
  phoneNumber: string;

  @ApiPropertyOptional({ enum: UserRole, example: UserRole.CONSUMER })
  @IsOptional()
  @Transform(({ value }) => normalizeRole(value))
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiProperty({
    example: '123456',
    description: '6-digit OTP code sent to the user',
    minLength: 6,
    maxLength: 6,
  })
  @IsString()
  @Length(6, 6)
  code: string;
}

export class ResendOtpDto {
  @ApiProperty({
    example: '+2348012345678',
    description: 'User phone number to resend OTP to',
  })
  @IsPhoneNumber()
  phoneNumber: string;

  @ApiPropertyOptional({ enum: UserRole, example: UserRole.CONSUMER })
  @IsOptional()
  @Transform(({ value }) => normalizeRole(value))
  @IsEnum(UserRole)
  role?: UserRole;
}

export class SendVerificationCodeDto {
  @ApiProperty({
    example: '+2348012345678',
    description: 'User phone number to send a verification code to',
  })
  @IsPhoneNumber()
  phoneNumber: string;

  @ApiPropertyOptional({ enum: UserRole, example: UserRole.VENDOR })
  @IsOptional()
  @Transform(({ value }) => normalizeRole(value))
  @IsEnum(UserRole)
  role?: UserRole;
}
