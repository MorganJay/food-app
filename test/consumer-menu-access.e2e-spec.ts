import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { CartsController } from '../src/carts/carts.controller';
import { CartsService } from '../src/carts/carts.service';
import { DbglService } from '../src/dbgl/dbgl.service';
import { DeliveryOrdersController } from '../src/delivery-orders/delivery-orders.controller';
import { DeliveryOrdersService } from '../src/delivery-orders/delivery-orders.service';
import {
  JwtAuthGuard,
  OptionalJwtAuthGuard,
} from '../src/auth/strategies/jwt.strategy';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersGateway } from '../src/orders/orders.gateway';
import { OrdersService } from '../src/orders/orders.service';
import { ProductsController } from '../src/products/products.controller';
import { ProductsService } from '../src/products/products.service';
import { RestaurantsController } from '../src/restaurants/restaurants.controller';
import { RestaurantsService } from '../src/restaurants/restaurants.service';
import { RolesGuard } from '../src/auth/roles.guard';
import { UserRole } from '../src/schemas/User.schema';
import { VendorsController } from '../src/vendors/vendors.controller';
import { VendorsService } from '../src/vendors/vendors.service';
import { ReviewsController } from '../src/reviews/reviews.controller';
import { ReviewsService } from '../src/reviews/reviews.service';

describe('Consumer menu access API (e2e)', () => {
  let app: INestApplication;

  const restaurantsService = {
    findAll: jest.fn(),
    findById: jest.fn(),
    findNearby: jest.fn(),
    search: jest.fn(),
  };
  const productsService = {
    findAll: jest.fn(),
    findById: jest.fn(),
    findByRestaurant: jest.fn(),
    findByRestaurantForManagement: jest.fn(),
    search: jest.fn(),
  };
  const cartsService = { addItem: jest.fn() };
  const ordersService = { create: jest.fn() };
  const ordersGateway = {
    emitOrderStatus: jest.fn(),
    emitRiderAssignment: jest.fn(),
  };
  const dbglService = { createOrder: jest.fn() };
  const deliveryOrdersService = {};
  const vendorsService = {
    listAll: jest.fn(),
    findById: jest.fn(),
  };
  const reviewsService = {
    findByProduct: jest.fn(),
    findByVendor: jest.fn(),
  };

  const mockJwtGuard = {
    canActivate: (context) => {
      const req = context.switchToHttp().getRequest();
      req.user = {
        sub: 'api-test-user',
        role: req.headers['x-test-role'] || UserRole.CONSUMER,
      };
      return true;
    },
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      controllers: [
        RestaurantsController,
        ProductsController,
        VendorsController,
        ReviewsController,
        CartsController,
        OrdersController,
        DeliveryOrdersController,
      ],
      providers: [
        { provide: RestaurantsService, useValue: restaurantsService },
        { provide: ProductsService, useValue: productsService },
        { provide: VendorsService, useValue: vendorsService },
        { provide: ReviewsService, useValue: reviewsService },
        { provide: CartsService, useValue: cartsService },
        { provide: OrdersService, useValue: ordersService },
        { provide: OrdersGateway, useValue: ordersGateway },
        { provide: DbglService, useValue: dbglService },
        { provide: DeliveryOrdersService, useValue: deliveryOrdersService },
        RolesGuard,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(mockJwtGuard)
      .overrideGuard(OptionalJwtAuthGuard)
      .useValue(mockJwtGuard)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 404 for an inaccessible restaurant detail', async () => {
    restaurantsService.findById.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await request(app.getHttpServer())
      .get('/api/v1/restaurants/64f123abc1234567890efabc')
      .expect(404);
  });

  it('keeps approved closed-store details and menus visible with a closed status', async () => {
    restaurantsService.findById.mockResolvedValue({
      id: 'restaurant-1',
      isOpen: false,
    });
    productsService.findById.mockResolvedValue({
      id: 'product-1',
      restaurantIsOpen: false,
    });
    productsService.findByRestaurant.mockResolvedValue([
      { id: 'product-1', restaurantIsOpen: false },
    ]);

    await request(app.getHttpServer())
      .get('/api/v1/restaurants/restaurant-1')
      .expect(200)
      .expect({ id: 'restaurant-1', isOpen: false });
    await request(app.getHttpServer())
      .get('/api/v1/products/product-1')
      .expect(200)
      .expect({ id: 'product-1', restaurantIsOpen: false });
    await request(app.getHttpServer())
      .get('/api/v1/products/restaurant/restaurant-1')
      .expect(200)
      .expect([{ id: 'product-1', restaurantIsOpen: false }]);
  });

  it('returns 404 when direct menu lookups target an unapproved vendor', async () => {
    productsService.findById.mockRejectedValue(
      new NotFoundException('Product not found'),
    );
    productsService.findByRestaurant.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await request(app.getHttpServer())
      .get('/api/v1/products/64f123abc1234567890efabc')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/products/restaurant/64f123abc1234567890efabc')
      .expect(404);
  });

  it('returns 404 for public vendor details when the store is unavailable', async () => {
    vendorsService.findById.mockRejectedValue(
      new NotFoundException('Vendor not found'),
    );

    await request(app.getHttpServer())
      .get('/api/v1/vendors/64f123abc1234567890efabc')
      .expect(404);
  });

  it('returns 404 for reviews belonging to an unapproved vendor or store', async () => {
    reviewsService.findByProduct.mockRejectedValue(
      new NotFoundException('Product not found'),
    );
    reviewsService.findByVendor.mockRejectedValue(
      new NotFoundException('Vendor not found'),
    );

    await request(app.getHttpServer())
      .get('/api/v1/reviews/product/64f123abc1234567890efabc')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/vendor/64f123abc1234567890efabc')
      .expect(404);
  });

  it('returns 404 when adding a product from an inaccessible store', async () => {
    cartsService.addItem.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await request(app.getHttpServer())
      .post('/api/v1/carts/items')
      .send({ productId: '64f123abc1234567890efabc', quantity: 1 })
      .expect(404);
  });

  it('returns 404 when placing an order for an inaccessible store', async () => {
    ordersService.create.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .send({
        restaurantId: '64f123abc1234567890efabc',
        items: [
          {
            productId: '64f123abc1234567890efabd',
            quantity: 1,
            price: 100,
            name: 'Meal',
          },
        ],
        deliveryAddress: { addressLine: '123 Test Street' },
      })
      .expect(404);
  });

  it('prevents consumers from bypassing checkout through raw delivery creation', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/delivery-orders')
      .send({ vendor_name: 'Unverified vendor' })
      .expect(403);

    expect(dbglService.createOrder).not.toHaveBeenCalled();
  });

  it('keeps the dedicated menu-management route available to vendors', async () => {
    productsService.findByRestaurantForManagement.mockResolvedValue([
      { id: 'product-1' },
    ]);

    await request(app.getHttpServer())
      .get('/api/v1/products/restaurant/64f123abc1234567890efabc/manage')
      .set('x-test-role', UserRole.VENDOR)
      .expect(200)
      .expect([{ id: 'product-1' }]);

    expect(productsService.findByRestaurantForManagement).toHaveBeenCalledWith(
      '64f123abc1234567890efabc',
      { sub: 'api-test-user', role: UserRole.VENDOR },
      0,
      20,
    );
  });
});
