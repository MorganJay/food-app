import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { OrdersService } from './orders.service';
import { Order, OrderStatus } from '../schemas/Order.schema';
import { Cart } from '../schemas/Cart.schema';
import { Vendor } from '../schemas/Vendor.schema';
import { Rider } from '../schemas/Rider.schema';
import { DeliveryAddress } from '../schemas/DeliveryAddress.schema';
import { Restaurant } from '../schemas/Restaurant.schema';
import { User, UserRole } from '../schemas/User.schema';
import { OrderEventsService } from './order-events.service';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { DbglService } from '../dbgl/dbgl.service';
import { ConsumerRestaurantEligibilityService } from '../restaurants/consumer-restaurant-eligibility.service';
import { Product } from '../schemas/Product.schema';

describe('OrdersService', () => {
  let service: OrdersService;
  const orderSave = jest.fn();
  const orderModelMock: any = jest
    .fn()
    .mockImplementation(() => ({ save: orderSave }));
  orderModelMock.find = jest.fn();
  orderModelMock.findOne = jest.fn();
  orderModelMock.findOneAndUpdate = jest.fn();
  orderModelMock.countDocuments = jest.fn();
  orderModelMock.aggregate = jest.fn();
  const cartModel = {
    findOne: jest.fn(() => chainedExec()),
    findOneAndUpdate: jest.fn(() => chainedExec()),
  };
  const vendorModel = {
    findOne: jest.fn(() => chainedExec()),
    findById: jest.fn(() => chainedExec()),
  };
  const riderModel = { findOne: jest.fn(() => chainedExec()) };
  const restaurantModel = {
    findById: jest.fn(() => chainedExec()),
    findOne: jest.fn(() => chainedExec()),
  };
  const userModel = {
    findOne: jest.fn(() => chainedExec()),
    findById: jest.fn(() => chainedExec()),
  };
  const chainedExec = () => ({ exec: jest.fn() });
  const addressModel = {
    countDocuments: jest.fn().mockReturnValue(chainedExec()),
    create: jest.fn(),
  };
  const orderEventHandlers: Array<(event: any) => Promise<void> | void> = [];
  const orderEventsService = {
    subscribe: jest.fn((handler: (event: any) => Promise<void> | void) => {
      orderEventHandlers.push(handler);
    }),
    publish: jest.fn(async (event: any) => {
      await Promise.all(orderEventHandlers.map((handler) => handler(event)));
    }),
  };
  const notificationsService = { sendEmail: jest.fn(), sendSms: jest.fn() };
  const dbglService = { createOrder: jest.fn(), quote: jest.fn() };
  const productModel = { find: jest.fn(() => chainedExec()) };
  const restaurantEligibility = {
    assertConsumerAvailable: jest
      .fn()
      .mockResolvedValue({ _id: 'restaurant1' }),
  };

  beforeEach(async () => {
    orderSave.mockReset();
    orderModelMock.findOne.mockReset();
    orderModelMock.findOne.mockImplementation(() => chainedExec());
    orderModelMock.find.mockReset();
    orderModelMock.findOneAndUpdate.mockReset();
    orderModelMock.findOneAndUpdate.mockImplementation(() => chainedExec());
    orderModelMock.countDocuments.mockReset();
    orderModelMock.aggregate.mockReset();
    cartModel.findOne.mockReset();
    cartModel.findOne.mockImplementation(() => chainedExec());
    cartModel.findOneAndUpdate.mockReset();
    cartModel.findOneAndUpdate.mockImplementation(() => chainedExec());
    vendorModel.findOne.mockReset();
    vendorModel.findOne.mockImplementation(() => chainedExec());
    vendorModel.findById.mockReset();
    vendorModel.findById.mockImplementation(() => chainedExec());
    riderModel.findOne.mockReset();
    riderModel.findOne.mockImplementation(() => chainedExec());
    restaurantModel.findById.mockReset();
    restaurantModel.findById.mockImplementation(() => ({
      exec: jest.fn().mockResolvedValue({
        name: 'Test Restaurant',
        address: '10 Vendor Road, Lagos',
        location: { coordinates: [3.4, 6.5] },
      }),
    }));
    restaurantModel.findOne.mockReset();
    restaurantModel.findOne.mockImplementation(() => chainedExec());
    userModel.findOne.mockReset();
    userModel.findOne.mockImplementation(() => chainedExec());
    userModel.findById.mockReset();
    userModel.findById.mockImplementation(() => chainedExec());
    addressModel.countDocuments.mockReset();
    addressModel.countDocuments.mockImplementation(() => chainedExec());
    addressModel.create.mockReset();
    addressModel.create.mockResolvedValue(undefined);
    orderEventHandlers.length = 0;
    orderEventsService.subscribe.mockClear();
    orderEventsService.publish.mockClear();
    notificationsService.sendEmail.mockReset();
    notificationsService.sendEmail.mockResolvedValue(undefined);
    notificationsService.sendSms.mockReset();
    notificationsService.sendSms.mockResolvedValue(undefined);
    dbglService.createOrder.mockReset();
    dbglService.createOrder.mockResolvedValue(undefined);
    dbglService.quote.mockReset();
    dbglService.quote.mockResolvedValue({ total_amount: 2750 });
    productModel.find.mockReset();
    productModel.find.mockImplementation(() => ({
      exec: jest
        .fn()
        .mockResolvedValue([{ _id: 'prod1', restaurantId: 'restaurant1' }]),
    }));
    restaurantEligibility.assertConsumerAvailable.mockReset();
    restaurantEligibility.assertConsumerAvailable.mockResolvedValue({
      _id: 'restaurant1',
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getModelToken(Order.name), useValue: orderModelMock },
        { provide: getModelToken(Cart.name), useValue: cartModel },
        { provide: getModelToken(Vendor.name), useValue: vendorModel },
        { provide: getModelToken(Rider.name), useValue: riderModel },
        { provide: getModelToken(Restaurant.name), useValue: restaurantModel },
        {
          provide: getModelToken(DeliveryAddress.name),
          useValue: addressModel,
        },
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getModelToken(Product.name), useValue: productModel },
        {
          provide: ConsumerRestaurantEligibilityService,
          useValue: restaurantEligibility,
        },
        { provide: OrderEventsService, useValue: orderEventsService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: DbglService, useValue: dbglService },
        { provide: ConfigService, useValue: { get: jest.fn(() => undefined) } },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
    service.onModuleInit();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('only returns paid orders in the vendor restaurant order list', async () => {
    const query = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    orderModelMock.find.mockReturnValueOnce(query);

    await service.findByRestaurant('restaurant1', 10, 25);

    expect(orderModelMock.find).toHaveBeenCalledWith({
      restaurantId: 'restaurant1',
      paymentStatus: 'paid',
      isDeleted: false,
    });
    expect(query.skip).toHaveBeenCalledWith(10);
    expect(query.limit).toHaveBeenCalledWith(25);
  });

  it('counts and groups only paid orders in vendor restaurant analytics', async () => {
    orderModelMock.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(2),
    });
    orderModelMock.aggregate.mockResolvedValueOnce([
      { _id: OrderStatus.PREPARING, count: 2 },
    ]);

    await service.restaurantAnalytics('restaurant1');

    expect(orderModelMock.countDocuments).toHaveBeenCalledWith({
      restaurantId: 'restaurant1',
      paymentStatus: 'paid',
      isDeleted: false,
    });
    expect(orderModelMock.aggregate).toHaveBeenCalledWith([
      {
        $match: {
          restaurantId: 'restaurant1',
          paymentStatus: 'paid',
          isDeleted: false,
        },
      },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
  });

  it('revalidates restaurant access immediately before saving a new order', async () => {
    restaurantEligibility.assertConsumerAvailable
      .mockResolvedValueOnce({ _id: 'restaurant1' })
      .mockResolvedValueOnce({ _id: 'restaurant1' })
      .mockRejectedValueOnce(new NotFoundException('Restaurant not found'));
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348012345678',
      }),
    });
    cartModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ items: [] }),
    });

    await expect(
      service.create('consumer1', {
        restaurantId: 'restaurant1',
        items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Meal' }],
        deliveryAddress: {
          addressLine: '5 Test Road, Lagos',
        },
      } as any),
    ).rejects.toThrow(NotFoundException);

    expect(restaurantEligibility.assertConsumerAvailable).toHaveBeenCalledTimes(
      3,
    );
    expect(orderSave).not.toHaveBeenCalled();
  });

  it('continues to return a customers historical order after a store closes', async () => {
    const historicalOrder = {
      _id: { toString: () => 'order-1' },
      restaurantId: 'closed-restaurant',
      user: { userId: 'consumer1' },
      items: [],
    };
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(historicalOrder),
    });

    await expect(
      service.findById('order-1', {
        sub: 'consumer1',
        role: UserRole.CONSUMER,
      }),
    ).resolves.toMatchObject({ _id: 'order-1' });
    expect(
      restaurantEligibility.assertConsumerAvailable,
    ).not.toHaveBeenCalled();
  });

  it('saves the first delivery address when object is provided and no addresses exist', async () => {
    const savedOrder = {
      _id: 'order1',
      serialNumber: 1,
      userId: 'consumer1',
      vendorId: 'vendor1',
      items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Test' }],
      total: 100,
      deliveryAddress: { label: 'Home', addressLine: '123 Ring Road' },
      status: 'pending',
      notes: null,
      riderId: null,
      paymentStatus: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    orderSave.mockResolvedValue(savedOrder);
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348012345678',
      }),
    });
    cartModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ items: [] }),
    });
    addressModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(0),
    });
    addressModel.create.mockResolvedValue({
      consumerId: 'consumer1',
      label: 'Home',
      addressLine: '123 Ring Road',
      isDefault: true,
    });

    const result = await service.create('consumer1', {
      restaurantId: 'restaurant1',
      items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Test' }],
      deliveryAddress: { label: 'Home', addressLine: '123 Ring Road' },
    } as any);

    expect(addressModel.countDocuments).toHaveBeenCalledWith({
      userId: 'consumer1',
      isDeleted: false,
    });
    expect(addressModel.create).toHaveBeenCalledWith({
      userId: 'consumer1',
      label: 'Home',
      addressLine: '123 Ring Road',
      city: undefined,
      state: undefined,
      postalCode: undefined,
      country: undefined,
      location: undefined,
      instructions: undefined,
      isDefault: true,
    });
    expect(result.deliveryAddress).toEqual({
      label: 'Home',
      addressLine: '123 Ring Road',
    });
  });

  it('sends a vendor email when a customer places an order', async () => {
    const savedOrder = {
      _id: 'order1',
      serialNumber: 1,
      user: {
        userId: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348012345678',
      },
      items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Test' }],
      total: 100,
      deliveryAddress: { label: 'Home', addressLine: '123 Ring Road' },
      status: 'pending',
      notes: null,
      riderId: null,
      paymentStatus: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    orderSave.mockResolvedValue(savedOrder);
    userModel.findOne
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'consumer1',
          firstName: 'Jane',
          lastName: 'Doe',
          phoneNumber: '+2348012345678',
        }),
      })
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'vendor1',
          email: 'vendor@example.com',
          phoneNumber: '+2348112345678',
          isPhoneVerified: true,
        }),
      });
    cartModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ items: [] }),
    });
    restaurantModel.findById
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          vendorId: 'vendor1',
          name: 'Test Restaurant',
          address: '10 Vendor Road, Lagos',
          location: { coordinates: [3.4, 6.5] },
        }),
      })
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ vendorId: 'vendor1' }),
      });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ userId: 'vendor1' }),
    });
    addressModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(1),
    });

    await service.create('consumer1', {
      restaurantId: 'restaurant1',
      items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Test' }],
      deliveryAddress: { label: 'Home', addressLine: '123 Ring Road' },
    } as any);

    expect(notificationsService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'vendor@example.com',
        subject: expect.stringContaining('New order'),
      }),
    );
    expect(notificationsService.sendSms).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+2348112345678',
        eventType: 'OrderPlacedEvent',
      }),
    );
  });

  it('sends customer email and SMS independently for an order event', async () => {
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        email: 'customer@example.com',
        phoneNumber: '+2348012345678',
        isPhoneVerified: true,
      }),
    });

    await (service as any).handleOrderEvent({
      type: 'OrderAcceptedEvent',
      orderId: 'order1',
      order: {
        _id: 'order1',
        orderReference: 'ORD-1',
        status: OrderStatus.ACCEPTED,
        user: { userId: 'consumer1' },
      },
    });

    expect(notificationsService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'customer@example.com' }),
    );
    expect(notificationsService.sendSms).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+2348012345678',
        recipientId: 'consumer1',
        eventType: 'OrderAcceptedEvent',
        message: expect.stringContaining('ORD-1'),
      }),
    );
  });

  it('continues attempting SMS when customer email delivery fails', async () => {
    notificationsService.sendEmail.mockRejectedValueOnce(
      new Error('Email unavailable'),
    );
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        email: 'customer@example.com',
        phoneNumber: '+2348012345678',
        isPhoneVerified: true,
      }),
    });

    await (service as any).handleOrderEvent({
      type: 'OrderDeliveredEvent',
      orderId: 'order1',
      order: {
        _id: 'order1',
        orderReference: 'ORD-1',
        status: OrderStatus.DELIVERED,
        user: { userId: 'consumer1' },
      },
    });

    expect(notificationsService.sendSms).toHaveBeenCalled();
  });

  it('does not let SMS delivery failure affect customer email', async () => {
    notificationsService.sendSms.mockRejectedValueOnce(
      new Error('Infobip unavailable'),
    );
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        email: 'customer@example.com',
        phoneNumber: '+2348012345678',
        isPhoneVerified: true,
      }),
    });

    await (service as any).handleOrderEvent({
      type: 'OrderPreparingEvent',
      orderId: 'order1',
      order: {
        _id: 'order1',
        orderReference: 'ORD-1',
        status: OrderStatus.PREPARING,
        user: { userId: 'consumer1' },
      },
    });

    expect(notificationsService.sendEmail).toHaveBeenCalled();
  });

  it('skips SMS for an unverified or missing phone number', async () => {
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        email: 'customer@example.com',
        phoneNumber: '+2348012345678',
        isPhoneVerified: false,
      }),
    });

    await (service as any).handleOrderEvent({
      type: 'OrderCancelledEvent',
      orderId: 'order1',
      order: {
        _id: 'order1',
        orderReference: 'ORD-1',
        status: OrderStatus.CANCELLED_BY_CONSUMER,
        user: { userId: 'consumer1' },
      },
    });

    expect(notificationsService.sendSms).not.toHaveBeenCalled();
    expect(notificationsService.sendEmail).toHaveBeenCalled();
  });

  it('uses the DBGL quote total as the delivery fee when creating an order', async () => {
    const savedOrder = {
      _id: 'order-quoted',
      orderReference: 'ORD-QUOTED',
      serialNumber: 12,
      user: { userId: 'consumer1', firstName: 'Jane', lastName: 'Doe' },
      items: [{ productId: 'prod1', quantity: 1, price: 1000, name: 'Meal' }],
      subtotal: 1000,
      serviceFee: 100,
      deliveryFee: 2750,
      total: 3850,
      deliveryAddress: {
        addressLine: '5 Test Road, Lagos',
        city: 'Lagos',
        state: 'Lagos',
      },
      status: OrderStatus.PENDING,
      paymentStatus: 'pending',
    };
    orderSave.mockResolvedValue(savedOrder);
    userModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348012345678',
      }),
    });
    cartModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ items: [] }),
    });
    restaurantModel.findById.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        name: 'Test Restaurant',
        address: '10 Vendor Road, Lagos',
        location: { coordinates: [3.4, 6.5] },
      }),
    });
    dbglService.quote.mockResolvedValueOnce({ total_amount: 2750 });
    addressModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(1),
    });

    await service.create('consumer1', {
      restaurantId: 'restaurant1',
      items: [{ productId: 'prod1', quantity: 1, price: 1000, name: 'Meal' }],
      deliveryAddress: {
        addressLine: '5 Test Road, Lagos',
        city: 'Lagos',
        state: 'Lagos',
      },
    } as any);

    expect(dbglService.quote).toHaveBeenCalledWith(
      expect.objectContaining({
        vendor_address: '10 Vendor Road, Lagos',
        delivery_address: '5 Test Road, Lagos',
      }),
    );
    expect(orderModelMock).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFee: 2750,
        total: 3850,
      }),
    );
  });

  it('does not create an order for an inaccessible restaurant', async () => {
    restaurantEligibility.assertConsumerAvailable.mockRejectedValueOnce(
      new NotFoundException('Restaurant not found'),
    );

    await expect(
      service.create('consumer1', {
        restaurantId: 'closed-restaurant',
        items: [{ productId: 'prod1', quantity: 1, price: 100, name: 'Test' }],
        deliveryAddress: { label: 'Home', addressLine: '123 Ring Road' },
      } as any),
    ).rejects.toThrow(NotFoundException);

    expect(productModel.find).not.toHaveBeenCalled();
    expect(dbglService.quote).not.toHaveBeenCalled();
    expect(orderSave).not.toHaveBeenCalled();
  });

  it('allows a vendor to accept a pending order', async () => {
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.PENDING,
        restaurantId: 'restaurant1',
        user: {
          userId: 'consumer1',
          firstName: 'Jane',
          lastName: 'Doe',
          phoneNumber: '+2348012345678',
        },
        items: [],
        subtotal: 1000,
        serviceFee: 100,
        deliveryFee: 400,
        total: 1500,
        deliveryAddress: {},
        paymentStatus: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    });
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.PENDING,
        restaurantId: 'restaurant1',
      }),
    });
    orderModelMock.findOneAndUpdate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.ACCEPTED,
        restaurantId: 'restaurant1',
        user: {
          userId: 'consumer1',
          firstName: 'Jane',
          lastName: 'Doe',
          phoneNumber: '+2348012345678',
        },
        items: [],
        subtotal: 1000,
        serviceFee: 100,
        deliveryFee: 400,
        total: 1500,
        deliveryAddress: {},
        paymentStatus: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });
    orderModelMock.findOneAndUpdate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.ACCEPTED,
        restaurantId: 'restaurant1',
        user: {
          userId: 'consumer1',
          firstName: 'Jane',
          lastName: 'Doe',
          phoneNumber: '+2348012345678',
        },
        items: [],
        subtotal: 1000,
        serviceFee: 100,
        deliveryFee: 400,
        total: 1500,
        deliveryAddress: {},
        paymentStatus: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    });
    const result = await service.acceptOrder('order1', {
      sub: 'vendor1',
      role: UserRole.VENDOR,
    });

    expect(result.status).toBe(OrderStatus.ACCEPTED);
    expect(orderEventsService.publish).toHaveBeenCalled();
  });

  it('rejects invalid transitions', async () => {
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.PENDING,
        restaurantId: 'restaurant1',
        user: {
          userId: 'consumer1',
          firstName: 'Jane',
          lastName: 'Doe',
          phoneNumber: '+2348012345678',
        },
      }),
    });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });

    await expect(
      service.updateStatus('order1', OrderStatus.DELIVERED as any, {
        sub: 'vendor1',
        role: UserRole.VENDOR,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('marks an accepted order as preparing and publishes the status event', async () => {
    const order = {
      _id: 'order1',
      status: OrderStatus.ACCEPTED,
      restaurantId: 'restaurant1',
      user: { userId: 'consumer1', firstName: 'Jane', lastName: 'Doe' },
      items: [],
      subtotal: 1000,
      serviceFee: 100,
      deliveryFee: 400,
      total: 1500,
      deliveryAddress: {},
    };
    orderModelMock.findOne
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(order) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(order) });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });
    orderModelMock.findOneAndUpdate.mockReturnValueOnce({
      exec: jest
        .fn()
        .mockResolvedValue({ ...order, status: OrderStatus.PREPARING }),
    });

    const result = await service.markPreparing('order1', {
      sub: 'vendor1',
      role: UserRole.VENDOR,
    });

    expect(result.status).toBe(OrderStatus.PREPARING);
    expect(orderEventsService.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'OrderPreparingEvent',
        orderId: 'order1',
      }),
    );
  });

  it('does not create a delivery when the order is not preparing', async () => {
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        _id: 'order1',
        status: OrderStatus.ACCEPTED,
        restaurantId: 'restaurant1',
      }),
    });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });

    await expect(
      service.markReadyForPickup('order1', {
        sub: 'vendor1',
        role: UserRole.VENDOR,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(dbglService.createOrder).not.toHaveBeenCalled();
  });

  it('keeps a prepared order unchanged when delivery booking fails', async () => {
    const order = {
      _id: 'order1',
      orderReference: 'ORD-1',
      status: OrderStatus.PREPARING,
      restaurantId: 'restaurant1',
      user: {
        userId: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348000000000',
      },
      items: [],
      subtotal: 1000,
      serviceFee: 100,
      deliveryFee: 400,
      total: 1500,
      deliveryAddress: {
        addressLine: '5 Test Road, Lagos',
        city: 'Lagos',
        state: 'Lagos',
      },
    };
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(order),
    });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });
    restaurantModel.findById.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        name: 'Test Kitchen',
        address: '10 Vendor Road, Lagos',
        vendorId: 'vendor-doc-1',
        location: { coordinates: [3.4, 6.5] },
      }),
    });
    vendorModel.findById = jest.fn().mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ userId: 'vendor-user-1' }),
    });
    userModel.findById = jest.fn().mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ phoneNumber: '+2348111111111' }),
    });
    dbglService.createOrder.mockRejectedValueOnce(
      new Error('DBGL unavailable'),
    );

    await expect(
      service.markReadyForPickup('order1', {
        sub: 'vendor1',
        role: UserRole.VENDOR,
      }),
    ).rejects.toThrow('Delivery could not be booked');
    expect(orderModelMock.findOneAndUpdate).not.toHaveBeenCalled();
    expect(orderEventsService.publish).not.toHaveBeenCalled();
  });

  it('books delivery before marking a prepared order ready for pickup', async () => {
    const order = {
      _id: 'order1',
      orderReference: 'ORD-1',
      status: OrderStatus.PREPARING,
      restaurantId: 'restaurant1',
      user: {
        userId: 'consumer1',
        firstName: 'Jane',
        lastName: 'Doe',
        phoneNumber: '+2348000000000',
      },
      items: [],
      subtotal: 1000,
      serviceFee: 100,
      deliveryFee: 400,
      total: 1500,
      deliveryAddress: {
        addressLine: '5 Test Road, Lagos',
        city: 'Lagos',
        state: 'Lagos',
      },
    };
    const updatedOrder = { ...order, status: OrderStatus.READY_FOR_PICKUP };
    orderModelMock.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(order),
    });
    vendorModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ id: 'vendor1' }),
    });
    restaurantModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant1' }),
    });
    restaurantModel.findById.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({
        name: 'Test Kitchen',
        address: '10 Vendor Road, Lagos',
        vendorId: 'vendor-doc-1',
        location: { coordinates: [3.4, 6.5] },
      }),
    });
    vendorModel.findById = jest.fn().mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ userId: 'vendor-user-1' }),
    });
    userModel.findById = jest.fn().mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ phoneNumber: '+2348111111111' }),
    });
    dbglService.createOrder.mockResolvedValueOnce({ orderId: 'DBGL-1' });
    orderModelMock.findOneAndUpdate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(updatedOrder),
    });

    const result = await service.markReadyForPickup('order1', {
      sub: 'vendor1',
      role: UserRole.VENDOR,
    });

    expect(dbglService.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        partner_order_ref: 'ORD-1',
        vendor_phone: '+2348111111111',
        customer_phone: '+2348000000000',
      }),
    );
    expect(orderModelMock.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'order1', isDeleted: false, status: OrderStatus.PREPARING },
      { status: OrderStatus.READY_FOR_PICKUP },
      { new: true },
    );
    expect(result.status).toBe(OrderStatus.READY_FOR_PICKUP);
    expect(orderEventsService.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'OrderReadyEvent', orderId: 'order1' }),
    );
  });
});
