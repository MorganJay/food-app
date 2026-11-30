import { JwtService } from '@nestjs/jwt';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';

import { OtpService } from '../otp/otp.service';
import { RegisterDto } from './dto/register.dto';
import { UsersService } from '../users/users.service';
import { OtpDeliveryService } from './otp-delivery.service';
import { UserRole } from '../schemas/User.schema';
import { isBcryptHash, verifyPassword } from '../common/password.util';
import { VendorsService } from 'src/vendors/vendors.service';

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private vendorsService: VendorsService,
    private jwtService: JwtService,
    private otpService: OtpService,
    private otpDelivery: OtpDeliveryService,
  ) {}

  async validateUser(username: string, pass: string): Promise<any> {
    const user = await this.usersService.findOne(username);

    if (!user) {
      return null;
    }

    this.assertAccountEnabled(user);

    if (!user.isPhoneVerified) {
      throw new BadRequestException(
        'Phone number not verified. Please verify your OTP first.',
      );
    }

    if (user.role === UserRole.CONSUMER) {
      throw new UnauthorizedException(
        'Consumers must sign in with POST /auth/verify-otp, not password login.',
      );
    }

    if (!(await verifyPassword(pass, user.password))) {
      return null;
    }

    if (user.password && !isBcryptHash(user.password)) {
      await this.usersService.rehashPasswordToBcrypt(user._id.toString(), pass);
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...result } = user as any;
    return result;
  }

  async login(user: any) {
    if (user.role === UserRole.VENDOR) {
      const vendorProfile = await this.vendorsService
        .findById(user._id.toString())
        .catch(() => null);

      if (!vendorProfile) {
        // Auto-generate the missing merchant shell for this legacy user
        await this.vendorsService.createVendor(user._id.toString(), {
          businessName: `${user.username}'s Kitchen`,
          description: 'Welcome to my store!',
          location: undefined,
        });
      }
    }
    const payload = {
      username: user.username,
      phoneNumber: user.phoneNumber,
      sub: user._id.toString(),
      role: user.role,
    };
    return {
      access_token: this.jwtService.sign(payload),
    };
  }

  async register(dto: RegisterDto) {
    const existingPhoneUser = await this.usersService.findByPhoneNumber(
      dto.phoneNumber,
    );

    if (existingPhoneUser) {
      return this.continuePendingRegistration(existingPhoneUser, dto.role);
    }

    const existingUser = await this.usersService.findDuplicate(dto);

    if (existingUser) {
      if (existingUser.phoneNumber === dto.phoneNumber) {
        return this.continuePendingRegistration(existingUser, dto.role);
      }
      throw new BadRequestException('User already exists');
    }

    const recently = await this.otpService.lastSentWithin(dto.phoneNumber, 60);
    if (recently) {
      throw new BadRequestException(
        'Please wait before requesting another code',
      );
    }

    let newUser;
    try {
      newUser = await this.usersService.createByPhoneNumber(
        dto.phoneNumber,
        dto,
      );
    } catch (error) {
      if (!this.isDuplicateKeyError(error)) throw error;

      const concurrentUser = await this.usersService.findByPhoneNumber(
        dto.phoneNumber,
      );
      if (!concurrentUser) {
        throw new BadRequestException('User already exists');
      }
      return this.continuePendingRegistration(concurrentUser, dto.role);
    }

    if (dto.role === UserRole.VENDOR) {
      const shortPhone = dto.phoneNumber.slice(-4);
      const uniquePlaceholderName = `${dto.username}'s Kitchen (${shortPhone})`;

      await this.vendorsService.createVendor(newUser.id, {
        businessName: uniquePlaceholderName,
        description: 'Welcome to my store!',
        location: undefined,
      });
    }

    return this.createAndSendOtp(
      { phoneNumber: dto.phoneNumber, email: dto.email },
      'Registration started. OTP sent. Please verify your phone number using it.',
    );
  }

  async resendOtp(phoneNumber: string, expectedRole?: UserRole) {
    const user = await this.usersService.findByPhoneNumber(phoneNumber);
    if (!user) throw new BadRequestException('User not found');
    this.assertAccountEnabled(user);
    this.assertExpectedRole(user.role, expectedRole);

    const recently = await this.otpService.lastSentWithin(phoneNumber, 60);
    if (recently)
      throw new BadRequestException(
        'Please wait before requesting another code',
      );

    return this.createAndSendOtp(
      { phoneNumber: user.phoneNumber, email: user.email },
      'OTP resent',
      true,
    );
  }

  async sendVerificationCode(phoneNumber: string, expectedRole?: UserRole) {
    const user = await this.usersService.findByPhoneNumber(phoneNumber);
    if (!user) throw new BadRequestException('User not found');
    this.assertAccountEnabled(user);
    this.assertExpectedRole(user.role, expectedRole);

    const recently = await this.otpService.lastSentWithin(phoneNumber, 60);
    if (recently)
      throw new BadRequestException(
        'Please wait before requesting another code',
      );

    return this.createAndSendOtp(
      { phoneNumber: user.phoneNumber, email: user.email },
      'Verification code sent',
      true,
    );
  }

  async verifyOtp(phoneNumber: string, code: string, expectedRole?: UserRole) {
    const existingUser = await this.usersService.findByPhoneNumber(phoneNumber);
    if (!existingUser) throw new BadRequestException('User not found');
    this.assertAccountEnabled(existingUser);
    this.assertExpectedRole(existingUser.role, expectedRole);

    await this.otpService.verify(phoneNumber, code);

    const user = await this.usersService.verifyPhoneNumber(phoneNumber);

    const payload = {
      sub: user.id,
      role: user.role,
      username: user.username,
      phoneNumber: user.phoneNumber,
    };
    const accessToken = await this.jwtService.signAsync(payload);

    return { accessToken, user };
  }

  async requestPasswordReset(phoneNumber: string) {
    const user = await this.usersService.findByPhoneNumber(phoneNumber);
    if (!user) throw new BadRequestException('User not found');
    this.assertAccountEnabled(user);

    const recently = await this.otpService.lastSentWithin(phoneNumber, 60);
    if (recently)
      throw new BadRequestException(
        'Please wait before requesting another code',
      );

    return this.createAndSendOtp(
      { phoneNumber: user.phoneNumber, email: user.email },
      'Password reset code sent',
      true,
    );
  }

  private async continuePendingRegistration(
    user: {
      phoneNumber: string;
      email: string;
      role: UserRole;
      isPhoneVerified?: boolean;
      isActive?: boolean;
      isDeleted?: boolean;
    },
    expectedRole: UserRole,
  ) {
    this.assertExpectedRole(user.role, expectedRole);
    this.assertAccountEnabled(user);

    if (user.isPhoneVerified) {
      throw new ConflictException(
        'This phone number is already registered. Please log in.',
      );
    }

    const recentlyResent = await this.otpService.lastResendWithin(
      user.phoneNumber,
      60,
    );
    if (recentlyResent) {
      throw new BadRequestException(
        'An OTP was just sent. Please verify your phone number using the most recent OTP.',
      );
    }

    return this.createAndSendOtp(
      { phoneNumber: user.phoneNumber, email: user.email },
      'Registration is pending. A new OTP was sent; please verify your phone number using it.',
      true,
    );
  }

  private async createAndSendOtp(
    recipient: { phoneNumber: string; email: string },
    message: string,
    isResend = false,
  ) {
    const code = await this.otpService.create(recipient.phoneNumber);
    const deliveryResult = await this.otpDelivery.sendOtp(recipient, code);
    if (isResend) {
      await this.otpService.markResendSent(recipient.phoneNumber, code);
    }
    return this.otpResponse(message, code, deliveryResult);
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }

  private otpResponse(message: string, code: string, deliveryResult: any) {
    if (
      deliveryResult &&
      !Array.isArray(deliveryResult) &&
      deliveryResult.mode === 'RESPONSE'
    ) {
      return { message, otp: code };
    }

    return { message };
  }

  private assertAccountEnabled(user: {
    isActive?: boolean;
    isDeleted?: boolean;
  }) {
    if (user.isDeleted || user.isActive === false) {
      throw new UnauthorizedException('This account is inactive');
    }
  }

  private assertExpectedRole(actualRole: string, expectedRole?: UserRole) {
    if (!expectedRole || actualRole === expectedRole) return;
    this.throwRoleMismatch(actualRole, expectedRole);
  }

  private throwRoleMismatch(actualRole: string, expectedRole: UserRole): never {
    if (actualRole === UserRole.CONSUMER && expectedRole === UserRole.VENDOR) {
      throw new BadRequestException(
        'This phone number is registered as a Customer. Please log in through the Customer app or complete Vendor onboarding first.',
      );
    }

    const roleName = actualRole[0].toUpperCase() + actualRole.slice(1);
    throw new BadRequestException(
      `This phone number is registered as a ${roleName}. Please use that account instead.`,
    );
  }

  async resetPassword(phoneNumber: string, code: string, newPassword: string) {
    await this.otpService.verify(phoneNumber, code);
    return this.usersService.setPassword(phoneNumber, newPassword);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    return this.usersService.changePassword(
      userId,
      currentPassword,
      newPassword,
    );
  }

  async verifyOTP(phoneNumber: string, code: string): Promise<boolean> {
    const isOTPFound = await this.otpService.doesPhoneWithOtpExist(
      phoneNumber,
      code,
    );
    return isOTPFound;
  }
}
