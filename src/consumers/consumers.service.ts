import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { Model } from 'mongoose';
import { Consumer, ConsumerDocument } from '../schemas/Consumer.schema';
import {
  DeliveryAddress,
  DeliveryAddressDocument,
} from '../schemas/DeliveryAddress.schema';
import { ConsumerResponseDto } from './dto/consumers.dto';
import { ConsumerRestaurantEligibilityService } from '../restaurants/consumer-restaurant-eligibility.service';

@Injectable()
export class ConsumersService {
  constructor(
    @InjectModel(Consumer.name) private consumerModel: Model<ConsumerDocument>,
    @InjectModel(DeliveryAddress.name)
    private addressModel: Model<DeliveryAddressDocument>,
    private readonly consumerEligibility: ConsumerRestaurantEligibilityService,
  ) {}

  async getProfile(userId: string) {
    let consumer: any = await this.consumerModel
      .findOne({ userId })
      .select('_id userId favorites createdAt updatedAt')
      .lean()
      .exec();
    if (!consumer) {
      consumer = await this.consumerModel.create({
        userId,
        favorites: [],
        orderHistory: [],
      });
    }
    const addresses = await this.addressModel
      .find({ userId, isDeleted: { $ne: true } })
      .select(
        '_id label addressLine city state postalCode country location instructions isDefault createdAt updatedAt',
      )
      .sort({ isDefault: -1, updatedAt: -1 })
      .lean()
      .exec();
    const availableFavorites =
      await this.consumerEligibility.getConsumerAvailableRestaurantIds(
        consumer.favorites || [],
      );
    return this.mapConsumerResponse(consumer, addresses, availableFavorites);
  }

  async updateProfile(userId: string, updateData: any) {
    if (updateData.favorites !== undefined) {
      const availableFavorites =
        await this.consumerEligibility.getConsumerAvailableRestaurantIds(
          updateData.favorites,
        );
      const availableFavoriteSet = new Set(availableFavorites);
      if (
        updateData.favorites.some((id: string) => !availableFavoriteSet.has(id))
      ) {
        throw new NotFoundException('Restaurant not found');
      }
    }

    const consumer = await this.consumerModel
      .findOneAndUpdate({ userId }, updateData, { new: true, upsert: true })
      .exec();

    const availableFavorites =
      await this.consumerEligibility.getConsumerAvailableRestaurantIds(
        consumer.favorites || [],
      );
    return this.mapConsumerResponse(consumer, [], availableFavorites);
  }

  async toggleFavorite(userId: string, restaurantId: string) {
    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      throw new BadRequestException('Invalid restaurantId');
    }

    const consumer = await this.consumerModel.findOne({ userId }).exec();
    if (!consumer) {
      await this.consumerEligibility.assertConsumerAvailable(restaurantId);
      const newConsumer = await this.consumerModel.create({
        userId,
        favorites: [restaurantId],
        orderHistory: [],
      });
      return this.mapConsumerResponse(newConsumer);
    }

    const isFavorited = consumer.favorites.includes(restaurantId);
    if (isFavorited) {
      consumer.favorites = consumer.favorites.filter(
        (id) => id !== restaurantId,
      );
    } else {
      await this.consumerEligibility.assertConsumerAvailable(restaurantId);
      consumer.favorites.push(restaurantId);
    }
    await consumer.save();

    const availableFavorites =
      await this.consumerEligibility.getConsumerAvailableRestaurantIds(
        consumer.favorites,
      );
    return this.mapConsumerResponse(consumer, [], availableFavorites);
  }

  // async toggleFavorite(userId: string, vendorId: string) {
  //   const consumer = await this.consumerModel.findOne({ userId }).exec();
  //   if (!consumer) {
  //     const newConsumer = await this.consumerModel.create({
  //       userId,
  //       favorites: [vendorId],
  //       orderHistory: [],
  //     });
  //     return this.mapConsumerResponse(newConsumer);
  //   }

  //   if (!mongoose.Types.ObjectId.isValid(vendorId)) {
  //     throw new BadRequestException('Invalid vendorId');
  //   }

  //   const vendorExists = await this.vendorModel.findById(vendorId).exec();
  //   if (!vendorExists) {
  //     throw new NotFoundException('Vendor not found');
  //   }

  //   const isFavorited = consumer.favorites.includes(vendorId);
  //   if (isFavorited) {
  //     consumer.favorites = consumer.favorites.filter((id) => id !== vendorId);
  //   } else {
  //     consumer.favorites.push(vendorId);
  //   }
  //   await consumer.save();

  //   return this.mapConsumerResponse(consumer);
  // }

  async getOrders(userId: string) {
    const consumer = await this.consumerModel.findOne({ userId }).exec();
    if (!consumer) {
      throw new NotFoundException('Consumer not found');
    }
    return consumer.orderHistory;
  }

  private mapConsumerResponse(
    consumer: any,
    addresses: any[] = [],
    availableFavoriteIds: string[] = consumer.favorites || [],
  ): ConsumerResponseDto & { addresses?: any[] } {
    return {
      id: consumer._id.toString(),
      userId: consumer.userId,
      favorites: (consumer.favorites || []).filter((id) =>
        availableFavoriteIds.includes(id.toString()),
      ),
      createdAt: consumer.createdAt,
      updatedAt: consumer.updatedAt,
      addresses: addresses.map((address) => ({
        id: address._id.toString(),
        label: address.label,
        addressLine: address.addressLine,
        // consumerId: address.consumerId,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
        country: address.country,
        location: address.location,
        instructions: address.instructions,
        isDefault: address.isDefault,
        createdAt: address.createdAt,
        updatedAt: address.updatedAt,
      })),
    };
  }
}
