import { NotFoundException } from '@nestjs/common';
import { ReviewsService } from './reviews.service';

describe('ReviewsService consumer reads', () => {
  const productId = '64f123abc1234567890efabc';
  const vendorId = '64f123abc1234567890efabd';
  const review = {
    _id: { toString: () => 'review-1' },
    userId: 'consumer-1',
    vendorId,
    productId,
    rating: 5,
    comment: 'Great meal',
    reports: [{ reason: 'internal moderation data' }],
  };
  let reviewModel: any;
  let productModel: any;
  let eligibility: any;
  let service: ReviewsService;

  beforeEach(() => {
    reviewModel = {
      find: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([review]),
      }),
    };
    productModel = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ restaurantId: 'restaurant-1' }),
      }),
    };
    eligibility = {
      assertConsumerAvailable: jest.fn().mockResolvedValue({}),
      assertConsumerAvailableVendor: jest.fn().mockResolvedValue({}),
    };
    service = new ReviewsService(
      reviewModel,
      productModel,
      {} as any,
      eligibility,
    );
  });

  it('checks product/store eligibility before returning product reviews', async () => {
    eligibility.assertConsumerAvailable.mockRejectedValue(
      new NotFoundException(),
    );

    await expect(service.findByProduct(productId)).rejects.toThrow(
      NotFoundException,
    );
    expect(reviewModel.find).not.toHaveBeenCalled();
  });

  it('filters deleted reviews and omits internal reports from consumer responses', async () => {
    const result = await service.findByProduct(productId);

    expect(productModel.findOne).toHaveBeenCalledWith({
      _id: productId,
      isAvailable: { $ne: false },
      isDeleted: { $ne: true },
    });
    expect(reviewModel.find).toHaveBeenCalledWith({
      productId,
      isDeleted: { $ne: true },
    });
    expect(result[0]).not.toHaveProperty('reports');
    expect(result[0]).not.toHaveProperty('serialNumber');
  });

  it('requires an eligible vendor before returning vendor reviews', async () => {
    await service.findByVendor(vendorId);

    expect(eligibility.assertConsumerAvailableVendor).toHaveBeenCalledWith(
      vendorId,
    );
    expect(reviewModel.find).toHaveBeenCalledWith({
      vendorId,
      isDeleted: { $ne: true },
    });
  });
});
