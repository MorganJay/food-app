import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { Restaurant, RestaurantSchema } from '../schemas/Restaurant.schema';
import { Vendor, VendorSchema } from '../schemas/Vendor.schema';
import { User, UserSchema } from '../schemas/User.schema';
import { ConsumerRestaurantEligibilityService } from './consumer-restaurant-eligibility.service';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: Restaurant.name, schema: RestaurantSchema },
      { name: Vendor.name, schema: VendorSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  providers: [ConsumerRestaurantEligibilityService],
  exports: [ConsumerRestaurantEligibilityService],
})
export class ConsumerRestaurantEligibilityModule {}
