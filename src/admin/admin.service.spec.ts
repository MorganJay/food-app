import { AdminService } from './admin.service';

describe('AdminService user soft deletion', () => {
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
