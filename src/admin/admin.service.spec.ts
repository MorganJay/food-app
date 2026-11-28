import { AdminService } from './admin.service';

describe('AdminService user soft deletion', () => {
  it('marks a deleted user inactive as well as deleted', async () => {
    const userModel = {
      findByIdAndUpdate: jest.fn().mockResolvedValue({
        isDeleted: true,
        isActive: false,
      }),
    };
    const service = new AdminService(
      userModel as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.deleteUser('user-1');

    expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
      'user-1',
      {
        isDeleted: true,
        isActive: false,
        deletedAt: expect.any(Date),
      },
      { new: true },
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
