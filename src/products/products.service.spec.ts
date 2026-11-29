import { NotFoundException } from '@nestjs/common';
import { ProductsService } from './products.service';
import { UserRole } from '../schemas/User.schema';

describe('ProductsService consumer menu access', () => {
  const productId = '64f123abc1234567890efabc';
  let productModel: { findOne: jest.Mock; find: jest.Mock };
  let restaurantModel: { findById: jest.Mock };
  let vendorModel: { findOne: jest.Mock };
  let eligibility: {
    assertConsumerVisible: jest.Mock;
    isRestaurantOpen: jest.Mock;
    getConsumerVisibleRestaurantStates: jest.Mock;
  };
  let service: ProductsService;

  beforeEach(() => {
    productModel = {
      findOne: jest.fn(),
      find: jest.fn(),
    };
    restaurantModel = { findById: jest.fn() };
    vendorModel = { findOne: jest.fn() };
    eligibility = {
      assertConsumerVisible: jest.fn().mockResolvedValue({ isActive: true }),
      isRestaurantOpen: jest.fn(
        (restaurant: { isActive: boolean }) => restaurant.isActive,
      ),
      getConsumerVisibleRestaurantStates: jest.fn().mockResolvedValue([]),
    };
    service = new ProductsService(
      productModel as any,
      restaurantModel as any,
      vendorModel as any,
      eligibility as any,
    );
  });

  it('returns a product by ID with the store open status', async () => {
    const product = {
      _id: { toString: () => productId },
      restaurantId: 'restaurant-1',
      name: 'Meal',
      isAvailable: true,
    };
    eligibility.assertConsumerVisible.mockResolvedValue({ isActive: false });
    productModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(product),
    });

    await expect(service.findById(productId)).resolves.toMatchObject({
      id: productId,
      restaurantId: 'restaurant-1',
      restaurantIsOpen: false,
    });
    expect(eligibility.assertConsumerVisible).toHaveBeenCalledWith(
      'restaurant-1',
    );
  });

  it('does not return an item from an unapproved restaurant', async () => {
    productModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        _id: { toString: () => productId },
        restaurantId: 'closed-restaurant',
        name: 'Meal',
      }),
    });
    eligibility.assertConsumerVisible.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await expect(service.findById(productId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('returns products for an approved closed restaurant with a closed status', async () => {
    eligibility.assertConsumerVisible.mockResolvedValue({ isActive: false });
    productModel.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          _id: { toString: () => productId },
          restaurantId: 'closed-restaurant',
          name: 'Meal',
        },
      ]),
    });

    await expect(
      service.findByRestaurant('closed-restaurant'),
    ).resolves.toMatchObject([{ id: productId, restaurantIsOpen: false }]);
  });

  it('does not return products for an unapproved restaurant', async () => {
    eligibility.assertConsumerVisible.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await expect(
      service.findByRestaurant('unapproved-restaurant'),
    ).rejects.toThrow(NotFoundException);
    expect(productModel.find).not.toHaveBeenCalled();
  });

  it('includes approved closed-store products in product search and listing', async () => {
    eligibility.getConsumerVisibleRestaurantStates.mockResolvedValue([
      { id: 'closed-restaurant', isOpen: false },
    ]);
    const products = [
      {
        _id: { toString: () => productId },
        restaurantId: 'closed-restaurant',
        name: 'Meal',
      },
    ];
    const productQuery = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(products),
    };
    productModel.find.mockReturnValue(productQuery);

    await expect(service.findAll()).resolves.toMatchObject([
      { id: productId, restaurantIsOpen: false },
    ]);
    await expect(service.search('Meal')).resolves.toMatchObject([
      { id: productId, restaurantIsOpen: false },
    ]);
    expect(productModel.find).toHaveBeenLastCalledWith(
      {
        $text: { $search: 'Meal' },
        isAvailable: true,
        isDeleted: { $ne: true },
        restaurantId: { $in: ['closed-restaurant'] },
      },
      { score: { $meta: 'textScore' } },
    );
  });

  it('keeps menu management reads available to authorized admins', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          _id: { toString: () => productId },
          restaurantId: 'closed-restaurant',
          name: 'Meal',
        },
      ]),
    };
    productModel.find.mockReturnValue(query);
    restaurantModel.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ isActive: false }),
    });

    await expect(
      service.findByRestaurantForManagement('closed-restaurant', {
        sub: 'admin-1',
        role: UserRole.ADMIN,
      }),
    ).resolves.toMatchObject([{ id: productId, restaurantIsOpen: false }]);
    expect(eligibility.assertConsumerVisible).not.toHaveBeenCalled();
  });
});
