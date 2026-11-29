import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { APP_GUARD, ModulesContainer } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { Model, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { ROLES_KEY } from '../src/auth/roles.decorator';
import {
  DeliveryAddress,
  DeliveryAddressDocument,
} from '../src/schemas/DeliveryAddress.schema';
import { Product, ProductDocument } from '../src/schemas/Product.schema';
import {
  Restaurant,
  RestaurantDocument,
} from '../src/schemas/Restaurant.schema';
import { User, UserDocument, UserRole } from '../src/schemas/User.schema';
import { Vendor, VendorDocument } from '../src/schemas/Vendor.schema';

interface ApiRoute {
  method: RequestMethod;
  path: string;
  guarded: boolean;
  roles: string[];
}

const routeId = '64f123abc1234567890efabc';

function getPathValues(path: unknown): string[] {
  if (Array.isArray(path)) return path.map(String);
  return [typeof path === 'string' ? path : ''];
}

function discoverApiRoutes(app: INestApplication): ApiRoute[] {
  const modules = app.get(ModulesContainer);
  const controllers = new Set<object>();

  for (const module of modules.values()) {
    for (const wrapper of module.controllers.values()) {
      if (wrapper.metatype) controllers.add(wrapper.metatype);
    }
  }

  const routes: ApiRoute[] = [];
  for (const controller of controllers) {
    const prototype = Reflect.get(controller, 'prototype') as object;
    const controllerPaths = getPathValues(
      Reflect.getMetadata(PATH_METADATA, controller),
    );
    const controllerGuards =
      Reflect.getMetadata(GUARDS_METADATA, controller) || [];

    for (const propertyName of Object.getOwnPropertyNames(prototype)) {
      const handler = Reflect.get(prototype, propertyName);
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      if (method === undefined) continue;

      const routePaths = getPathValues(
        Reflect.getMetadata(PATH_METADATA, handler),
      );
      const handlerGuards = Reflect.getMetadata(GUARDS_METADATA, handler) || [];
      const roles =
        Reflect.getMetadata(ROLES_KEY, handler) ||
        Reflect.getMetadata(ROLES_KEY, controller) ||
        [];

      for (const controllerPath of controllerPaths) {
        for (const routePath of routePaths) {
          routes.push({
            method,
            path: [controllerPath, routePath]
              .filter(Boolean)
              .join('/')
              .replace(/\\/g, '/'),
            guarded: controllerGuards.length > 0 || handlerGuards.length > 0,
            roles,
          });
        }
      }
    }
  }

  return routes;
}

function makeRequest(
  server: ReturnType<INestApplication['getHttpServer']>,
  method: RequestMethod,
  path: string,
  includeSearchParams = false,
  token?: string,
) {
  const query = includeSearchParams
    ? {
        q: 'api-route-smoke-no-match',
        latitude: '0',
        longitude: '0',
        radius: '1',
      }
    : undefined;

  switch (method) {
    case RequestMethod.GET: {
      let test = request(server).get(path);
      if (query) test = test.query(query);
      return token ? test.set('Authorization', `Bearer ${token}`) : test;
    }
    case RequestMethod.POST:
      return token
        ? request(server)
            .post(path)
            .set('Authorization', `Bearer ${token}`)
            .send({})
        : request(server).post(path).send({});
    case RequestMethod.PUT:
      return token
        ? request(server)
            .put(path)
            .set('Authorization', `Bearer ${token}`)
            .send({})
        : request(server).put(path).send({});
    case RequestMethod.PATCH:
      return token
        ? request(server)
            .patch(path)
            .set('Authorization', `Bearer ${token}`)
            .send({})
        : request(server).patch(path).send({});
    case RequestMethod.DELETE:
      return token
        ? request(server).delete(path).set('Authorization', `Bearer ${token}`)
        : request(server).delete(path);
    default:
      throw new Error(`Unsupported HTTP method in API route test: ${method}`);
  }
}

describe('Backend API route coverage (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_GUARD)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: 'health', method: RequestMethod.GET }],
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated requests on every guarded route', async () => {
    const routes = discoverApiRoutes(app).filter(
      (route) =>
        route.guarded && route.path !== 'products/restaurant/:restaurantId',
    );
    expect(routes.length).toBeGreaterThan(50);

    for (const route of routes) {
      const path = route.path.replace(/:([^/]+)/g, routeId);
      const url = `/api/v1/${path}`.replace(/\/+/g, '/');
      const response = await makeRequest(
        app.getHttpServer(),
        route.method,
        url,
      );

      expect(response.status).toBe(401);
    }
  });

  it('executes safe authenticated GET routes with their required role', async () => {
    const routes = discoverApiRoutes(app).filter(
      (route) =>
        route.guarded &&
        route.method === RequestMethod.GET &&
        !route.path.startsWith('payments/verify/') &&
        !route.path.startsWith('delivery-orders/provider-status/'),
    );
    expect(routes.length).toBeGreaterThan(10);

    const jwtService = app.get(JwtService);
    for (const route of routes) {
      const path = route.path.replace(/:([^/]+)/g, routeId);
      const url = `/api/v1/${path}`.replace(/\/+/g, '/');
      const token = jwtService.sign({
        sub: routeId,
        username: 'route-smoke-test',
        role: route.roles[0] || UserRole.CONSUMER,
      });
      const response = await makeRequest(
        app.getHttpServer(),
        route.method,
        url,
        true,
        token,
      );

      expect([200, 400, 403, 404]).toContain(response.status);
    }
  });

  it('executes every public GET route without an internal server error', async () => {
    const routes = discoverApiRoutes(app).filter(
      (route) =>
        (!route.guarded ||
          route.path === 'products/restaurant/:restaurantId') &&
        route.method === RequestMethod.GET,
    );
    expect(routes.length).toBeGreaterThan(5);

    for (const route of routes) {
      const path = route.path.replace(/:([^/]+)/g, routeId);
      const url =
        path === 'health' ? '/health' : `/api/v1/${path}`.replace(/\/+/g, '/');
      const response = await makeRequest(
        app.getHttpServer(),
        route.method,
        url,
        true,
      );

      expect([200, 400, 404]).toContain(response.status);
    }
  });

  it('rejects invalid requests on every public write route', async () => {
    const routes = discoverApiRoutes(app).filter(
      (route) => !route.guarded && route.method !== RequestMethod.GET,
    );
    expect(routes.length).toBeGreaterThan(3);

    for (const route of routes) {
      const path = route.path.replace(/:([^/]+)/g, routeId);
      const url = `/api/v1/${path}`.replace(/\/+/g, '/');
      const response = await makeRequest(
        app.getHttpServer(),
        route.method,
        url,
      );

      expect([400, 401, 403]).toContain(response.status);
    }
  });

  it('creates, lists, updates, and soft-deletes an address through the real API', async () => {
    const userId = new Types.ObjectId().toString();
    const token = app.get(JwtService).sign({
      sub: userId,
      role: UserRole.CONSUMER,
    });
    const addressModel = app.get<Model<DeliveryAddressDocument>>(
      getModelToken(DeliveryAddress.name),
    );

    try {
      const createResponse = await request(app.getHttpServer())
        .post('/api/v1/consumers/addresses')
        .set('Authorization', `Bearer ${token}`)
        .send({
          label: 'Integration home',
          addressLine: '123 Test Road',
          city: 'Test City',
          country: 'NG',
          isDefault: true,
        })
        .expect(201);
      const addressId = createResponse.body.id;
      expect(addressId).toBeTruthy();

      const listResponse = await request(app.getHttpServer())
        .get('/api/v1/consumers/addresses')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(listResponse.body).toHaveLength(1);
      expect(listResponse.body[0]).toMatchObject({
        id: addressId,
        label: 'Integration home',
      });

      await request(app.getHttpServer())
        .put(`/api/v1/consumers/addresses/${addressId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ instructions: 'Leave at the side door' })
        .expect(200)
        .expect(({ body }) =>
          expect(body.instructions).toBe('Leave at the side door'),
        );

      await request(app.getHttpServer())
        .delete(`/api/v1/consumers/addresses/${addressId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const remainingAddresses = await request(app.getHttpServer())
        .get('/api/v1/consumers/addresses')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(remainingAddresses.body).toEqual([]);
    } finally {
      await addressModel.deleteMany({ userId }).exec();
    }
  });

  it('returns vendor meals from management when the store is closed and unverified', async () => {
    const userId = new Types.ObjectId().toString();
    const token = app.get(JwtService).sign({
      sub: userId,
      role: UserRole.VENDOR,
    });
    const vendorModel = app.get<Model<VendorDocument>>(
      getModelToken(Vendor.name),
    );
    const restaurantModel = app.get<Model<RestaurantDocument>>(
      getModelToken(Restaurant.name),
    );
    const productModel = app.get<Model<ProductDocument>>(
      getModelToken(Product.name),
    );
    const businessName = `Meal API test ${userId}`;
    let restaurantId: string | undefined;

    try {
      const location = { type: 'Point', coordinates: [3.947, 7.3775] };
      const vendor = await vendorModel.create({
        userId,
        businessName,
        location,
        isVerified: false,
      });
      const restaurant = await restaurantModel.create({
        name: `Meal API restaurant ${userId}`,
        vendorId: vendor._id.toString(),
        location,
        isActive: false,
        bannerImage: {
          secure_url: 'https://example.test/banner.jpg',
          public_id: `meal-api-test-${userId}`,
        },
      });
      restaurantId = restaurant._id.toString();

      const createResponse = await request(app.getHttpServer())
        .post('/api/v1/products/restaurant')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurantId,
          name: 'Integration meal',
          description: 'Meal created by the vendor integration test',
          price: 2800,
          unit: 'portion',
          category: 'Main meals',
        })
        .expect(201);

      const menuResponse = await request(app.getHttpServer())
        .get(`/api/v1/products/restaurant/${restaurantId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(menuResponse.body).toContainEqual(
        expect.objectContaining({
          id: createResponse.body.id,
          name: 'Integration meal',
          restaurantId,
          isAvailable: true,
        }),
      );

      await request(app.getHttpServer())
        .get(`/api/v1/products/restaurant/${restaurantId}`)
        .expect(404);
    } finally {
      if (restaurantId) {
        await productModel.deleteMany({ restaurantId }).exec();
        await restaurantModel.deleteOne({ _id: restaurantId }).exec();
      }
      await vendorModel.deleteOne({ userId }).exec();
    }
  });

  it('lets consumers browse an approved closed store but blocks adding its meals to a cart', async () => {
    const userId = new Types.ObjectId().toString();
    const vendorToken = app.get(JwtService).sign({
      sub: userId,
      role: UserRole.VENDOR,
    });
    const consumerToken = app.get(JwtService).sign({
      sub: new Types.ObjectId().toString(),
      role: UserRole.CONSUMER,
    });
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const vendorModel = app.get<Model<VendorDocument>>(
      getModelToken(Vendor.name),
    );
    const restaurantModel = app.get<Model<RestaurantDocument>>(
      getModelToken(Restaurant.name),
    );
    const productModel = app.get<Model<ProductDocument>>(
      getModelToken(Product.name),
    );
    const businessName = `Approved closed-store test ${userId}`;
    let restaurantId: string | undefined;
    let productId: string | undefined;

    try {
      await userModel.create({
        _id: userId,
        username: `closed-store-${userId}`,
        firstName: 'Closed',
        lastName: 'Store',
        email: `${userId}@example.test`,
        phoneNumber: `+${userId}`,
        role: UserRole.VENDOR,
        isActive: true,
      });
      const location = { type: 'Point', coordinates: [3.947, 7.3775] };
      const vendor = await vendorModel.create({
        userId,
        businessName,
        location,
        isVerified: true,
      });
      const restaurant = await restaurantModel.create({
        name: `Approved closed restaurant ${userId}`,
        vendorId: vendor._id.toString(),
        location,
        isActive: false,
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        openHours: '08:00',
        closeHours: '22:00',
        bannerImage: {
          secure_url: 'https://example.test/banner.jpg',
          public_id: `approved-closed-test-${userId}`,
        },
      });
      restaurantId = restaurant._id.toString();

      const createResponse = await request(app.getHttpServer())
        .post('/api/v1/products/restaurant')
        .set('Authorization', `Bearer ${vendorToken}`)
        .send({
          restaurantId,
          name: 'Approved closed-store meal',
          description: 'Visible to consumers while the store is closed',
          price: 1800,
          unit: 'portion',
          category: 'Main meals',
        })
        .expect(201);
      productId = createResponse.body.id;

      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${restaurantId}`)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            id: restaurantId,
            isActive: false,
            isOpen: false,
          }),
        );

      await request(app.getHttpServer())
        .get(`/api/v1/products/restaurant/${restaurantId}`)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toContainEqual(
            expect.objectContaining({
              id: productId,
              restaurantId,
              restaurantIsOpen: false,
            }),
          ),
        );

      await request(app.getHttpServer())
        .get(`/api/v1/products/${productId}`)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            id: productId,
            restaurantIsOpen: false,
          }),
        );

      await request(app.getHttpServer())
        .post('/api/v1/carts/items')
        .set('Authorization', `Bearer ${consumerToken}`)
        .send({ productId, quantity: 1 })
        .expect(404);
    } finally {
      if (restaurantId) {
        await productModel.deleteMany({ restaurantId }).exec();
        await restaurantModel.deleteOne({ _id: restaurantId }).exec();
      }
      await vendorModel.deleteOne({ userId }).exec();
      await userModel.deleteOne({ _id: userId }).exec();
    }
  });
});
