import { UserRole } from '../schemas/User.schema';
import { VendorsController } from './vendors.controller';

describe('VendorsController.findById', () => {
  const vendorId = '507f1f77bcf86cd799439011';
  let controller: VendorsController;
  let vendorsService: { findById: jest.Mock; listAll: jest.Mock };
  let adminService: { getVendorById: jest.Mock; getAllVendors: jest.Mock };

  beforeEach(() => {
    vendorsService = {
      findById: jest.fn().mockResolvedValue({ id: vendorId }),
      listAll: jest.fn().mockResolvedValue([{ id: vendorId }]),
    };
    adminService = {
      getVendorById: jest
        .fn()
        .mockResolvedValue({ _id: vendorId, nin: 'full' }),
      getAllVendors: jest
        .fn()
        .mockResolvedValue([{ _id: vendorId, nin: 'full' }]),
    };
    controller = new VendorsController(
      vendorsService as any,
      {} as any,
      adminService as any,
    );
  });

  it('returns the limited public response to customers', async () => {
    await expect(
      controller.findById(vendorId, { user: { role: UserRole.CONSUMER } }),
    ).resolves.toEqual({ id: vendorId });

    expect(vendorsService.findById).toHaveBeenCalledWith(vendorId);
    expect(adminService.getVendorById).not.toHaveBeenCalled();
  });

  it('returns the full management response to administrators', async () => {
    await expect(
      controller.findById(vendorId, { user: { role: UserRole.ADMIN } }),
    ).resolves.toEqual({ _id: vendorId, nin: 'full' });

    expect(adminService.getVendorById).toHaveBeenCalledWith(vendorId);
    expect(vendorsService.findById).not.toHaveBeenCalled();
  });

  it('keeps unauthenticated callers on the limited public response', async () => {
    await expect(controller.findById(vendorId, {})).resolves.toEqual({
      id: vendorId,
    });
    expect(adminService.getVendorById).not.toHaveBeenCalled();
  });

  it('returns all vendor details to administrators on the list endpoint', async () => {
    await expect(
      controller.listAll(
        '5',
        '10',
        'avgRating',
        {
          user: { role: UserRole.ADMIN },
        },
        'pending',
      ),
    ).resolves.toEqual([{ _id: vendorId, nin: 'full' }]);

    expect(adminService.getAllVendors).toHaveBeenCalledWith(
      5,
      10,
      'avgRating',
      false,
    );
    expect(vendorsService.listAll).not.toHaveBeenCalled();
  });

  it('keeps the customer list filtered and limited', async () => {
    await expect(
      controller.listAll(
        '0',
        '20',
        'avgRating',
        {
          user: { role: UserRole.CONSUMER },
        },
        'verified',
      ),
    ).resolves.toEqual([{ id: vendorId }]);

    expect(vendorsService.listAll).toHaveBeenCalledWith(
      0,
      20,
      'avgRating',
      true,
    );
    expect(adminService.getAllVendors).not.toHaveBeenCalled();
  });

  it('rejects unsupported vendor status filters', async () => {
    await expect(
      controller.listAll(
        '0',
        '20',
        'avgRating',
        { user: { role: UserRole.ADMIN } },
        'disabled',
      ),
    ).rejects.toThrow('status must be either pending or verified');
  });
});
