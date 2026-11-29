import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Restaurant, RestaurantDocument } from '../schemas/Restaurant.schema';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import { User, UserDocument, UserRole } from '../schemas/User.schema';
import { RestaurantSchedule } from './restaurant-availability';
import { isRestaurantCurrentlyOpen } from './restaurant-availability';

interface RestaurantPage {
  skip: number;
  limit: number;
}

export interface ConsumerRestaurantState {
  id: string;
  isOpen: boolean;
}

@Injectable()
export class ConsumerRestaurantEligibilityService {
  constructor(
    @InjectModel(Restaurant.name)
    private readonly restaurantModel: Model<RestaurantDocument>,
    @InjectModel(Vendor.name)
    private readonly vendorModel: Model<VendorDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly configService: ConfigService,
  ) {}

  private getStoreTimeZone(): string {
    return this.configService.get<string>('STORE_TIMEZONE') || 'Africa/Lagos';
  }

  async getEligibleVendorIds(): Promise<string[]> {
    const vendors = await this.vendorModel
      .find(
        { isVerified: true, isDeleted: { $ne: true } },
        { _id: 1, userId: 1 },
      )
      .lean()
      .exec();
    if (vendors.length === 0) return [];

    const activeVendorUsers = await this.userModel
      .find(
        {
          _id: { $in: vendors.map((vendor) => vendor.userId) },
          role: UserRole.VENDOR,
          isActive: { $ne: false },
          isDeleted: { $ne: true },
        },
        { _id: 1 },
      )
      .lean()
      .exec();
    const activeUserIds = new Set(
      activeVendorUsers.map((user) => user._id.toString()),
    );

    return vendors
      .filter((vendor) => activeUserIds.has(vendor.userId?.toString()))
      .map((vendor) => vendor._id?.toString() || vendor.id?.toString())
      .filter((vendorId): vendorId is string => Boolean(vendorId));
  }

  async findConsumerAvailableRestaurants(
    baseFilter: Record<string, unknown> = {},
    sort?: Record<string, any>,
    now: Date = new Date(),
    projection?: Record<string, 1>,
    page?: RestaurantPage,
  ): Promise<any[]> {
    const vendorIds = await this.getEligibleVendorIds();
    if (vendorIds.length === 0) return [];

    return this.findAvailableRestaurantsForVendors(
      baseFilter,
      sort,
      now,
      projection,
      vendorIds,
      page,
    );
  }

  async findConsumerVisibleRestaurants(
    baseFilter: Record<string, unknown> = {},
    sort?: Record<string, any>,
    projection?: Record<string, 1>,
    page?: RestaurantPage,
  ): Promise<any[]> {
    const vendorIds = await this.getEligibleVendorIds();
    if (vendorIds.length === 0) return [];

    const filter = { ...baseFilter };
    const requestedVendorId = filter.vendorId;
    delete filter.vendorId;

    const queryFilter = {
      ...filter,
      isDeleted: { $ne: true },
      vendorId: {
        $in: vendorIds,
        ...(typeof requestedVendorId === 'string'
          ? { $eq: requestedVendorId }
          : {}),
      },
    };
    const query = this.restaurantModel
      .find(queryFilter)
      .select(projection || {});
    if (sort) query.sort(sort);

    if (page) {
      const skip = Number.isFinite(page.skip) ? Math.max(0, page.skip) : 0;
      const limit = Number.isFinite(page.limit)
        ? Math.min(100, Math.max(0, page.limit))
        : 0;
      query.skip(skip).limit(limit);
    }

    return query.lean().exec();
  }

  async getConsumerVisibleRestaurantStates(
    restaurantIds?: string[],
    now: Date = new Date(),
  ): Promise<ConsumerRestaurantState[]> {
    if (restaurantIds && restaurantIds.length === 0) return [];

    const restaurants = await this.findConsumerVisibleRestaurants(
      restaurantIds ? { _id: { $in: restaurantIds } } : {},
      undefined,
      {
        _id: 1,
        isActive: 1,
        workingDays: 1,
        openHours: 1,
        closeHours: 1,
      },
    );

    return restaurants.map((restaurant) => ({
      id: restaurant._id.toString(),
      isOpen: this.isRestaurantOpen(restaurant, now),
    }));
  }

  async getConsumerVisibleRestaurantIds(
    restaurantIds?: string[],
    now: Date = new Date(),
  ): Promise<string[]> {
    const states = await this.getConsumerVisibleRestaurantStates(
      restaurantIds,
      now,
    );
    return states.map((restaurant) => restaurant.id);
  }

  async getConsumerVisibleVendorIds(): Promise<string[]> {
    const restaurants = await this.findConsumerVisibleRestaurants(
      {},
      undefined,
      {
        vendorId: 1,
        isActive: 1,
        workingDays: 1,
        openHours: 1,
        closeHours: 1,
      },
    );
    return [
      ...new Set(
        restaurants
          .filter((restaurant) => restaurant.vendorId)
          .map((restaurant) => restaurant.vendorId.toString()),
      ),
    ];
  }

  isRestaurantOpen(
    restaurant: RestaurantSchedule,
    now: Date = new Date(),
  ): boolean {
    return isRestaurantCurrentlyOpen(restaurant, now, this.getStoreTimeZone());
  }

