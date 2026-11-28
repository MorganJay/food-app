import { NotFoundException } from '@nestjs/common';
import { ProductsService } from './products.service';
import { UserRole } from '../schemas/User.schema';

describe('ProductsService consumer menu access', () => {
  const productId = '64f123abc1234567890efabc';
  let productModel: { findOne: jest.Mock; find: jest.Mock };
  let restaurantModel: { findById: jest.Mock };
  let vendorModel: { findOne: jest.Mock };
  let eligibility: { assertConsumerAvailable: jest.Mock };
  let service: ProductsService;

  beforeEach(() => {
    productModel = {
      findOne: jest.fn(),
      find: jest.fn(),
    };
    restaurantModel = { findById: jest.fn() };
    vendorModel = { findOne: jest.fn() };
    eligibility = {
      assertConsumerAvailable: jest.fn().mockResolvedValue({}),
    };
    service = new ProductsService(
      productModel as any,
      restaurantModel as any,
      vendorModel as any,
      eligibility as any,
    );
  });

  it('checks restaurant eligibility before returning a product by ID', async () => {
    const product = {
      _id: { toString: () => productId },
      restaurantId: 'restaurant-1',
      name: 'Meal',
      isAvailable: true,
    };
    productModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(product),
    });

    await expect(service.findById(productId)).resolves.toMatchObject({
      id: productId,
      restaurantId: 'restaurant-1',
    });
    expect(eligibility.assertConsumerAvailable).toHaveBeenCalledWith(
      'restaurant-1',
    );
  });

  it('does not return an item from an inaccessible restaurant', async () => {
    productModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        _id: { toString: () => productId },
        restaurantId: 'closed-restaurant',
        name: 'Meal',
      }),
    });
    eligibility.assertConsumerAvailable.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await expect(service.findById(productId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('checks eligibility before returning products for a restaurant', async () => {
    eligibility.assertConsumerAvailable.mockRejectedValue(
      new NotFoundException('Restaurant not found'),
    );

    await expect(service.findByRestaurant('closed-restaurant')).rejects.toThrow(
      NotFoundException,
    );
    expect(productModel.find).not.toHaveBeenCalled();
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

    await expect(
      service.findByRestaurantForManagement('closed-restaurant', {
        sub: 'admin-1',
        role: UserRole.ADMIN,
      }),
    ).resolves.toHaveLength(1);
    expect(eligibility.assertConsumerAvailable).not.toHaveBeenCalled();
  });
});
