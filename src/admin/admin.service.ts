import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument, UserRole } from '../schemas/User.schema';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import { Payment, PaymentDocument } from '../schemas/Payment.schema';
import { Rider, RiderDocument } from '../schemas/Rider.schema';
import { Order, OrderDocument } from '../schemas/Order.schema';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Vendor.name) private vendorModel: Model<VendorDocument>,
    @InjectModel(Payment.name) private paymentModel: Model<PaymentDocument>,
    @InjectModel(Rider.name) private riderModel: Model<RiderDocument>,
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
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
    return this.vendorModel
      .find({ isVerified: false })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();
  }

  async verifyVendor(vendorId: string) {
    return this.vendorModel
      .findByIdAndUpdate(vendorId, { isVerified: true }, { new: true })
      .exec();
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