  private async findAvailableRestaurantsForVendors(
    baseFilter: Record<string, unknown>,
    sort: Record<string, any> | undefined,
    now: Date,
    projection: Record<string, 1> | undefined,
    vendorIds: string[],
    page?: RestaurantPage,
  ): Promise<any[]> {
    const filter = { ...baseFilter };
    const requestedVendorId = filter.vendorId;
    delete filter.vendorId;

    const timeZone = this.getStoreTimeZone();
    const queryFilter = {
      ...filter,
      isActive: true,
      isDeleted: { $ne: true },
      vendorId: {
        $in: vendorIds,
        ...(typeof requestedVendorId === 'string'
          ? { $eq: requestedVendorId }
          : {}),
      },
    };
    const buildQuery = () => {
      const query = this.restaurantModel
        .find(queryFilter)
        .select(projection || {});
      if (sort) query.sort(sort);
      return query;
    };
    const isOpen = (restaurant: RestaurantDocument) =>
      isRestaurantCurrentlyOpen(restaurant, now, timeZone);

    if (!page) {
      const restaurants = await buildQuery().lean().exec();
      return restaurants.filter(isOpen);
    }

    const skip = Number.isFinite(page.skip) ? Math.max(0, page.skip) : 0;
    const limit = Number.isFinite(page.limit)
      ? Math.min(100, Math.max(0, page.limit))
      : 0;
    const requiredCount = skip + limit;
    if (requiredCount === 0) return [];

    const batchSize = 100;
    const availableRestaurants = [];
    let scannedCount = 0;

    while (availableRestaurants.length < requiredCount) {
      const restaurants = await buildQuery()
        .skip(scannedCount)
        .limit(batchSize)
        .lean()
        .exec();
      scannedCount += restaurants.length;
      availableRestaurants.push(...restaurants.filter(isOpen));

      if (restaurants.length < batchSize) break;
    }

    return availableRestaurants.slice(skip, requiredCount);
  }

  async getConsumerAvailableRestaurantIds(
    restaurantIds?: string[],
    now: Date = new Date(),
  ) {
    if (restaurantIds && restaurantIds.length === 0) return [];
    const restaurants = await this.findConsumerAvailableRestaurants(
      restaurantIds ? { _id: { $in: restaurantIds } } : {},
      undefined,
      now,
      {
        _id: 1,
        isActive: 1,
        workingDays: 1,
        openHours: 1,
        closeHours: 1,
      },
    );
    return restaurants.map((restaurant) => restaurant._id.toString());
  }

  async getConsumerAvailableVendorIds(now: Date = new Date()) {
    const restaurants = await this.findConsumerAvailableRestaurants(
      {},
      undefined,
      now,
      {
        vendorId: 1,
        isActive: 1,
        workingDays: 1,
        openHours: 1,
        closeHours: 1,
      },
    );
    return [...new Set(restaurants.map((restaurant) => restaurant.vendorId))];
  }

  async assertConsumerAvailableVendor(
    vendorId: string,
    now: Date = new Date(),
  ): Promise<any> {
    const vendor = await this.assertConsumerVisibleVendor(vendorId);
    const restaurants = await this.findConsumerAvailableRestaurants(
      { vendorId },
      undefined,
      now,
      {
        _id: 1,
        isActive: 1,
        workingDays: 1,
        openHours: 1,
        closeHours: 1,
      },
      undefined,
    );
    if (restaurants.length === 0) {
      throw new NotFoundException('Vendor not found');
    }

    return vendor;
  }

  async assertConsumerVisibleVendor(vendorId: string): Promise<any> {
    const vendor = await this.vendorModel
      .findOne({
        _id: vendorId,
        isVerified: true,
        isDeleted: { $ne: true },
      })
      .select(
        '_id userId businessName description image.secure_url location address workingDays avgRating reviewsCount orderType isVerified createdAt updatedAt',
      )
      .lean()
      .exec();

    if (!vendor) throw new NotFoundException('Vendor not found');

    const vendorUser = await this.userModel
      .findOne({
        _id: vendor.userId,
        role: UserRole.VENDOR,
        isActive: { $ne: false },
        isDeleted: { $ne: true },
      })
      .select({ _id: 1 })
      .lean()
      .exec();
    if (!vendorUser) throw new NotFoundException('Vendor not found');

    const restaurants = await this.findConsumerVisibleRestaurants(
      { vendorId },
      undefined,
      {
        _id: 1,
      },
    );
    if (restaurants.length === 0) {
      throw new NotFoundException('Vendor not found');
    }

    return vendor;
  }

  async assertConsumerVisible(
    restaurantId: string,
  ): Promise<RestaurantDocument> {
    if (!Types.ObjectId.isValid(restaurantId)) {
      throw new NotFoundException('Restaurant not found');
    }

    const restaurant = await this.restaurantModel
      .findOne({ _id: restaurantId, isDeleted: { $ne: true } })
      .select(
        '_id name description vendorId bannerImage categories workingDays orderType isActive openHours closeHours address location rating reviewCount createdAt updatedAt',
      )
      .exec();
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    const vendor = await this.vendorModel
      .findOne({
        _id: restaurant.vendorId,
        isVerified: true,
        isDeleted: { $ne: true },
      })
      .select('_id userId')
      .lean()
      .exec();
    if (!vendor) throw new NotFoundException('Restaurant not found');

    const vendorUser = await this.userModel
      .findOne({
        _id: vendor.userId,
        role: UserRole.VENDOR,
        isActive: { $ne: false },
        isDeleted: { $ne: true },
      })
      .select({ _id: 1 })
      .lean()
      .exec();
    if (!vendorUser) throw new NotFoundException('Restaurant not found');

    return restaurant;
  }

  async assertConsumerAvailable(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<RestaurantDocument> {
    const restaurant = await this.assertConsumerVisible(restaurantId);
    if (!this.isRestaurantOpen(restaurant, now)) {
      throw new NotFoundException('Restaurant not found');
    }

    return restaurant;
  }
}
