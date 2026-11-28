import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReviewsService } from './reviews.service';
import { ReviewsController } from './reviews.controller';
import { Review, ReviewSchema } from '../schemas/Review.schema';
import { Product, ProductSchema } from '../schemas/Product.schema';
import { Vendor, VendorSchema } from '../schemas/Vendor.schema';
import { ConsumerRestaurantEligibilityModule } from '../restaurants/consumer-restaurant-eligibility.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Review.name, schema: ReviewSchema },
      { name: Product.name, schema: ProductSchema },
      { name: Vendor.name, schema: VendorSchema },
    ]),
    ConsumerRestaurantEligibilityModule,
  ],
  providers: [ReviewsService],
  controllers: [ReviewsController],
  exports: [ReviewsService],
})
export class ReviewsModule {}
