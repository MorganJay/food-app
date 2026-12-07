import { AdminService } from './admin.service';

describe('AdminService user soft deletion', () => {
  it('only includes paid orders in revenue analytics', async () => {
    const byStatus = [{ _id: 'paid', count: 2 }];
    const orderModel = {
      countDocuments: jest.fn().mockResolvedValue(3),
      aggregate: jest
        .fn()
        .mockResolvedValueOnce(byStatus)
        .mockResolvedValueOnce([{ revenue: 2500 }]),
    };
    const service = new AdminService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      orderModel as any,
      {} as any,
      {} as any,
    );

    await expect(service.getOrderAnalytics()).resolves.toEqual({
      totalOrders: 3,
      revenue: 2500,
      byStatus,
    });

    expect(orderModel.aggregate).toHaveBeenNthCalledWith(1, [
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    expect(orderModel.aggregate).toHaveBeenNthCalledWith(2, [
      { $match: { isDeleted: false, paymentStatus: 'paid' } },
      { $group: { _id: null, revenue: { $sum: '$total' } } },
    ]);
  });

  it('returns paginated, non-deleted orders only for an existing consumer', async () => {
    const consumerQuery = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ _id: 'consumer-1' }),
    };
    const orders = [{ _id: 'order-1' }];
    const orderQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(orders),
    };
    const userModel = { findOne: jest.fn().mockReturnValue(consumerQuery) };
    const orderModel = { find: jest.fn().mockReturnValue(orderQuery) };
    const service = new AdminService(
      userModel as any,
      {} as any,
      {} as any,
      {} as any,
      orderModel as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.getConsumerOrders('507f1f77bcf86cd799439011', 10, 25),
    ).resolves.toBe(orders);

    expect(userModel.findOne).toHaveBeenCalledWith({
      _id: '507f1f77bcf86cd799439011',
      role: 'consumer',
    });
    expect(orderModel.find).toHaveBeenCalledWith({
      $or: [
        { 'user.userId': '507f1f77bcf86cd799439011' },
        { 'user.id': '507f1f77bcf86cd799439011' },
      ],
      isDeleted: { $ne: true },
    });
    expect(orderQuery.skip).toHaveBeenCalledWith(10);
    expect(orderQuery.limit).toHaveBeenCalledWith(25);
  });

  it('marks a deleted user inactive as well as deleted', async () => {
    const user = {
      _id: 'user-1',
      isDeleted: true,
      isActive: false,
    };
    const query = {
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(user),
    };
    const userModel = {
      findByIdAndUpdate: jest.fn().mockReturnValue(query),
    };
    const service = new AdminService(
      userModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(service.deleteUser('user-1')).resolves.toBe(user);

    expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'user-1',
      {
        isDeleted: true,
        isActive: false,
        deletedAt: expect.any(Date),
      },
      { new: true },
    );
    expect(query.select).toHaveBeenCalledWith('-password -__v');
  });

  it('returns 404 if there is no user to delete', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(null),
    };
    const userModel = { findByIdAndUpdate: jest.fn().mockReturnValue(query) };
    const service = new AdminService(
      userModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(service.deleteUser('missing-user')).rejects.toThrow(
      'User not found',
    );
  });

  it('excludes soft-deleted users from the active user list', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const userModel = { find: jest.fn().mockReturnValue(query) };
    const service = new AdminService(
      userModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.getAllUsers();

    expect(userModel.find).toHaveBeenCalledWith({ isDeleted: { $ne: true } });
  });

  it('returns flat vendor details, location, and all active bank accounts', async () => {
    const vendor = {
      _id: 'vendor-1',
      isVerified: false,
      address: null,
      location: null,
      totalEarnings: 12500,
      nin: '12345678901',
      ninDocument: { secure_url: 'nin-document-url' },
      selfie: { secure_url: 'selfie-url' },
      isNinVerified: false,
      isDeleted: false,
      __v: 3,
    };
    const vendorQuery = {
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest
        .fn()
        .mockResolvedValue([vendor, { ...vendor, _id: 'vendor-2' }]),
    };
    const account = {
      _id: 'account-1',
      vendorId: 'vendor-1',
      accountName: 'Vendor Name',
      accountNumber: '0123456789',
      bankName: 'Test Bank',
      bankCode: '058',
      isDefault: true,
      isDeleted: false,
      __v: 0,
    };
    const accountQuery = {
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([account]),
    };
    const restaurantQuery = {
      sort: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          vendorId: 'vendor-1',
          address: 'Ikeja, Lagos',
          location: { type: 'Point', coordinates: [3.4, 6.5] },
        },
      ]),
    };
    const vendorModel = { find: jest.fn().mockReturnValue(vendorQuery) };
    const accountModel = { find: jest.fn().mockReturnValue(accountQuery) };
    const restaurantModel = {
      find: jest.fn().mockReturnValue(restaurantQuery),
    };
    const service = new AdminService(
      {} as any,
      vendorModel as any,
      {} as any,
      {} as any,
      {} as any,
      accountModel as any,
      restaurantModel as any,
    );

    const results = await service.getPendingVendors();
    const [result, vendorWithoutAccounts] = results;

    expect(result).toMatchObject({
      _id: 'vendor-1',
      address: 'Ikeja, Lagos',
      location: { type: 'Point', coordinates: [3.4, 6.5] },
      totalEarnings: 12500,
      currentEarnings: null,
      nin: '12345678901',
      ninDocument: { secure_url: 'nin-document-url' },
      selfie: { secure_url: 'selfie-url' },
      bankAccounts: [
        {
          _id: 'account-1',
          accountNumber: '0123456789',
          accountName: 'Vendor Name',
          bankName: 'Test Bank',
          bankCode: '058',
          isDefault: true,
        },
      ],
    });
    expect(result).not.toHaveProperty('isDeleted');
    expect(result).not.toHaveProperty('__v');
    expect(result.bankAccounts[0]).not.toHaveProperty('isDeleted');
    expect(result.bankAccounts[0]).not.toHaveProperty('__v');
    expect(vendorWithoutAccounts.bankAccounts).toEqual([]);
    expect(accountModel.find).toHaveBeenCalledWith({
      vendorId: { $in: ['vendor-1', 'vendor-2'] },
      isDeleted: { $ne: true },
    });
  });

  it('includes pending vendors and restaurant-backed locations in admin lists', async () => {
    const vendor = {
      _id: 'vendor-pending',
      isVerified: false,
      location: null,
      address: null,
    };
    const vendorQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([vendor]),
    };
    const accountModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      }),
    };
    const restaurantModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([
          {
            vendorId: 'vendor-pending',
            address: 'Lagos',
            location: { type: 'Point', coordinates: [3.4, 6.5] },
          },
        ]),
      }),
    };
    const vendorModel = { find: jest.fn().mockReturnValue(vendorQuery) };
    const service = new AdminService(
      {} as any,
      vendorModel as any,
      {} as any,
      {} as any,
      {} as any,
      accountModel as any,
      restaurantModel as any,
    );

    const [result] = await service.getAllVendors(0, 10, 'avgRating', false);

    expect(vendorModel.find).toHaveBeenCalledWith({
      isDeleted: { $ne: true },
      isVerified: false,
    });
    expect(result).toMatchObject({
      isVerified: false,
      location: { type: 'Point', coordinates: [3.4, 6.5] },
      address: 'Lagos',
    });
  });

  it('returns enriched details for an admin vendor-by-ID lookup', async () => {
    const vendor = {
      _id: '507f1f77bcf86cd799439011',
      isDeleted: false,
      location: null,
      address: null,
    };
    const vendorModel = {
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(vendor),
      }),
    };
    const accountModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      }),
    };
    const restaurantModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([
          {
            vendorId: '507f1f77bcf86cd799439011',
            address: 'Ikeja, Lagos',
            location: { type: 'Point', coordinates: [3.4, 6.5] },
          },
        ]),
      }),
    };
    const service = new AdminService(
      {} as any,
      vendorModel as any,
      {} as any,
      {} as any,
      {} as any,
      accountModel as any,
      restaurantModel as any,
    );

    await expect(
      service.getVendorById('507f1f77bcf86cd799439011'),
    ).resolves.toMatchObject({
      _id: '507f1f77bcf86cd799439011',
      currentEarnings: null,
      bankAccounts: [],
      address: 'Ikeja, Lagos',
      location: { type: 'Point', coordinates: [3.4, 6.5] },
    });
  });
});
