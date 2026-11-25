import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsPhoneNumber, IsString, Length } from 'class-validator';
import { UserRole } from '../../schemas/User.schema';

export class VerifyOtpDto {
  @ApiProperty({
    example: '+2348012345678',
    description: 'User phone number used during registration',
  })
  @IsPhoneNumber()
  phoneNumber: string;

  @ApiProperty({ enum: UserRole, example: UserRole.CONSUMER })
  @IsEnum(UserRole)
  role: UserRole;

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

  @ApiProperty({ enum: UserRole, example: UserRole.CONSUMER })
  @IsEnum(UserRole)
  role: UserRole;
}

export class SendVerificationCodeDto {
  @ApiProperty({
    example: '+2348012345678',
    description: 'User phone number to send a verification code to',
  })
  @IsPhoneNumber()
  phoneNumber: string;

  @ApiProperty({ enum: UserRole, example: UserRole.VENDOR })
  @IsEnum(UserRole)
  role: UserRole;
}
