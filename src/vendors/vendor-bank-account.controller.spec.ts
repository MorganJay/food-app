import { Test, TestingModule } from '@nestjs/testing';
import { VendorBankAccountController } from './vendor-bank-account.controller';
import { VendorBankAccountService } from './vendor-bank-account.service';
import { JwtAuthGuard } from '../auth/strategies/jwt.strategy';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../schemas/User.schema';

describe('VendorBankAccountController', () => {
  let controller: VendorBankAccountController;
  let accountService: { findAllByVendorIdForAdmin: jest.Mock };

  beforeEach(async () => {
    accountService = {
      findAllByVendorIdForAdmin: jest.fn().mockResolvedValue([]),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [VendorBankAccountController],
      providers: [
        { provide: VendorBankAccountService, useValue: accountService },
        { provide: JwtAuthGuard, useValue: { canActivate: () => true } },
        { provide: RolesGuard, useValue: { canActivate: () => true } },
      ],
    }).compile();

    controller = module.get<VendorBankAccountController>(
      VendorBankAccountController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates vendor account lookups by vendor ID to the admin service path', async () => {
    const vendorId = '507f1f77bcf86cd799439011';

    await expect(controller.findAllForAdmin(vendorId)).resolves.toEqual([]);

    expect(accountService.findAllByVendorIdForAdmin).toHaveBeenCalledWith(
      vendorId,
    );
    expect(Reflect.getMetadata('roles', controller.findAllForAdmin)).toEqual([
      UserRole.ADMIN,
    ]);
  });
});
