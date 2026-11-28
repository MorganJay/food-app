import { INestApplication, RequestMethod } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Model, Types } from 'mongoose';
import { performance } from 'perf_hooks';
import { AppModule } from '../src/app.module';
import { User, UserDocument, UserRole } from '../src/schemas/User.schema';
import { Vendor, VendorDocument } from '../src/schemas/Vendor.schema';
import {
  Restaurant,
  RestaurantDocument,
} from '../src/schemas/Restaurant.schema';
import { RestaurantsService } from '../src/restaurants/restaurants.service';
import { ConsumerRestaurantEligibilityService } from '../src/restaurants/consumer-restaurant-eligibility.service';

const restaurantProjection = {
  _id: 1,
  name: 1,
  description: 1,
  vendorId: 1,
  'bannerImage.secure_url': 1,
  categories: 1,
  workingDays: 1,
  orderType: 1,
  isActive: 1,
  openHours: 1,
  closeHours: 1,
  address: 1,
  location: 1,
  rating: 1,
  reviewCount: 1,
  createdAt: 1,
  updatedAt: 1,
} as const;

function median(values: number[]): number {
  return [...values].sort((left, right) => left - right)[
    Math.floor(values.length / 2)
  ];
}

describe('Restaurant read performance benchmark', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_GUARD)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: 'health', method: RequestMethod.GET }],
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('benchmarks paged restaurant reads against the previous fetch-all pattern', async () => {
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const vendorModel = app.get<Model<VendorDocument>>(
      getModelToken(Vendor.name),
    );
    const restaurantModel = app.get<Model<RestaurantDocument>>(
      getModelToken(Restaurant.name),
    );
    const eligibility = app.get(ConsumerRestaurantEligibilityService);
    const restaurantsService = app.get(RestaurantsService);
    const userId = new Types.ObjectId();
    const vendorId = new Types.ObjectId();
    const vendorIdString = vendorId.toString();
    const fixtureKey = new Types.ObjectId().toString();
    const now = new Date();
    const timestamps = { createdAt: now, updatedAt: now };
    const restaurantCount = 5000;

    try {
      await restaurantModel
        .deleteMany({
          name: {
            $regex: /^Read Benchmark [a-f0-9]{24} \d+$/,
          },
        })
        .exec();
      await vendorModel
        .deleteMany({
          businessName: { $regex: /^Read Benchmark [a-f0-9]{24}$/ },
        })
        .exec();
      await userModel
        .deleteMany({
          username: { $regex: /^read-benchmark-[a-f0-9]{24}$/ },
        })
        .exec();

      await userModel.collection.insertOne({
        _id: userId,
        username: `read-benchmark-${fixtureKey}`,
        firstName: 'Read',
        lastName: 'Benchmark',
        email: `read-benchmark-${fixtureKey}@example.invalid`,
        phoneNumber: `+1999${fixtureKey.slice(-7)}`,
        role: UserRole.VENDOR,
        referralCode: `RB-${fixtureKey}`,
        isActive: true,
        isDeleted: false,
        ...timestamps,
      });
      await vendorModel.collection.insertOne({
        _id: vendorId,
        userId: userId.toString(),
        businessName: `Read Benchmark ${fixtureKey}`,
        isVerified: true,
        isDeleted: false,
        ...timestamps,
      });
      await restaurantModel.collection.insertMany(
        Array.from({ length: restaurantCount }, (_, index) => ({
          _id: new Types.ObjectId(),
          name: `Read Benchmark ${fixtureKey} ${index}`,
          description: 'Temporary performance fixture',
          vendorId: vendorIdString,
          bannerImage: {
            secure_url: 'https://example.invalid/benchmark.jpg',
            public_id: 'benchmark',
          },
          workingDays: [
            'Sunday',
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
          ],
          openHours: '00:00',
          closeHours: '23:59',
          isActive: true,
          isDeleted: false,
          categories: [],
          orderType: 'delivery',
          address: 'Benchmark Road',
          rating: 0,
          reviewCount: 0,
          ...timestamps,
        })),
        { ordered: true },
      );

      const fetchAllThenSlice = async () =>
        (
          await eligibility.findConsumerAvailableRestaurants(
            {},
            undefined,
            now,
            restaurantProjection,
          )
        ).slice(0, 10);
      const pagedRead = () => restaurantsService.findAll(0, 10, now);

      expect(await fetchAllThenSlice()).toHaveLength(10);
      expect(await pagedRead()).toHaveLength(10);

      const fetchAllTimes: number[] = [];
      const pagedTimes: number[] = [];
      for (let iteration = 0; iteration < 5; iteration += 1) {
        let startedAt = performance.now();
        await fetchAllThenSlice();
        fetchAllTimes.push(performance.now() - startedAt);

        startedAt = performance.now();
        await pagedRead();
        pagedTimes.push(performance.now() - startedAt);
      }

      const fetchAllMedian = median(fetchAllTimes);
      const pagedMedian = median(pagedTimes);
      console.log(
        `Restaurant page=10 over ${restaurantCount} open stores: fetch-all median ${fetchAllMedian.toFixed(2)}ms, paged median ${pagedMedian.toFixed(2)}ms (${(fetchAllMedian / pagedMedian).toFixed(2)}x speedup)`,
      );
      expect(pagedMedian).toBeLessThan(fetchAllMedian);
    } finally {
      await restaurantModel.deleteMany({ vendorId: vendorIdString }).exec();
      await vendorModel.deleteOne({ _id: vendorId }).exec();
      await userModel.deleteOne({ _id: userId }).exec();
    }
  }, 120_000);
});
