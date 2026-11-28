import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Restaurant, RestaurantDocument } from '../schemas/Restaurant.schema';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import { User, UserDocument, UserRole } from '../schemas/User.schema';
import { isRestaurantCurrentlyOpen } from './restaurant-availability';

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

  private async getEligibleVendorIds(): Promise<string[]> {
    const vendors = await this.vendorModel
      .find(
        { isVerified: true, isDeleted: { $ne: true } },
        { _id: 1, userId: 1 },
      )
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
  ): Promise<RestaurantDocument[]> {
    const vendorIds = await this.getEligibleVendorIds();
    if (vendorIds.length === 0) return [];

    const query = this.restaurantModel.find({
      ...baseFilter,
      isActive: true,
      isDeleted: { $ne: true },
      vendorId: { $in: vendorIds },
    });
    if (sort) query.sort(sort);

    const restaurants = await query.exec();
    const timeZone = this.getStoreTimeZone();

    return restaurants.filter((restaurant) =>
      isRestaurantCurrentlyOpen(restaurant, now, timeZone),
    );
  }

  async getConsumerAvailableRestaurantIds(now: Date = new Date()) {
    const restaurants = await this.findConsumerAvailableRestaurants(
      {},
      undefined,
      now,
    );
    return restaurants.map((restaurant) => restaurant._id.toString());
  }

  async assertConsumerAvailable(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<RestaurantDocument> {
    if (!Types.ObjectId.isValid(restaurantId)) {
      throw new NotFoundException('Restaurant not found');
    }

    const restaurant = await this.restaurantModel
      .findOne({ _id: restaurantId, isDeleted: { $ne: true } })
      .exec();
    if (
      !restaurant ||
      !isRestaurantCurrentlyOpen(restaurant, now, this.getStoreTimeZone())
    ) {
      throw new NotFoundException('Restaurant not found');
    }

    const vendor = await this.vendorModel
      .findOne({
        _id: restaurant.vendorId,
        isVerified: true,
        isDeleted: { $ne: true },
      })
      .exec();
    if (!vendor) throw new NotFoundException('Restaurant not found');

    const vendorUser = await this.userModel
      .findOne({
        _id: vendor.userId,
        role: UserRole.VENDOR,
        isActive: { $ne: false },
        isDeleted: { $ne: true },
      })
      .exec();
    if (!vendorUser) throw new NotFoundException('Restaurant not found');

    return restaurant;
  }
}
