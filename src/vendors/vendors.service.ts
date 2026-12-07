import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { Model } from 'mongoose';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import {
  CreateVendorDto,
  UpdateVendorDto,
  VendorResponseDto,
} from './dto/create-vendor.dto';
import { mapToGeoLocation } from '../common/geojson';
import { deleteFromCloudinary } from 'src/common/utils/cloudinary.util';
import { NinVerificationDto } from './dto/nin-verification-vendor.dto';
import { Order, OrderDocument, OrderStatus } from 'src/schemas/Order.schema';
import { Restaurant, RestaurantDocument } from 'src/schemas/Restaurant.schema';
import { ConsumerRestaurantEligibilityService } from '../restaurants/consumer-restaurant-eligibility.service';
import {
  findVendorIdsByLocation,
  VendorLocationFilter,
} from './vendor-location-query';

@Injectable()
export class VendorsService {
  private readonly logger = new Logger(VendorsService.name);

  constructor(
    @InjectModel(Vendor.name) private vendorModel: Model<VendorDocument>,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Restaurant.name)
    private readonly restaurantModel: Model<RestaurantDocument>,
    private readonly consumerEligibility: ConsumerRestaurantEligibilityService,
  ) {}

  async listAll(
    skip: number = 0,
    limit: number = 20,
    sortBy: string = 'avgRating',
    isVerified?: boolean,
    locationFilter?: VendorLocationFilter,
  ) {
    const vendorIds =
      await this.consumerEligibility.getConsumerVisibleVendorIds();
    if (vendorIds.length === 0) return [];

    const filteredVendorIds = locationFilter
      ? await findVendorIdsByLocation(
          this.vendorModel,
          this.restaurantModel,
          locationFilter,
          isVerified !== undefined ? { isVerified } : {},
          vendorIds,
        )
      : vendorIds;
    if (filteredVendorIds.length === 0) return [];

    const vendors = await this.vendorModel
      .find({
        _id: { $in: filteredVendorIds },
        ...(isVerified !== undefined ? { isVerified } : {}),
      })
      .select(
        '_id businessName description image.secure_url location address workingDays avgRating reviewsCount orderType isVerified createdAt updatedAt',
      )
      .sort({ [sortBy]: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    return this.mapVendorResponses(vendors);
  }

  async findById(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid vendor ID: ${id}`);
    }

    const vendor =
      await this.consumerEligibility.assertConsumerVisibleVendor(id);
    return (await this.mapVendorResponses([vendor]))[0];
  }

  async createVendor(userId: string, createVendor: CreateVendorDto) {
    const existing = await this.vendorModel
      .findOne({ businessName: createVendor.businessName })
      .exec();

    if (existing) {
      throw new BadRequestException('Vendor name already exists');
    }

    const geo = createVendor.location
      ? mapToGeoLocation(
          createVendor.location.longitude,
          createVendor.location.latitude,
        )
      : null;

    const vendorData: any = {
      userId,
      businessName: createVendor.businessName,
      description: createVendor.description,
      address: createVendor.location?.address,
      location: geo,
      isVerified: false,
    };

    const vendor = await this.vendorModel.create(vendorData);
    return this.mapVendorResponse(vendor, true);
  }

  async updateProfile(userId: string, updateData: UpdateVendorDto) {
    const vendor = await this.vendorModel.findOne({ userId }).exec();
    if (!vendor) {
      throw new NotFoundException(
        'Vendor profile not found for this user account context.',
      );
    }

    // Check business name uniqueness if it's being updated
    if (
      updateData.businessName &&
      updateData.businessName !== vendor.businessName
    ) {
      const existing = await this.vendorModel
        .findOne({ businessName: updateData.businessName })
        .exec();
      if (existing) {
        throw new BadRequestException('Vendor name already exists');
      }
    }

    const geo = updateData.location
      ? mapToGeoLocation(
          updateData.location.longitude,
          updateData.location.latitude,
        )
      : undefined;

    const updatePayload: any = {};

    if (updateData.businessName !== undefined) {
      updatePayload.businessName = updateData.businessName;
    }

    if (updateData.description !== undefined) {
      updatePayload.description = updateData.description;
    }

    if (updateData.location?.address !== undefined) {
      updatePayload.address = updateData.location.address;
    }

    if (geo) {
      updatePayload.location = geo;
    }

    const updatedVendor = await this.vendorModel
      .findByIdAndUpdate(vendor._id, updatePayload, { new: true })
      .exec();

    if (!updatedVendor) {
      throw new NotFoundException('Failed to update vendor profile.');
    }

    return this.mapVendorResponse(updatedVendor, true);
  }

  async submitNin(userId: string, dto: NinVerificationDto) {
    const vendor = await this.vendorModel.findOne({ userId }).exec();

    if (!vendor) {
      throw new NotFoundException(
        `Vendor profile tracking context not found for user ID ${userId}`,
      );
    }

    if (!dto.ninDocument || !dto.ninDocument.url) {
      throw new BadRequestException(
        'A pre-uploaded NIN document verification payload is required.',
      );
    }

    if (!dto.selfie || !dto.selfie.url) {
      throw new BadRequestException(
        'A pre-uploaded face live selfie verification payload is required.',
      );
    }

    // Clean up older verification artifacts from Cloudinary
    if (vendor.ninDocument?.public_id) {
      await deleteFromCloudinary(vendor.ninDocument.public_id).catch((err) =>
        this.logger.error(
          'Failed to clear old verification image artifact:',
          err,
        ),
      );
    }
    if (vendor.selfie?.public_id) {
      await deleteFromCloudinary(vendor.selfie.public_id).catch((err) =>
        this.logger.error('Failed to clear old selfie artifact:', err),
      );
    }

    const updatePayload: any = {
      nin: dto.nin.trim(),
      isNinVerified: false,
      ninDocument: {
        secure_url: dto.ninDocument.url.trim(),
        public_id: dto.ninDocument.publicId.trim(),
      },
      selfie: {
        secure_url: dto.selfie.url.trim(),
        public_id: dto.selfie.publicId.trim(),
      },
    };

    const updated = await this.vendorModel
      .findOneAndUpdate({ userId }, updatePayload, { new: true })
      .exec();

    if (!updated) {
      throw new NotFoundException('Failed to process NIN submission.');
    }

    return this.mapVendorResponse(updated, true);
  }

  async verifyNin(vendorId: string) {
    if (!mongoose.Types.ObjectId.isValid(vendorId)) {
      throw new BadRequestException(`Invalid vendor ID: ${vendorId}`);
    }

    const vendor = await this.vendorModel.findById(vendorId).exec();

    if (!vendor) {
      throw new NotFoundException(`Vendor not found`);
    }

    vendor.isNinVerified = true;
    await vendor.save();

    return this.mapVendorResponse(vendor, true);
  }

  async getVendorMetrics(userId: string) {
    // Find the vendor by user ID
    const vendor = await this.vendorModel
      .findOne({ userId })
      .select('_id avgRating reviewsCount')
      .lean()
      .exec();
    if (!vendor) {
      throw new NotFoundException('Vendor profile not found');
    }

    const restaurant = await this.restaurantModel
      .findOne({ vendorId: vendor._id })
      .select('_id')
      .lean()
      .exec();

    if (!restaurant) {
      return {
        totalOrders: 0,
        totalEarnings: 0,
        avgRating: vendor.avgRating || 0,
        reviewsCount: vendor.reviewsCount || 0,
      };
    }

    // Aggregate orders for this vendor's restaurant where status is DELIVERED
    const stats = await this.orderModel.aggregate([
      {
        $match: {
          restaurantId: restaurant._id.toString(),
          status: OrderStatus.DELIVERED,
          paymentStatus: 'paid',
          isDeleted: false,
        },
      },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalEarnings: { $sum: '$subtotal' }, // Summing food subtotal
        },
      },
    ]);

    const metrics = stats[0] || { totalOrders: 0, totalEarnings: 0 };

    return {
      totalOrders: metrics.totalOrders,
      totalEarnings: metrics.totalEarnings,
      avgRating: vendor.avgRating || 0,
      reviewsCount: vendor.reviewsCount || 0,
    };
  }

  private async mapVendorResponses(
    vendors: any[],
  ): Promise<VendorResponseDto[]> {
    if (vendors.length === 0) return [];

    const vendorIds = vendors.map((vendor) => vendor._id.toString());
    const restaurants = await this.restaurantModel
      .find({
        vendorId: { $in: vendorIds },
        isDeleted: { $ne: true },
      })
      .sort({ updatedAt: -1 })
      .select('vendorId address location')
      .lean()
      .exec();
    const restaurantByVendorId = new Map<string, any>();
    for (const restaurant of restaurants) {
      const vendorId = restaurant.vendorId?.toString();
      if (vendorId && !restaurantByVendorId.has(vendorId)) {
        restaurantByVendorId.set(vendorId, restaurant);
      }
    }

    return vendors.map((vendor) =>
      this.mapVendorResponse(
        vendor,
        false,
        restaurantByVendorId.get(vendor._id.toString()),
      ),
    );
  }

  private mapVendorResponse(
    vendor: any,
    includeNinVerificationStatus = false,
    restaurant?: any,
  ): VendorResponseDto {
    if (!vendor) {
      return null;
    }

    const geoLocation =
      vendor.location?.coordinates?.length >= 2
        ? vendor.location
        : restaurant?.location;
    const coordinates = geoLocation?.coordinates;
    const address =
      vendor.address?.trim() || restaurant?.address?.trim() || undefined;
    const hasCoordinates =
      Array.isArray(coordinates) && coordinates.length >= 2;

    return {
      id: vendor._id?.toString(),
      businessName: vendor.businessName,
      description: vendor.description,
      isVerified: vendor.isVerified,
      location:
        address || hasCoordinates
          ? {
              ...(address ? { address } : {}),
              ...(hasCoordinates
                ? {
                    latitude: coordinates[1],
                    longitude: coordinates[0],
                  }
                : {}),
            }
          : null,
      image: vendor.image?.secure_url,
      workingDays: vendor.workingDays,
      orderType: vendor.orderType,
      ...(includeNinVerificationStatus
        ? { isNinVerified: vendor.isNinVerified }
        : {}),

      createdAt: vendor.createdAt,
      updatedAt: vendor.updatedAt,
    };
  }
}
