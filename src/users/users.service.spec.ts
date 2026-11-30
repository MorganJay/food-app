import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { User } from '../schemas/User.schema';

describe('UsersService', () => {
  let service: UsersService;
  let userModel: { findOne: jest.Mock };

  beforeEach(async () => {
    userModel = { findOne: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: userModel,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('projects only auth lookup fields while retaining account eligibility flags', async () => {
    const user = {
      _id: { toString: () => 'user-1' },
      phoneNumber: '+100',
      email: 'user@example.com',
      role: 'consumer',
      isPhoneVerified: false,
      isActive: false,
      isDeleted: true,
    };
    const exec = jest.fn().mockResolvedValue(user);
    const lean = jest.fn().mockReturnValue({ exec });
    const select = jest.fn().mockReturnValue({ lean });
    userModel.findOne.mockReturnValue({ select });

    await expect(service.findByPhoneNumber('+100')).resolves.toEqual({
      id: 'user-1',
      phoneNumber: '+100',
      email: 'user@example.com',
      role: 'consumer',
      isPhoneVerified: false,
      isActive: false,
      isDeleted: true,
    });
    expect(select).toHaveBeenCalledWith(
      '_id phoneNumber email role isPhoneVerified isActive isDeleted',
    );
  });
});
