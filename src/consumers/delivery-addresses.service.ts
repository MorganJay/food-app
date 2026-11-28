import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DeliveryAddress,
  DeliveryAddressDocument,
} from '../schemas/DeliveryAddress.schema';
import {
  CreateDeliveryAddressDto,
  DeliveryAddressResponseDto,
  UpdateDeliveryAddressDto,
} from './dto/delivery-address.dto';

@Injectable()
export class DeliveryAddressesService {
  constructor(
    @InjectModel(DeliveryAddress.name)
    private addressModel: Model<DeliveryAddressDocument>,
  ) {}

  async create(
    userId: string,
    dto: CreateDeliveryAddressDto,
  ): Promise<DeliveryAddressResponseDto> {
    if (!dto.addressLine) {
      throw new BadRequestException('addressLine is required');
    }
    if (dto.isDefault) {
      await this.addressModel
        .updateMany({ userId, isDeleted: { $ne: true } }, { isDefault: false })
        .exec();
    }
    const created = new this.addressModel({ ...dto, userId });
    const saved = await created.save();

    return this.mapDeliveryAddressResponse(saved);
  }

  async findByUser(userId: string): Promise<DeliveryAddressResponseDto[]> {
    const addresses = await this.addressModel
      .find({ userId, isDeleted: { $ne: true } })
      .select(
        '_id label addressLine city state postalCode country location instructions isDefault createdAt updatedAt',
      )
      .sort({ isDefault: -1, updatedAt: -1 })
      .lean()
      .exec();

    return addresses.map((address) => this.mapDeliveryAddressResponse(address));
  }

  async findById(
    id: string,
    userId: string,
  ): Promise<DeliveryAddressResponseDto> {
    const addr = await this.addressModel
      .findOne({ _id: id, userId, isDeleted: { $ne: true } })
      .exec();
    if (!addr) throw new NotFoundException('Address not found');
    return this.mapDeliveryAddressResponse(addr);
  }

  async update(
    id: string,
    userId: string,
    dto: UpdateDeliveryAddressDto,
  ): Promise<DeliveryAddressResponseDto> {
    if (dto.isDefault) {
      await this.addressModel
        .updateMany({ userId, isDeleted: { $ne: true } }, { isDefault: false })
        .exec();
    }
    const updated = await this.addressModel
      .findOneAndUpdate({ _id: id, userId, isDeleted: { $ne: true } }, dto, {
        new: true,
      })
      .exec();
    if (!updated) throw new NotFoundException('Address not found');
    return this.mapDeliveryAddressResponse(updated);
  }

  async remove(
    id: string,
    userId: string,
  ): Promise<DeliveryAddressResponseDto> {
    const removed = await this.addressModel
      .findOneAndUpdate(
        { _id: id, userId, isDeleted: { $ne: true } },
        { isDeleted: true },
        { new: true },
      )
      .exec();
    if (!removed) throw new NotFoundException('Address not found');
    return this.mapDeliveryAddressResponse(removed);
  }

  async countForUser(userId: string): Promise<number> {
    return this.addressModel
      .countDocuments({ userId, isDeleted: { $ne: true } })
      .exec();
  }

  private mapDeliveryAddressResponse(address: any): DeliveryAddressResponseDto {
    return {
      id: address._id.toString(),
      label: address.label,
      addressLine: address.addressLine,
      city: address.city,
      state: address.state,
      postalCode: address.postalCode,
      country: address.country,

      location: address.location
        ? {
            lat: address.location.lat,
            lng: address.location.lng,
          }
        : undefined,

      instructions: address.instructions,
      isDefault: address.isDefault,
      createdAt: address.createdAt,
      updatedAt: address.updatedAt,
    };
  }
}
