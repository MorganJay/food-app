import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument, UserRole } from '../schemas/User.schema';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import { Payment, PaymentDocument } from '../schemas/Payment.schema';
import { Rider, RiderDocument } from '../schemas/Rider.schema';
import { Order, OrderDocument } from '../schemas/Order.schema';
import {
  VendorBankAccount,
  VendorBankAccountDocument,
} from '../schemas/VendorBankAccount.schema';
import { Restaurant, RestaurantDocument } from '../schemas/Restaurant.schema';
import {
  findVendorIdsByLocation,
  VendorLocationFilter,
} from '../vendors/vendor-location-query';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Vendor.name) private vendorModel: Model<VendorDocument>,
    @InjectModel(Payment.name) private paymentModel: Model<PaymentDocument>,
    @InjectModel(Rider.name) private riderModel: Model<RiderDocument>,
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(VendorBankAccount.name)
    private vendorBankAccountModel: Model<VendorBankAccountDocument>,
    @InjectModel(Restaurant.name)
    private restaurantModel: Model<RestaurantDocument>,
  ) {}

  async getAllUsers(skip: number = 0, limit: number = 20) {
    return this.userModel
      .find({ isDeleted: { $ne: true } })
      .select('-password -__v')
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();
  }

  async getConsumerOrders(
    consumerId: string,
    skip: number = 0,
    limit: number = 20,
  ) {
    if (!Types.ObjectId.isValid(consumerId)) {
      throw new NotFoundException('Consumer not found');
    }

    const consumer = await this.userModel
      .findOne({
        _id: consumerId,
        role: UserRole.CONSUMER,
      })
      .select({ _id: 1 })
      .lean()
      .exec();
    if (!consumer) {
      throw new NotFoundException('Consumer not found');
    }

    const safeSkip = Number.isFinite(skip) ? Math.max(0, Math.trunc(skip)) : 0;
    const safeLimit = Number.isFinite(limit)
      ? Math.min(100, Math.max(1, Math.trunc(limit)))
      : 20;

    return this.orderModel
      .find({
        $or: [{ 'user.userId': consumerId }, { 'user.id': consumerId }],
        isDeleted: { $ne: true },
      })
      .sort({ createdAt: -1 })
      .skip(safeSkip)
      .limit(safeLimit)
      .lean()
      .exec();
  }

  async updateUserStatus(userId: string, isActive: boolean) {
    const user = await this.userModel
      .findByIdAndUpdate(userId, { isActive }, { new: true })
      .select('-password -__v')
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async getPendingVendors(skip: number = 0, limit: number = 20) {
    const vendors = await this.vendorModel
      .find({ isVerified: false, isDeleted: { $ne: true } })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    return this.enrichVendorResponses(vendors);
  }

  async getAllVendors(
    skip: number = 0,
    limit: number = 20,
    sortBy: string = 'avgRating',
    isVerified?: boolean,
    locationFilter?: VendorLocationFilter,
  ) {
    const vendorFilter = {
      isDeleted: { $ne: true },
      ...(isVerified !== undefined ? { isVerified } : {}),
    };
    const vendorIds = locationFilter
      ? await findVendorIdsByLocation(
          this.vendorModel,
          this.restaurantModel,
          locationFilter,
          vendorFilter,
        )
      : undefined;
    if (vendorIds && vendorIds.length === 0) return [];

    const vendors = await this.vendorModel
      .find({
        ...vendorFilter,
        ...(vendorIds ? { _id: { $in: vendorIds } } : {}),
      })
      .sort({ [sortBy]: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    return this.enrichVendorResponses(vendors);
  }

  async getVendorById(vendorId: string) {
    if (!Types.ObjectId.isValid(vendorId)) {
      throw new BadRequestException(`Invalid vendor ID: ${vendorId}`);
    }

    const vendor = await this.vendorModel.findById(vendorId).lean().exec();
    if (!vendor || vendor.isDeleted) {
      throw new NotFoundException('Vendor not found');
    }

    return (await this.enrichVendorResponses([vendor]))[0];
  }

  async verifyVendor(vendorId: string) {
    const vendor = await this.vendorModel
      .findByIdAndUpdate(vendorId, { isVerified: true }, { new: true })
      .lean()
      .exec();

    if (!vendor) return null;
    return (await this.enrichVendorResponses([vendor]))[0];
  }

  private async enrichVendorResponses(vendors: any[]) {
    if (vendors.length === 0) return [];

    const vendorIds = vendors.map((vendor) => vendor._id.toString());
    const [bankAccounts, restaurants] = await Promise.all([
      this.vendorBankAccountModel
        .find({
          vendorId: { $in: vendorIds },
          isDeleted: { $ne: true },
        })
        .sort({ isDefault: -1, createdAt: -1 })
        .lean()
        .exec(),
      this.restaurantModel
        .find({
          vendorId: { $in: vendorIds },
          isDeleted: { $ne: true },
        })
        .sort({ updatedAt: -1 })
        .select('vendorId address location')
        .lean()
        .exec(),
    ]);

    const restaurantByVendorId = new Map<string, any>();
    for (const restaurant of restaurants) {
      const id = restaurant.vendorId?.toString();
      if (id && !restaurantByVendorId.has(id)) {
        restaurantByVendorId.set(id, restaurant);
      }
    }

    const bankAccountsByVendorId = new Map<string, any[]>();
    for (const account of bankAccounts) {
      const id = account.vendorId?.toString();
      if (!id) continue;
      const accounts = bankAccountsByVendorId.get(id) || [];
      accounts.push(account);
      bankAccountsByVendorId.set(id, accounts);
    }

    return vendors.map((vendor) => {
      const id = vendor._id.toString();
      const restaurant = restaurantByVendorId.get(id);
      const location =
        vendor.location?.coordinates?.length >= 2
          ? vendor.location
          : restaurant?.location?.coordinates?.length >= 2
            ? restaurant.location
            : null;
      const {
        isDeleted,
        deletedAt,
        deletedBy,
        __v,
        ...vendorResponse
      } = vendor;

      return {
        ...vendorResponse,
        address: vendor.address?.trim() || restaurant?.address?.trim() || null,
        location,
        totalEarnings: vendor.totalEarnings ?? 0,
        currentEarnings: null,
        bankAccounts: (bankAccountsByVendorId.get(id) || []).map(
          (account) => {
            const {
              isDeleted: accountIsDeleted,
              deletedAt: accountDeletedAt,
              deletedBy: accountDeletedBy,
              __v: accountVersion,
              ...accountResponse
            } = account;
            return accountResponse;
          },
        ),
      };
    });
  }

  async getOnlineRiders() {
    return this.riderModel.find({ isOnline: true }).lean().exec();
  }

  async getAllPayments(skip: number = 0, limit: number = 20) {
    return this.paymentModel
      .find({ isDeleted: false })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();
  }

  async refundPayment(paymentId: string) {
    return this.paymentModel
      .findByIdAndUpdate(paymentId, { status: 'refunded' }, { new: true })
      .exec();
  }

  async getAllOrders(skip: number = 0, limit: number = 20) {
    return this.orderModel
      .find({ isDeleted: false })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();
  }

  async getOrderAnalytics() {
    const totalOrders = await this.orderModel.countDocuments({
      isDeleted: false,
    });
    const byStatus = await this.orderModel.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const totalRevenueResult = await this.orderModel.aggregate([
      { $match: { isDeleted: false, paymentStatus: 'paid' } },
      { $group: { _id: null, revenue: { $sum: '$total' } } },
    ]);
    return {
      totalOrders,
      revenue: totalRevenueResult[0]?.revenue ?? 0,
      byStatus,
    };
  }

  async deleteUser(userId: string) {
    const user = await this.userModel
      .findByIdAndUpdate(
        userId,
        { isDeleted: true, isActive: false, deletedAt: new Date() },
        { new: true },
      )
      .select('-password -__v')
      .exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }
}
