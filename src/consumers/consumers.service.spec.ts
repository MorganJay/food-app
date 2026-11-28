import { NotFoundException } from '@nestjs/common';
import { ConsumersService } from './consumers.service';

describe('ConsumersService consumer visibility', () => {
  const favoriteId = '64f123abc1234567890efabc';

  it('rejects adding favorites for inaccessible restaurants', async () => {
    const consumerModel: any = {
      findOneAndUpdate: jest.fn(),
    };
    const eligibility: any = {
      getConsumerAvailableRestaurantIds: jest.fn().mockResolvedValue([]),
    };
    const service = new ConsumersService(consumerModel, {} as any, eligibility);

    await expect(
      service.updateProfile('consumer-1', { favorites: [favoriteId] }),
    ).rejects.toThrow(NotFoundException);
    expect(consumerModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows removing an existing favorite after its restaurant closes', async () => {
    const consumer = {
      _id: { toString: () => 'consumer-record-1' },
      userId: 'consumer-1',
      favorites: [favoriteId],
      orderHistory: [],
      save: jest.fn().mockResolvedValue(undefined),
    };
    const consumerModel: any = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(consumer),
      }),
    };
    const eligibility: any = {
      assertConsumerAvailable: jest.fn(),
      getConsumerAvailableRestaurantIds: jest.fn().mockResolvedValue([]),
    };
    const service = new ConsumersService(consumerModel, {} as any, eligibility);

    const result = await service.toggleFavorite('consumer-1', favoriteId);

    expect(eligibility.assertConsumerAvailable).not.toHaveBeenCalled();
    expect(result.favorites).toEqual([]);
  });
});
