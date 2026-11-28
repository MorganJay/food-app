import { AdminService } from './admin.service';

describe('AdminService user soft deletion', () => {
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
    );

    await service.getAllUsers();

    expect(userModel.find).toHaveBeenCalledWith({ isDeleted: { $ne: true } });
  });
});
