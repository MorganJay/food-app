import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { VendorBankAccountService } from './vendor-bank-account.service';
import { VendorBankAccount } from 'src/schemas/VendorBankAccount.schema';
import { Bank } from 'src/schemas/Bank.schema';
import { Vendor } from 'src/schemas/Vendor.schema';

describe('VendorBankAccountService', () => {
  let service: VendorBankAccountService;
  let mockAccountModel: any;
  let mockVendorModel: any;

  beforeEach(async () => {
    mockAccountModel = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: { toString: () => 'account-1' },
          vendorId: { toString: () => 'vendor-1' },
          accountName: 'Test Vendor',
          accountNumber: '0123456789',
          bankName: 'Test Bank',
          bankCode: '058',
          isDefault: true,
        }),
      }),
    };
    const mockBankModel = {};
    mockVendorModel = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ id: 'vendor-1' }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VendorBankAccountService,
        {
          provide: getModelToken(VendorBankAccount.name),
          useValue: mockAccountModel,
        },
        { provide: getModelToken(Bank.name), useValue: mockBankModel },
        { provide: getModelToken(Vendor.name), useValue: mockVendorModel },
      ],
    }).compile();
    service = module.get<VendorBankAccountService>(VendorBankAccountService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('masks payout account numbers in vendor responses', async () => {
    const account = await service.getOne('user-1', 'account-1');

    expect(account.accountNumber).toBe('******6789');
  });

  it('returns all non-deleted accounts with full numbers for an admin vendor lookup', async () => {
    const vendorId = '507f1f77bcf86cd799439011';
    const account = {
      _id: { toString: () => 'account-1' },
      vendorId: { toString: () => vendorId },
      accountName: 'Test Vendor',
      accountNumber: '0123456789',
      bankName: 'Test Bank',
      bankCode: '058',
      isDefault: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const accountQuery = {
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([account]),
    };
    mockAccountModel.find = jest.fn().mockReturnValue(accountQuery);
    mockVendorModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ _id: vendorId, isDeleted: false }),
    });

    const result = await service.findAllByVendorIdForAdmin(vendorId);

    expect(result).toHaveLength(1);
    expect(result[0].accountNumber).toBe('0123456789');
    expect(result[0].vendorId).toBe(vendorId);
    expect(mockAccountModel.find).toHaveBeenCalledWith({
      vendorId,
      isDeleted: { $ne: true },
    });
  });
});
