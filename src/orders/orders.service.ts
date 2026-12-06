import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  OnModuleInit,
  BadGatewayException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { Cart, CartDocument } from '../schemas/Cart.schema';
import { Rider, RiderDocument } from '../schemas/Rider.schema';
import { Order, OrderDocument, OrderStatus } from '../schemas/Order.schema';
import {
  DeliveryAddress,
  DeliveryAddressDocument,
} from '../schemas/DeliveryAddress.schema';
import { User, UserDocument, UserRole } from '../schemas/User.schema';
import { CreateOrderDto, OrderResponseDto } from './dto/order.dto';
import { Restaurant, RestaurantDocument } from '../schemas/Restaurant.schema';
import { Vendor, VendorDocument } from '../schemas/Vendor.schema';
import { OrderEventPayload, OrderEventsService } from './order-events.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DbglService } from '../dbgl/dbgl.service';
import { ConsumerRestaurantEligibilityService } from '../restaurants/consumer-restaurant-eligibility.service';
import { Product, ProductDocument } from '../schemas/Product.schema';

export type OrderRequester = { sub: string; role: UserRole };

@Injectable()
export class OrdersService implements OnModuleInit {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(Cart.name) private cartModel: Model<CartDocument>,
    @InjectModel(Restaurant.name)
    private restaurantModel: Model<RestaurantDocument>,
    @InjectModel(Rider.name) private riderModel: Model<RiderDocument>,
    @InjectModel(DeliveryAddress.name)
    private addressModel: Model<DeliveryAddressDocument>,
    @InjectModel(Vendor.name) private vendorModel: Model<VendorDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Product.name) private productModel: Model<ProductDocument>,
    private readonly orderEvents: OrderEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly dbglService: DbglService,
    private readonly configService: ConfigService,
    private readonly restaurantEligibility: ConsumerRestaurantEligibilityService,
  ) {}

  // Subscribe to internal order event bus upon module initialization
  onModuleInit() {
    this.orderEvents.subscribe((event) => this.handleOrderEvent(event));
    console.log('[OrdersService] Subscribed to OrderEventsService');
  }

  // Calculate pricing breakdown including platform service fees and delivery costs
  private calculatePricing(input: { subtotal: number; deliveryFee: number }) {
    const serviceFee = Math.round(input.subtotal * 0.1);
    const total = input.subtotal + serviceFee + input.deliveryFee;

    return { serviceFee, deliveryFee: input.deliveryFee, total };
  }

  // Calculate total line item price including optional choice add-ons
  private calculateItemSubtotal(item: any): number {
    const choicesCost = Array.isArray(item.selectedChoices)
      ? item.selectedChoices.reduce(
          (sum: number, choice: { price: any }) =>
            sum + (Number(choice.price) || 0),
          0,
        )
      : 0;
    return (item.price + choicesCost) * item.quantity;
  }

  // Create a new order document and clear active consumer cart items
  async create(userId: string, createDto: CreateOrderDto) {
    if (!createDto.items?.length || !createDto.restaurantId) {
      throw new BadRequestException(
        'Orders require either a cartId or full item/total/restaurant details',
      );
    }

    await this.restaurantEligibility.assertConsumerAvailable(
      createDto.restaurantId,
    );

    const productIds = [
      ...new Set(createDto.items.map((item) => item.productId)),
    ];
    const products = await this.productModel
      .find({
        _id: { $in: productIds },
        restaurantId: createDto.restaurantId,
        isAvailable: { $ne: false },
        isDeleted: { $ne: true },
      })
      .exec();
    if (products.length !== productIds.length) {
      throw new BadRequestException(
        'One or more products do not belong to the selected restaurant',
      );
    }

    // Query identity user record directly from UserModel for names and contact details
    const userProfile = await this.userModel
      .findOne({ _id: userId, isActive: true })
      .exec();

    if (!userProfile) {
      throw new NotFoundException(
        'User account not found or is currently deactivated',
      );
    }

    const cart = await this.cartModel
      .findOne({ userId, isDeleted: false })
      .exec();

    // Map order items and attach product image references if available from cart
    const orderItems = createDto.items.map((item) => {
      const cartItem = cart?.items.find(
        (cItem) => cItem.productId.toString() === item.productId,
      );

      return {
        productId: item.productId,
        quantity: item.quantity,
        price: item.price,
        name: item.name,
        selectedChoices: item.selectedChoices || [],
        subtotal: this.calculateItemSubtotal(item),
        image: cartItem?.image
          ? { url: cartItem.image.url, publicId: cartItem.image.publicId }
          : undefined,
      };
    });

    const subtotal = orderItems.reduce((sum, item) => sum + item.subtotal, 0);

    const deliveryQuote = await this.getDeliveryFeeQuote({
      restaurantId: createDto.restaurantId,
      deliveryAddress: createDto.deliveryAddress,
      items: createDto.items,
    });
    const deliveryFee = this.getQuotedDeliveryFee(deliveryQuote);
    const pricing = this.calculatePricing({ subtotal, deliveryFee });

    // Populate order user payload directly from UserModel document fields, preserving snapshot email
    const orderData: Partial<Order> = {
      restaurantId: createDto.restaurantId,
      user: {
        userId: userProfile._id.toString(),
        email: userProfile.email || '',
        lastName: userProfile.lastName || '',
        firstName: userProfile.firstName || '',
        phoneNumber: userProfile.phoneNumber || '',
      },
      items: orderItems,
      deliveryAddress: createDto.deliveryAddress,
      notes: createDto.notes,
      paymentStatus: 'pending',
      subtotal,
      serviceFee: pricing.serviceFee,
      deliveryFee: pricing.deliveryFee,
      total: pricing.total,
    };

    await this.restaurantEligibility.assertConsumerAvailable(
      createDto.restaurantId,
    );

    const order = new this.orderModel(orderData);
    const savedOrder = await order.save();
    const mappedOrder = this.mapOrderResponse(savedOrder);

    await this.orderEvents.publish({
      type: 'OrderPlacedEvent',
      orderId: savedOrder._id.toString(),
      order: mappedOrder,
    });

    // Reset active cart items after successfully creating the order
    await this.cartModel
      .findOneAndUpdate(
        { userId, isDeleted: false },
        { items: [], total: 0, restaurantId: null },
      )
      .exec();

    // Auto-save delivery address to consumer profile if no previous address exists
    try {
      const addr = createDto.deliveryAddress;
      if (addr && typeof addr === 'object') {
        const count = await this.addressModel
          .countDocuments({ userId, isDeleted: false })
          .exec();

        if (!count) {
          await this.addressModel.create({
            userId,
            label: addr.label || 'Home',
            addressLine: addr.addressLine || '',
            city: addr.city,
            state: addr.state,
            postalCode: addr.postalCode,
            country: addr.country,
            location: addr.location,
            instructions: addr.instructions,
            isDefault: true,
          });
        }
      }
    } catch (e) {
      console.error('Error saving first delivery address:', e);
    }

    return this.mapOrderResponse(savedOrder);
  }

  private extractCityFromAddress(address: string): string {
    if (!address) return 'Lagos';
    const parts = address
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return parts[parts.length - 2] || parts[parts.length - 1] || 'Lagos';
  }

  private extractStateFromAddress(address: string): string {
    if (!address) return 'Lagos';
    const parts = address
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return parts[parts.length - 1] || 'Lagos';
  }

  private toLatitude(value?: number): number | undefined {
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined;
  }

  private toLongitude(value?: number): number | undefined {
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined;
  }

  private async buildDeliveryPartnerOrderPayload(order: OrderDocument) {
    const restaurant = await this.restaurantModel
      .findById(order.restaurantId)
      .exec();
    if (!restaurant) {
      throw new NotFoundException('Restaurant for this order was not found');
    }

    const vendor = restaurant.vendorId
      ? await this.vendorModel.findById(restaurant.vendorId).exec()
      : null;
    const vendorUser = vendor?.userId
      ? await this.userModel.findById(vendor.userId).exec()
      : null;

    const pickupAddress = restaurant.address?.trim();
    const deliveryAddress = order.deliveryAddress?.addressLine?.trim();
    const vendorPhone = vendorUser?.phoneNumber?.trim();
    const customerPhone = order.user?.phoneNumber?.trim();
    const vendorName = restaurant.name || vendor?.businessName;
    const customerName =
      `${order.user?.firstName || ''} ${order.user?.lastName || ''}`.trim();

    if (!pickupAddress || !deliveryAddress) {
      throw new BadRequestException(
        'Pickup and delivery street addresses are required to create a delivery',
      );
    }
    if (!vendorPhone || !customerPhone) {
      throw new BadRequestException(
        'Vendor and customer phone numbers are required to create a delivery',
      );
    }
    if (!vendorName || !customerName) {
      throw new BadRequestException(
        'Vendor and customer names are required to create a delivery',
      );
    }

    const pickupCoordinates = restaurant.location?.coordinates || [];
    const deliveryCoordinates = order.deliveryAddress?.location;
    const reference = order.orderReference || order._id.toString();

    return {
      partner_order_ref: reference,
      vendor_name: vendorName,
      vendor_phone: vendorPhone,
      vendor_address: pickupAddress,
      vendor_city:
        (restaurant as any).city || this.extractCityFromAddress(pickupAddress),
      vendor_state:
        (restaurant as any).state ||
        this.extractStateFromAddress(pickupAddress),
      customer_name: customerName,
      customer_phone: customerPhone,
      delivery_address: deliveryAddress,
      delivery_city:
        order.deliveryAddress.city ||
        this.extractCityFromAddress(deliveryAddress),
      delivery_state:
        order.deliveryAddress.state ||
        this.extractStateFromAddress(deliveryAddress),
      package_description: `Food order ${reference}`,
      special_instructions: order.notes,
      weight_kg: 1,
      service_type: 'standard',
      pickup_latitude: this.toLatitude(pickupCoordinates[1]),
      pickup_longitude: this.toLongitude(pickupCoordinates[0]),
      delivery_latitude: this.toLatitude(deliveryCoordinates?.lat),
      delivery_longitude: this.toLongitude(deliveryCoordinates?.lng),
    };
  }

  async getDeliveryFeeQuote(dto: {
    restaurantId: string;
    deliveryAddress: {
      addressLine?: string;
      city?: string;
      state?: string;
      location?: { lat?: number; lng?: number };
    };
    items?: Array<{ name?: string; quantity?: number; price?: number }>;
  }) {
    await this.restaurantEligibility.assertConsumerAvailable(dto.restaurantId);

    const restaurant = await this.restaurantModel
      .findById(dto.restaurantId)
      .exec();
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    const vendorAddress = restaurant.address?.trim();
    const dropoffAddress = dto.deliveryAddress.addressLine?.trim();
    if (!vendorAddress || !dropoffAddress) {
      throw new BadRequestException(
        'Pickup and delivery street addresses are required to get a delivery quote',
      );
    }

    const vendorCity =
      (restaurant as any).city || this.extractCityFromAddress(vendorAddress);
    const vendorState =
      (restaurant as any).state || this.extractStateFromAddress(vendorAddress);
    const deliveryCity =
      dto.deliveryAddress.city || this.extractCityFromAddress(dropoffAddress);
    const deliveryState =
      dto.deliveryAddress.state || this.extractStateFromAddress(dropoffAddress);
    if (!vendorCity || !vendorState || !deliveryCity || !deliveryState) {
      throw new BadRequestException(
        'Pickup and delivery city/state are required to get a delivery quote',
      );
    }

    const payload = {
      vendor_name: restaurant.name || 'Food App Vendor',
      vendor_address: vendorAddress,
      vendor_city: vendorCity,
      vendor_state: vendorState,
      delivery_address: dropoffAddress,
      delivery_city: deliveryCity,
      delivery_state: deliveryState,
      package_description: dto.items?.[0]?.name || 'Food order',
      weight_kg:
        dto.items?.reduce((sum, item) => sum + (item.quantity || 1) * 0.5, 0) ||
        1,
      service_type: 'standard',
      pickup_latitude: this.toLatitude(restaurant.location?.coordinates?.[1]),
      pickup_longitude: this.toLongitude(restaurant.location?.coordinates?.[0]),
      delivery_latitude: this.toLatitude(dto.deliveryAddress.location?.lat),
      delivery_longitude: this.toLongitude(dto.deliveryAddress.location?.lng),
    };

    try {
      return await this.dbglService.quote(payload);
    } catch (error: any) {
      console.warn(
        '[Delivery Quote Error] Failed to fetch external quote, using fallback:',
        error.message,
      );
      // Fallback response object so the endpoint doesn't crash:
      throw new BadGatewayException(
        'Unable to calculate delivery fee at the moment. Please try again later.',
      );
    }
  }

  private getQuotedDeliveryFee(quote: Record<string, any>): number {
    const fee = Number(quote?.total_amount);
    if (!Number.isFinite(fee) || fee < 0) {
      throw new BadGatewayException(
        'Delivery provider returned an invalid quote; no order was created.',
      );
    }
    return fee;
  }

  // Retrieve pricing and line-item breakdown for cart checkout verification
  async getCheckoutSummary(userId: string, deliveryAddressId?: string) {
    const cart = await this.cartModel.findOne({ userId, isDeleted: false });

    if (!cart || !cart.items.length) {
      throw new NotFoundException('Cart is empty');
    }

    await this.restaurantEligibility.assertConsumerAvailable(
      cart.restaurantId.toString(),
    );

    const restaurant = await this.restaurantModel.findById(cart.restaurantId);
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    const deliveryAddress = await this.addressModel
      .findOne({
        userId,
        isDeleted: false,
        ...(deliveryAddressId
          ? { _id: deliveryAddressId }
          : { isDefault: true }),
      })
      .exec();
    if (!deliveryAddress) {
      throw new BadRequestException(
        'Choose a saved delivery address or set a default address before checkout',
      );
    }

    const calculatedSubtotal = cart.items.reduce((sum, item) => {
      return sum + (item.subtotal || this.calculateItemSubtotal(item));
    }, 0);

    const deliveryQuote = await this.getDeliveryFeeQuote({
      restaurantId: cart.restaurantId,
      deliveryAddress,
      items: cart.items,
    });
    const deliveryFee = this.getQuotedDeliveryFee(deliveryQuote);
    const pricing = this.calculatePricing({
      subtotal: calculatedSubtotal,
      deliveryFee,
    });

    return {
      restaurantId: restaurant.id,
      subtotal: calculatedSubtotal,
      serviceFee: pricing.serviceFee,
      deliveryFee: pricing.deliveryFee,
      total: pricing.total,
      deliveryAddress,
      items: cart.items.map((item) => ({
        productId: item.productId.toString(),
        name: item.name,
        quantity: item.quantity,
        price: item.price,
        subtotal: item.subtotal || this.calculateItemSubtotal(item),
        image: item.image?.url
          ? { url: item.image.url, publicId: item.image.publicId }
          : undefined,
        selectedChoices: ((item as any).selectedChoices || []).map(
          (choice: any) => ({
            groupName: choice.groupName || 'Options',
            name: choice.name,
            price: choice.price,
          }),
        ),
      })),
    };
  }

  // Resolve restaurant ID linked to a vendor user account
  private async getRestaurantIdForUser(userId: string) {
    const vendor = await this.vendorModel.findOne({ userId }).exec();
    if (!vendor) {
      throw new ForbiddenException(
        'No active vendor profile associated with this account.',
      );
    }

    const vendorId = vendor.id || vendor._id.toString();

    const restaurant = await this.restaurantModel
      .findOne({ vendorId: vendorId.toString(), isActive: true })
      .exec();
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }
    return restaurant._id.toString();
  }

  // Resolve rider ID linked to a rider user account
  private async getRiderIdForUser(userId: string) {
    const rider = await this.riderModel
      .findOne({ userId, isDeleted: false })
      .exec();
    if (!rider) {
      throw new NotFoundException('Rider profile not found');
    }
    return rider._id.toString();
  }

  // Enforce role-based permission checks for reading order documents
  private async canAccessOrder(
    order: OrderDocument,
    requester: OrderRequester,
  ): Promise<boolean> {
    if (requester.role === UserRole.ADMIN) {
      return true;
    }
    if (requester.role === UserRole.CONSUMER) {
      const orderConsumerId = order.user?.userId || (order.user as any)?.id;
      return orderConsumerId === requester.sub;
    }
    if (requester.role === UserRole.VENDOR) {
      const restaurantId = await this.getRestaurantIdForUser(requester.sub);
      return order.restaurantId === restaurantId;
    }
    if (requester.role === UserRole.RIDER) {
      if (!order.riderId) {
        return false;
      }
      const riderId = await this.getRiderIdForUser(requester.sub);
      return order.riderId === riderId;
    }
    return false;
  }

  // Validate order existence and user access control
  async assertOrderAccessible(
    orderId: string,
    requester: OrderRequester,
  ): Promise<OrderDocument> {
    const order = await this.orderModel
      .findOne({ _id: orderId, isDeleted: false })
      .exec();
    if (!order) {
      throw new NotFoundException(`Order with ID ${orderId} not found`);
    }
    if (!(await this.canAccessOrder(order, requester))) {
      throw new ForbiddenException('You cannot access this order');
    }
    return order;
  }

  // Fetch a single order by ID with access verification
  async findById(id: string, requester: OrderRequester) {
    const order = await this.assertOrderAccessible(id, requester);
    return this.mapOrderResponse(order);
  }

  // Fetch paginated orders placed by a specific consumer
  async findByUser(userId: string, skip: number = 0, limit: number = 20) {
    const orders = await this.orderModel
      .find({
        $or: [{ 'user.userId': userId }, { 'user.id': userId }],
        isDeleted: false,
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();

    return orders.map((order) => this.mapOrderResponse(order));
  }

  // Fetch paginated orders assigned to a specific restaurant
  async findByRestaurant(
    restaurantId: string,
    skip: number = 0,
    limit: number = 20,
  ) {
    const orders = await this.orderModel
      .find({ restaurantId, paymentStatus: 'paid', isDeleted: false })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();

    return orders.map((order) => this.mapOrderResponse(order));
  }

  // Fetch paginated orders for vendor management view
  async findByRestaurantUser(
    userId: string,
    skip: number = 0,
    limit: number = 20,
  ) {
    const restaurantId = await this.getRestaurantIdForUser(userId);
    return this.findByRestaurant(restaurantId, skip, limit);
  }

  // Fetch all orders for platform administration
  async findAll(skip: number = 0, limit: number = 20) {
    const orders = await this.orderModel
      .find({ isDeleted: false })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .exec();

    return orders.map((order) => this.mapOrderResponse(order));
  }

  // Aggregate global order status counts
  async analytics() {
    const totalOrders = await this.orderModel.countDocuments({
      isDeleted: false,
    });
    const byStatus = await this.orderModel.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    return { totalOrders, byStatus };
  }

  // Aggregate order metrics for a single restaurant
  async restaurantAnalytics(restaurantId: string) {
    const totalOrders = await this.orderModel.countDocuments({
      restaurantId,
      paymentStatus: 'paid',
      isDeleted: false,
    });
    const byStatus = await this.orderModel.aggregate([
      { $match: { restaurantId, paymentStatus: 'paid', isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    return { restaurantId, totalOrders, byStatus };
  }

  // Fetch analytics metrics for a vendor user account
  async restaurantAnalyticsByUser(userId: string) {
    const restaurantId = await this.getRestaurantIdForUser(userId);
    return this.restaurantAnalytics(restaurantId);
  }

  // Update order status in database and emit state transition event
  private async applyStatusUpdate(
    id: string,
    status: OrderStatus,
    additionalFields: Partial<Order> = {},
  ) {
    const order = await this.orderModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { status, ...additionalFields },
        { new: true },
      )
      .exec();

    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    const mappedOrder = this.mapOrderResponse(order);

    const eventType = this.getEventTypeForStatus(status);

    // Publish event to trigger automated notification handler
    await this.orderEvents.publish({
      type: eventType,
      orderId: id,
      order: mappedOrder,
    });

    return mappedOrder;
  }

  // Map database order status enum to event topics
  private getEventTypeForStatus(status: OrderStatus) {
    switch (status) {
      case OrderStatus.ACCEPTED:
        return 'OrderAcceptedEvent';
      case OrderStatus.DECLINED:
        return 'OrderRejectedEvent';
      case OrderStatus.PREPARING:
        return 'OrderPreparingEvent';
      case OrderStatus.READY_FOR_PICKUP:
        return 'OrderReadyEvent';
      case OrderStatus.OUT_FOR_DELIVERY:
        return 'OrderOutForDeliveryEvent';
      case OrderStatus.DELIVERED:
        return 'OrderDeliveredEvent';
      case OrderStatus.CANCELLED_BY_CONSUMER:
      case OrderStatus.CANCELLED_BY_VENDOR:
        return 'OrderCancelledEvent';
      default:
        return 'OrderStatusUpdatedEvent';
    }
  }

  // Convenience wrapper for vendor order acceptance
  async acceptOrder(id: string, requester: OrderRequester) {
    return this.updateStatus(id, OrderStatus.ACCEPTED, requester);
  }

  // Convenience wrapper for vendor order rejection
  async rejectOrder(id: string, requester: OrderRequester) {
    return this.updateStatus(id, OrderStatus.DECLINED, requester);
  }

  async markPreparing(id: string, requester: OrderRequester) {
    return this.updateStatus(id, OrderStatus.PREPARING, requester);
  }

  async markReadyForPickup(id: string, requester: OrderRequester) {
    if (requester.role !== UserRole.VENDOR) {
      throw new ForbiddenException('Only a vendor can mark an order ready');
    }

    const order = await this.assertOrderAccessible(id, requester);
    if (order.status === OrderStatus.READY_FOR_PICKUP) {
      return this.mapOrderResponse(order);
    }
    if (order.status !== OrderStatus.PREPARING) {
      throw new BadRequestException(
        'Order must be in preparation before it can be marked ready for pickup',
      );
    }

    const payload = await this.buildDeliveryPartnerOrderPayload(order);
    try {
      await this.dbglService.createOrder(payload);
    } catch (error: any) {
      console.error(
        '[DBGL API Error]',
        error.response?.data || error.message || error,
      );

      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      throw new BadGatewayException(
        'Delivery could not be booked. The order remains in preparation; retry when the delivery provider is available.',
      );
    }

    // Only advance local state after the provider has accepted the idempotent
    // partner_order_ref. The conditional update also protects against races.
    const updatedOrder = await this.orderModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false, status: OrderStatus.PREPARING },
        { status: OrderStatus.READY_FOR_PICKUP },
        { new: true },
      )
      .exec();

    if (!updatedOrder) {
      throw new ConflictException(
        'Delivery was booked, but the order changed concurrently. Refresh the order before retrying.',
      );
    }

    const mappedOrder = this.mapOrderResponse(updatedOrder);
    await this.orderEvents.publish({
      type: 'OrderReadyEvent',
      orderId: id,
      order: mappedOrder,
    });
    return mappedOrder;
  }

  // Convenience wrapper for cancellation requests
  async cancelOrder(id: string, requester: OrderRequester) {
    const status =
      requester.role === UserRole.VENDOR
        ? OrderStatus.CANCELLED_BY_VENDOR
        : OrderStatus.CANCELLED_BY_CONSUMER;
    return this.updateStatus(id, status, requester);
  }

  // Handle incoming system events to send email notifications
  private async handleOrderEvent(event: OrderEventPayload) {
    try {
      console.log(
        `[EVENT RECEIVED IN ORDERS SERVICE]: ${event.type} for Order: ${event.orderId}`,
      );

      const order = event.order;
      if (!order) {
        console.warn(
          `[Order Event Warning] No order payload passed for ID: ${event.orderId}`,
        );
        return;
      }

      // Vendor Email Logic
      if (event.type === 'OrderPlacedEvent') {
        const restaurant = await this.restaurantModel
          .findById(order.restaurantId)
          .exec();

        if (restaurant?.vendorId) {
          const vendor =
            (await this.vendorModel
              .findOne({ _id: restaurant.vendorId })
              .exec()) ||
            (await this.vendorModel
              .findOne({ userId: restaurant.vendorId })
              .exec());

          // Query vendor user account directly from UserModel for email credential
          const vendorUser = vendor
            ? await this.userModel.findOne({ _id: vendor.userId }).exec()
            : null;

          const vendorEmail = vendorUser?.email;
          const vendorPhone = vendorUser?.phoneNumber;
          const vendorUserId = vendorUser?._id?.toString() || vendor?.userId;

          if (vendorEmail) {
            try {
              const orderRef =
                order.orderReference || order._id || event.orderId;
              const customerName = order.user?.firstName
                ? `${order.user.firstName} ${order.user.lastName || ''}`.trim()
                : 'A customer';
              const itemCount = order.items?.length || 0;

              console.log(
                `[Vendor Email] Notifying vendor at: ${vendorEmail} for Order Ref: ${orderRef}`,
              );

              await this.notificationsService.sendEmail({
                to: vendorEmail,
                subject: `New order received - Ref: ${orderRef}`,
                body: `Hello,\n\nA new order has been paid and placed for your restaurant.\n\nOrder reference: ${orderRef}\nCustomer: ${customerName}\nItems: ${itemCount}\n\nPlease review and accept or decline it promptly.`,
              });

              console.log(
                `[Vendor Email] Sent successfully to: ${vendorEmail}`,
              );
            } catch (rawError) {
              console.error(
                `[Vendor Email Error] Email sending failed during execution for Order Ref: ${order.orderReference}\n` +
                  `  - Target Email: ${vendorEmail}\n` +
                  `  - Raw Error:`,
                rawError,
              );
            }
          } else {
            console.warn(
              `[Vendor Email Warning] No email found for vendor on restaurant: ${order.restaurantId}`,
            );
          }

          if (vendorUser?.isPhoneVerified && vendorPhone) {
            const orderRef = order.orderReference || order._id || event.orderId;
            const restaurantName =
              vendor?.businessName || restaurant.name || 'your restaurant';
            try {
              await this.notificationsService.sendSms({
                to: vendorPhone,
                recipientId: vendorUserId || 'unknown',
                eventType: event.type,
                message: `New order ${orderRef} received for ${restaurantName} (${order.items?.length || 0} items). Review it in the app.`,
              });
            } catch (error) {
              console.error(
                `[Vendor SMS Error] event=${event.type} recipientId=${vendorUserId || 'unknown'} orderId=${event.orderId}:`,
                error instanceof Error ? error.message : 'Unknown error',
              );
            }
          } else {
            console.warn(
              `[Vendor SMS Warning] Skipped: event=${event.type} recipientId=${vendorUserId || 'unknown'} reason=no_verified_phone`,
            );
          }
        }
      }

      // Consumer Email Logic
      const orderUser = order.user as any;
      const userEmail = orderUser?.email;
      const customerUserId =
        orderUser?.userId || orderUser?.id || orderUser?._id;

      const customerUser = customerUserId
        ? await this.userModel
            .findOne(
              { _id: customerUserId },
              {
                email: 1,
                firstName: 1,
                phoneNumber: 1,
                isPhoneVerified: 1,
              },
            )
            .exec()
        : null;
      const customerEmail = userEmail || customerUser?.email;
      const customerFirstName =
        order.user?.firstName || customerUser?.firstName;
      const customerPhone = customerUser?.phoneNumber || orderUser?.phoneNumber;
      const customerPhoneVerified =
        customerUser?.isPhoneVerified ?? orderUser?.isPhoneVerified;
      const orderRef = order.orderReference || order._id || event.orderId;

      if (customerEmail) {
        const greetingName = customerFirstName || 'Customer';

        let emailSubject = `Update on your order ${orderRef}`;
        let emailBody = `Hello ${greetingName},\n\nYour order ${orderRef} status is now: ${order.status}.`;

        switch (event.type) {
          case 'OrderPlacedEvent':
            emailSubject = `Order Placed Successfully - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order ${orderRef} has been placed and payment confirmed. The restaurant will review it shortly!`;
            break;
          case 'OrderAcceptedEvent':
            emailSubject = `Order Accepted - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nThe restaurant accepted your order and will start preparing it soon.`;
            break;
          case 'OrderPreparingEvent':
            emailSubject = `Food is Being Prepared - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order is currently being prepared in the kitchen.`;
            break;
          case 'OrderReadyEvent':
            emailSubject = `Order Ready for Pickup - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order is ready! A rider will pick it up soon.`;
            break;
          case 'OrderOutForDeliveryEvent':
            emailSubject = `Order Out for Delivery - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order is on its way! A rider has picked up your food.`;
            break;
          case 'OrderDeliveredEvent':
            emailSubject = `Order Delivered - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order has been delivered! Enjoy your meal.`;
            break;
          case 'OrderRejectedEvent':
            emailSubject = `Order Declined - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nUnfortunately, the restaurant declined your order. Your payment will be refunded.`;
            break;
          case 'OrderCancelledEvent':
            emailSubject = `Order Cancelled - ${orderRef}`;
            emailBody = `Hello ${greetingName},\n\nYour order ${orderRef} has been cancelled.`;
            break;
        }

        try {
          console.log(
            `[Consumer Email] Notifying consumer at: ${customerEmail} (Event: ${event.type})`,
          );

          await this.notificationsService.sendEmail({
            to: customerEmail,
            subject: emailSubject,
            body: emailBody,
          });

          console.log(
            `[Consumer Email] Sent successfully to: ${customerEmail}`,
          );
        } catch (rawError) {
          // Captures runtime/network/service errors from the email service provider
          console.error(
            `[Consumer Email Error] Email sending failed during execution for Event: ${event.type}\n` +
              `  - Target User ID: ${customerUserId}\n` +
              `  - Target Email: ${customerEmail}\n` +
              `  - Raw Error:`,
            rawError,
          );
        }
      } else {
        // Captures missing/invalid email payload data before sending
        console.warn(
          `[Consumer Email Warning] Failed to send email for Event: ${event.type}\n` +
            `  - Target User ID: ${customerUserId}\n` +
            `  - Received Email Value: ${JSON.stringify(customerEmail)}\n` +
            `  - Raw Order User Payload: ${JSON.stringify(event.order?.user || order?.user)}`,
        );
      }

      if (customerPhoneVerified && customerPhone) {
        try {
          await this.notificationsService.sendSms({
            to: customerPhone,
            recipientId: customerUserId || 'unknown',
            eventType: event.type,
            message: this.getCustomerSmsMessage(
              event.type,
              orderRef,
              order.status,
            ),
          });
        } catch (error) {
          console.error(
            `[Customer SMS Error] event=${event.type} recipientId=${customerUserId || 'unknown'} orderId=${event.orderId}:`,
            error instanceof Error ? error.message : 'Unknown error',
          );
        }
      } else {
        console.warn(
          `[Customer SMS Warning] Skipped: event=${event.type} recipientId=${customerUserId || 'unknown'} reason=no_verified_phone`,
        );
      }

      // 3. Platform Admin Alerts
      if (
        event.type === 'OrderAcceptedEvent' ||
        event.type === 'OrderRejectedEvent' ||
        event.type === 'OrderCancelledEvent'
      ) {
        try {
          const orderRef = order.orderReference || order._id || event.orderId;
          await this.notificationsService.sendEmail({
            to: 'support@chopbaze.com',
            subject: `Order ${orderRef} update`,
            body: `Order ${orderRef} moved to state: ${order.status}.`,
          });
        } catch (rawError) {
          console.error(
            `[Admin Email Error] Failed to send admin alert for Order ${order._id}:`,
            rawError,
          );
        }

        const supportPhone =
          this.configService.get<string>('ORDER_ALERT_SMS_TO');
        if (supportPhone) {
          try {
            await this.notificationsService.sendSms({
              to: supportPhone,
              recipientId: 'support',
              eventType: event.type,
              message: `Order ${order.orderReference || order._id || event.orderId} update: ${String(
                order.status || 'updated',
              )
                .replace(/_/g, ' ')
                .toLowerCase()}.`,
            });
          } catch (error) {
            console.error(
              `[Admin SMS Error] event=${event.type} recipientId=support orderId=${event.orderId}:`,
              error instanceof Error ? error.message : 'Unknown error',
            );
          }
        } else {
          console.warn(
            `[Admin SMS Warning] Skipped: event=${event.type} recipientId=support reason=ORDER_ALERT_SMS_TO_not_configured`,
          );
        }
      }
    } catch (error) {
      // Catch-all for outer logic errors (database queries, etc.)
      console.error(
        '[Event Handling Error] Failed to process order event notification',
        error,
      );
    }
  }

  // Validate state transitions based on requester user roles
  async updateStatus(
    id: string,
    status: OrderStatus,
    requester: OrderRequester,
  ) {
    const order = await this.assertOrderAccessible(id, requester);

    // Administrative override permission
    if (requester.role === UserRole.ADMIN) {
      return this.applyStatusUpdate(id, status);
    }

    // Consumer cancellation policy enforcement
    if (requester.role === UserRole.CONSUMER) {
      if (status !== OrderStatus.CANCELLED_BY_CONSUMER) {
        throw new ForbiddenException(
          'Consumers may only cancel orders (cancelled_by_consumer).',
        );
      }
      const cancellable = [
        OrderStatus.PENDING,
        OrderStatus.ACCEPTED,
        OrderStatus.PREPARING,
      ];
      if (!cancellable.includes(order.status)) {
        throw new BadRequestException(
          'Order cannot be cancelled at this stage',
        );
      }
      return this.applyStatusUpdate(id, status);
    }

    // Vendor workflow transition validations
    if (requester.role === UserRole.VENDOR) {
      const allowedTransitions: Record<OrderStatus, OrderStatus[]> = {
        [OrderStatus.PENDING]: [
          OrderStatus.ACCEPTED,
          OrderStatus.DECLINED,
          OrderStatus.CANCELLED_BY_VENDOR,
        ],
        [OrderStatus.ACCEPTED]: [
          OrderStatus.PREPARING,
          OrderStatus.CANCELLED_BY_VENDOR,
        ],
        [OrderStatus.DECLINED]: [],
        [OrderStatus.PREPARING]: [
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.CANCELLED_BY_VENDOR,
        ],
        [OrderStatus.READY_FOR_PICKUP]: [OrderStatus.DELIVERED],
        [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED],
        [OrderStatus.DELIVERED]: [],
        [OrderStatus.CANCELLED_BY_CONSUMER]: [],
        [OrderStatus.CANCELLED_BY_VENDOR]: [],
      };

      if (!allowedTransitions[order.status]?.includes(status)) {
        throw new BadRequestException(
          `Invalid transition from ${order.status} to ${status}`,
        );
      }

      return this.applyStatusUpdate(id, status);
    }

    // Rider fulfillment transition checks
    if (requester.role === UserRole.RIDER) {
      if (status !== OrderStatus.DELIVERED) {
        throw new ForbiddenException(
          'Riders may only mark orders as delivered.',
        );
      }
      if (order.status !== OrderStatus.OUT_FOR_DELIVERY) {
        throw new BadRequestException(
          'Order must be out for delivery before it can be delivered.',
        );
      }
      const riderId = await this.getRiderIdForUser(requester.sub);
      if (order.riderId !== riderId) {
        throw new ForbiddenException('This order is not assigned to you');
      }
      return this.applyStatusUpdate(id, status);
    }

    throw new ForbiddenException();
  }

  // Assign delivery rider and transition order state to out for delivery
  async assignRider(
    orderId: string,
    riderId: string,
    requester: OrderRequester,
  ) {
    if (
      requester.role !== UserRole.ADMIN &&
      requester.role !== UserRole.VENDOR
    ) {
      throw new ForbiddenException('Only vendors or admins can assign riders');
    }

    const order = await this.orderModel
      .findOne({ _id: orderId, isDeleted: false })
      .exec();
    if (!order) {
      throw new NotFoundException(`Order with ID ${orderId} not found`);
    }

    if (requester.role === UserRole.VENDOR) {
      const restaurantId = await this.getRestaurantIdForUser(requester.sub);

      if (order.restaurantId !== restaurantId) {
        throw new ForbiddenException(
          'You can only assign riders to your restaurant orders',
        );
      }
    }

    const rider = await this.riderModel
      .findOne({ _id: riderId, isDeleted: false })
      .exec();
    if (!rider) {
      throw new BadRequestException('Rider not found');
    }

    return this.applyStatusUpdate(orderId, OrderStatus.OUT_FOR_DELIVERY, {
      riderId,
    });
  }

  // Sanitize database document into client response DTO omitting sensitive fields
  private mapOrderResponse(order: OrderDocument): OrderResponseDto {
    return {
      _id: order._id.toString(),
      restaurantId: order.restaurantId,
      orderReference: order.orderReference,
      user: {
        firstName: order.user?.firstName || '',
        lastName: order.user?.lastName || '',
        phoneNumber: order.user?.phoneNumber || '',
      },
      items: order.items.map((item) => ({
        productId: item.productId.toString(),
        quantity: item.quantity,
        price: item.price,
        name: item.name,
        subtotal: item.subtotal || this.calculateItemSubtotal(item),
        image: item.image?.url ? { url: item.image.url } : undefined,
        selectedChoices: ((item as any).selectedChoices || []).map(
          (choice: any) => ({
            groupName: choice.groupName || 'Options',
            name: choice.name,
            price: choice.price,
          }),
        ),
      })),
      subtotal: order.subtotal,
      serviceFee: order.serviceFee,
      deliveryFee: order.deliveryFee,
      total: order.total,
      deliveryAddress: order.deliveryAddress,
      status: order.status,
      notes: order.notes,
      riderId: order.riderId,
      deliveryPin: order.deliveryPin,
      riderName: order.riderName,
      riderPhone: order.riderPhone,
      paymentStatus: order.paymentStatus,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  private getCustomerSmsMessage(
    eventType: string,
    orderRef: string,
    status: string,
  ) {
    switch (eventType) {
      case 'OrderPlacedEvent':
        return `Order ${orderRef} is placed and payment is confirmed. The restaurant will review it shortly.`;
      case 'OrderAcceptedEvent':
        return `Order ${orderRef} was accepted by the restaurant and will be prepared soon.`;
      case 'OrderPreparingEvent':
        return `Order ${orderRef} is being prepared.`;
      case 'OrderReadyEvent':
        return `Order ${orderRef} is ready for pickup.`;
      case 'OrderOutForDeliveryEvent':
        return `Order ${orderRef} is on its way.`;
      case 'OrderDeliveredEvent':
        return `Order ${orderRef} has been delivered. Enjoy your meal.`;
      case 'OrderRejectedEvent':
        return `Order ${orderRef} was declined by the restaurant. Your payment will be refunded.`;
      case 'OrderCancelledEvent':
        return `Order ${orderRef} was cancelled.`;
      default:
        return `Order ${orderRef} update: status is ${String(
          status || 'updated',
        )
          .replace(/_/g, ' ')
          .toLowerCase()}.`;
    }
  }
}
