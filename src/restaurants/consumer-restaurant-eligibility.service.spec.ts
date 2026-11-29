import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { ConsumerRestaurantEligibilityService } from './consumer-restaurant-eligibility.service';
import { Restaurant } from '../schemas/Restaurant.schema';
import { User, UserRole } from '../schemas/User.schema';
import { Vendor } from '../schemas/Vendor.schema';

const openRestaurant = {
  _id: '64f123abc1234567890efabc',
  vendorId: 'vendor-1',
  isActive: true,
  isDeleted: false,
  workingDays: ['Monday'],
  openHours: '08:00',
  closeHours: '22:00',
};
const mondayDuringBusinessHours = new Date('2026-03-23T09:00:00.000Z');

describe('ConsumerRestaurantEligibilityService', () => {
  let service: ConsumerRestaurantEligibilityService;
  let restaurantModel: { findOne: jest.Mock; find: jest.Mock };
  let vendorModel: { findOne: jest.Mock; find: jest.Mock };
  let userModel: { findOne: jest.Mock; find: jest.Mock };

  const query = (value: unknown) => ({
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  });

  beforeEach(async () => {
    restaurantModel = {
      findOne: jest.fn().mockReturnValue(query(openRestaurant)),
      find: jest.fn(),
    };
    vendorModel = {
      findOne: jest.fn().mockReturnValue(query({ userId: 'user-1' })),
      find: jest.fn(),
    };
    userModel = {
      findOne: jest.fn().mockReturnValue(query({ _id: 'user-1' })),
      find: jest.fn(),
    };

    const module = await Test.createTestingModule({
      providers: [
        ConsumerRestaurantEligibilityService,
        { provide: getModelToken(Restaurant.name), useValue: restaurantModel },
        { provide: getModelToken(Vendor.name), useValue: vendorModel },
        { provide: getModelToken(User.name), useValue: userModel },
        {
          provide: ConfigService,
          useValue: { get: jest.fn(() => 'Africa/Lagos') },
        },
      ],
    }).compile();

    service = module.get(ConsumerRestaurantEligibilityService);
  });

  it('allows an approved vendor with an active account and open store', async () => {
    await expect(
      service.assertConsumerAvailable(
        openRestaurant._id,
        mondayDuringBusinessHours,
      ),
    ).resolves.toBe(openRestaurant);

    expect(vendorModel.findOne).toHaveBeenCalledWith({
      _id: openRestaurant.vendorId,
      isVerified: true,
      isDeleted: { $ne: true },
    });
    expect(userModel.findOne).toHaveBeenCalledWith({
      _id: 'user-1',
      role: UserRole.VENDOR,
      isActive: { $ne: false },
      isDeleted: { $ne: true },
    });
  });

  it('keeps an approved restaurant visible when closed and reports its open state', async () => {
    const closedRestaurant = { ...openRestaurant, isActive: false };
    restaurantModel.findOne.mockReturnValue(query(closedRestaurant));

    await expect(
      service.assertConsumerVisible(openRestaurant._id),
    ).resolves.toBe(closedRestaurant);
    expect(
      service.isRestaurantOpen(closedRestaurant, mondayDuringBusinessHours),
    ).toBe(false);
  });

  it.each(['pending', 'rejected', 'suspended'])(
    'hides a %s vendor whose approval flag is false',
    async () => {
      vendorModel.findOne.mockReturnValue(query(null));

      await expect(
        service.assertConsumerAvailable(
          openRestaurant._id,
          mondayDuringBusinessHours,
        ),
      ).rejects.toThrow(NotFoundException);
    },
  );

  it('hides a verified vendor whose user account is disabled', async () => {
    userModel.findOne.mockReturnValue(query(null));

    await expect(
      service.assertConsumerAvailable(
        openRestaurant._id,
        mondayDuringBusinessHours,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('filters closed restaurants from consumer listings and search results', async () => {
    vendorModel.find.mockReturnValue(
      query([{ _id: 'vendor-1', userId: 'user-1' }]),
    );
    userModel.find.mockReturnValue(query([{ _id: 'user-1' }]));
    const restaurantQuery = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        openRestaurant,
        { ...openRestaurant, _id: 'closed-store', isActive: false },
        {
          ...openRestaurant,
          _id: 'outside-hours-store',
          openHours: '12:00',
          closeHours: '13:00',
        },
      ]),
    };
    restaurantModel.find.mockReturnValue(restaurantQuery);

    const restaurants = await service.findConsumerAvailableRestaurants(
      { $text: { $search: 'meal' } },
      { score: { $meta: 'textScore' } },
      mondayDuringBusinessHours,
    );

    expect(restaurantModel.find).toHaveBeenCalledWith({
      $text: { $search: 'meal' },
      isActive: true,
      isDeleted: { $ne: true },
      vendorId: { $in: ['vendor-1'] },
    });
    expect(restaurantQuery.sort).toHaveBeenCalledWith({
      score: { $meta: 'textScore' },
    });
    expect(restaurants).toEqual([openRestaurant]);
  });

  it('lists approved restaurants while preserving their closed/open schedule state', async () => {
    vendorModel.find.mockReturnValue(
      query([{ _id: 'vendor-1', userId: 'user-1' }]),
    );
    userModel.find.mockReturnValue(query([{ _id: 'user-1' }]));
    const closedRestaurant = { ...openRestaurant, isActive: false };
    const restaurantQuery = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([openRestaurant, closedRestaurant]),
    };
    restaurantModel.find.mockReturnValue(restaurantQuery);

    const restaurants = await service.findConsumerVisibleRestaurants(
      {},
      undefined,
      undefined,
      { skip: 0, limit: 10 },
    );

    expect(restaurantModel.find).toHaveBeenCalledWith({
      isDeleted: { $ne: true },
      vendorId: { $in: ['vendor-1'] },
    });
    expect(restaurantQuery.skip).toHaveBeenCalledWith(0);
    expect(restaurantQuery.limit).toHaveBeenCalledWith(10);
    expect(restaurants).toEqual([openRestaurant, closedRestaurant]);
    expect(
      restaurants.map((restaurant) =>
        service.isRestaurantOpen(restaurant, mondayDuringBusinessHours),
      ),
    ).toEqual([true, false]);
  });

  it('scans query pages until it has enough open restaurants for the requested page', async () => {
    vendorModel.find.mockReturnValue(
      query([{ _id: 'vendor-1', userId: 'user-1' }]),
    );
    userModel.find.mockReturnValue(query([{ _id: 'user-1' }]));

    const skippedOffsets: number[] = [];
    const closedRestaurants = Array.from({ length: 100 }, (_, index) => ({
      ...openRestaurant,
      _id: `closed-${index}`,
      openHours: '12:00',
      closeHours: '13:00',
    }));
    const makeRestaurantQuery = (result: typeof closedRestaurants) => {
      const restaurantQuery = {
        select: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(result),
      };
      restaurantQuery.skip.mockImplementation((offset: number) => {
        skippedOffsets.push(offset);
        return restaurantQuery;
      });
      return restaurantQuery;
    };
    const firstQuery = makeRestaurantQuery(closedRestaurants);
    const secondQuery = makeRestaurantQuery([openRestaurant]);
    restaurantModel.find
      .mockReturnValueOnce(firstQuery)
      .mockReturnValueOnce(secondQuery);

    const restaurants = await service.findConsumerAvailableRestaurants(
      {},
      undefined,
      mondayDuringBusinessHours,
      undefined,
      { skip: 0, limit: 1 },
    );

    expect(restaurantModel.find).toHaveBeenCalledTimes(2);
    expect(skippedOffsets).toEqual([0, 100]);
    expect(restaurants).toEqual([openRestaurant]);
  });

  it('only returns vendor IDs for approved vendors with open stores', async () => {
    vendorModel.find.mockReturnValue(
      query([{ _id: 'vendor-1', userId: 'user-1' }]),
    );
    userModel.find.mockReturnValue(query([{ _id: 'user-1' }]));
    restaurantModel.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        { ...openRestaurant, vendorId: 'vendor-1' },
        {
          ...openRestaurant,
          vendorId: 'vendor-2',
          openHours: '12:00',
          closeHours: '13:00',
        },
      ]),
    });

    await expect(
      service.getConsumerAvailableVendorIds(mondayDuringBusinessHours),
    ).resolves.toEqual(['vendor-1']);
  });

  it('hides manually closed and out-of-hours stores', async () => {
    restaurantModel.findOne.mockReturnValue(
      query({ ...openRestaurant, isActive: false }),
    );
    await expect(
      service.assertConsumerAvailable(
        openRestaurant._id,
        mondayDuringBusinessHours,
      ),
    ).rejects.toThrow(NotFoundException);

    restaurantModel.findOne.mockReturnValue(query(openRestaurant));
    await expect(
      service.assertConsumerAvailable(
        openRestaurant._id,
        new Date('2026-03-23T06:30:00.000Z'),
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('does not mask database query failures as inaccessible restaurants', async () => {
    restaurantModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockRejectedValue(new Error('database unavailable')),
    });

    await expect(
      service.assertConsumerAvailable(
        openRestaurant._id,
        mondayDuringBusinessHours,
      ),
    ).rejects.toThrow('database unavailable');
  });
});
