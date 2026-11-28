import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConsumersService } from './consumers.service';
import { ConsumersController } from './consumers.controller';
import { Consumer, ConsumerSchema } from '../schemas/Consumer.schema';
import {
  DeliveryAddress,
  DeliveryAddressSchema,
} from '../schemas/DeliveryAddress.schema';
import { DeliveryAddressesService } from './delivery-addresses.service';
import { DeliveryAddressesController } from './delivery-addresses.controller';
import { ConsumerRestaurantEligibilityModule } from '../restaurants/consumer-restaurant-eligibility.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Consumer.name, schema: ConsumerSchema },
      { name: DeliveryAddress.name, schema: DeliveryAddressSchema },
    ]),
    ConsumerRestaurantEligibilityModule,
  ],
  providers: [ConsumersService, DeliveryAddressesService],
  controllers: [ConsumersController, DeliveryAddressesController],
  exports: [ConsumersService, DeliveryAddressesService],
})
export class ConsumersModule {}
