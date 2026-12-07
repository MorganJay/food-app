import { UserRole } from '../schemas/User.schema';
import { VendorsController } from './vendors.controller';

describe('VendorsController.findById', () => {
  const vendorId = '507f1f77bcf86cd799439011';
  let controller: VendorsController;
  let vendorsService: { findById: jest.Mock };
  let adminService: { getVendorById: jest.Mock };

  beforeEach(() => {
    vendorsService = { findById: jest.fn().mockResolvedValue({ id: vendorId }) };
    adminService = {
      getVendorById: jest.fn().mockResolvedValue({ _id: vendorId, nin: 'full' }),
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
});
