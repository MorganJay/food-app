import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CartsService } from './carts.service';
import { CartsController } from './carts.controller';
import { Cart, CartSchema } from '../schemas/Cart.schema';
import { Product, ProductSchema } from 'src/schemas/Product.schema';
import { ConsumerRestaurantEligibilityModule } from '../restaurants/consumer-restaurant-eligibility.module';

@Module({
  imports: [
    ConsumerRestaurantEligibilityModule,
    MongooseModule.forFeature([
      { name: Cart.name, schema: CartSchema },
      { name: Product.name, schema: ProductSchema },
    ]),
  ],
  providers: [CartsService],
  controllers: [CartsController],
  exports: [CartsService],
})
export class CartsModule {}
