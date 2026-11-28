import { NotFoundException } from '@nestjs/common';
import { CartsService } from './carts.service';

describe('CartsService restaurant eligibility', () => {
  it('does not add a product from an inaccessible restaurant', async () => {
    const cartModel: any = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };
    const productModel: any = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'prod1',
          restaurantId: 'closed-restaurant',
          name: 'Test Meal',
          price: 1000,
        }),
      }),
    };
    const eligibility: any = {
      assertConsumerAvailable: jest
        .fn()
        .mockRejectedValue(new NotFoundException('Restaurant not found')),
    };

    const service = new CartsService(cartModel, productModel, eligibility);

    await expect(
      service.addItem('consumer1', {
        productId: 'prod1',
        quantity: 1,
      }),
    ).rejects.toThrow(NotFoundException);

    expect(eligibility.assertConsumerAvailable).toHaveBeenCalledWith(
      'closed-restaurant',
    );
  });

  it('allows a product from an eligible restaurant to be added', async () => {
    const save = jest.fn().mockResolvedValue({
      _id: 'cart1',
      items: [],
      total: 0,
      restaurantId: 'open-restaurant',
      serialNumber: 1,
    });
    const cartModel: any = jest.fn().mockImplementation(() => ({
      restaurantId: 'open-restaurant',
      items: [],
      total: 0,
      save,
    }));
    cartModel.findOne = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });
    const productModel: any = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'prod1',
          restaurantId: 'open-restaurant',
          isAvailable: true,
          name: 'Test Meal',
          price: 1000,
        }),
      }),
    };
    const eligibility: any = {
      assertConsumerAvailable: jest
        .fn()
        .mockResolvedValue({ _id: 'open-restaurant' }),
    };

    const service = new CartsService(cartModel, productModel, eligibility);

    await expect(
      service.addItem('consumer1', {
        productId: 'prod1',
        quantity: 1,
      }),
    ).resolves.toBeDefined();

    expect(save).toHaveBeenCalled();
  });
});
