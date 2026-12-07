import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { VendorsService } from './vendors.service';
import { Order } from 'src/schemas/Order.schema';
import { Restaurant } from 'src/schemas/Restaurant.schema';
import { Vendor } from 'src/schemas/Vendor.schema';
import { ConsumerRestaurantEligibilityService } from '../restaurants/consumer-restaurant-eligibility.service';

describe('VendorsService', () => {
  let service: VendorsService;
  let mockVendorModel: any;
  let mockOrderModel: any;
  let mockRestaurantModel: any;

  const mockVendor = {
    _id: 'vendor123',
    userId: 'user123',
    businessName: 'Test Restaurant',
    description: 'Test description',
    location: { type: 'Point', coordinates: [0, 0] },
    openHours: '09:00',
    closeHours: '22:00',
    avgRating: 4.5,
    isVerified: true,
    isDeleted: false,
    nin: '12345678901',
    ninDocument: { secure_url: 'https://example.com/nin.jpg' },
    selfie: { secure_url: 'https://example.com/selfie.jpg' },
    save: jest.fn().mockResolvedValue(true),
  };
  let mockConsumerEligibility: {
    getConsumerVisibleVendorIds: jest.Mock;
    assertConsumerVisibleVendor: jest.Mock;
  };

  beforeEach(async () => {
    mockVendorModel = {
      find: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([mockVendor]),
      }),
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockVendor),
      }),
      findOne: jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      create: jest.fn().mockResolvedValue(mockVendor),
      findByIdAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockVendor),
      }),
    };

    mockOrderModel = {
      find: jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
      findOne: jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      countDocuments: jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
      aggregate: jest.fn().mockResolvedValue([]),
    };

    mockRestaurantModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      }),
      findOne: jest.fn(),
      create: jest.fn(),
      findById: jest.fn(),
      exec: jest.fn(),
    };
    mockConsumerEligibility = {
      getConsumerVisibleVendorIds: jest.fn().mockResolvedValue(['vendor123']),
      assertConsumerVisibleVendor: jest.fn().mockResolvedValue(mockVendor),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VendorsService,
        {
          provide: getModelToken(Vendor.name),
          useValue: mockVendorModel,
        },
        {
          provide: getModelToken(Order.name),
          useValue: mockOrderModel,
        },
        {
          provide: getModelToken(Restaurant.name), // or 'RestaurantModel' / 'Restaurant' depending on your injection token
          useValue: mockRestaurantModel,
        },
        {
          provide: ConsumerRestaurantEligibilityService,
          useValue: mockConsumerEligibility,
        },
      ],
    }).compile();

    service = module.get<VendorsService>(VendorsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('only counts paid delivered orders in vendor earnings', async () => {
    mockVendorModel.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        _id: 'vendor123',
        avgRating: 4.5,
        reviewsCount: 8,
      }),
    });
    mockRestaurantModel.findOne.mockReturnValueOnce({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ _id: 'restaurant123' }),
    });
    mockOrderModel.aggregate.mockResolvedValueOnce([
      { totalOrders: 2, totalEarnings: 2500 },
    ]);

    await expect(service.getVendorMetrics('user123')).resolves.toMatchObject({
      totalOrders: 2,
      totalEarnings: 2500,
    });

    expect(mockOrderModel.aggregate).toHaveBeenCalledWith([
      {
        $match: {
          restaurantId: 'restaurant123',
          status: 'delivered',
          paymentStatus: 'paid',
          isDeleted: false,
        },
      },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalEarnings: { $sum: '$subtotal' },
        },
      },
    ]);
  });

  describe('listAll', () => {
    it('should return paginated vendors', async () => {
      const result = await service.listAll(0, 10);
      expect(result).toHaveLength(1);
      expect(mockVendorModel.find).toHaveBeenCalledWith({
        _id: { $in: ['vendor123'] },
      });
    });

    it('filters vendors by verification status without bypassing consumer visibility', async () => {
      await service.listAll(0, 10, 'avgRating', false);

      expect(mockVendorModel.find).toHaveBeenCalledWith({
        _id: { $in: ['vendor123'] },
        isVerified: false,
      });
    });

    it('includes vendors with nearby linked restaurant locations', async () => {
      mockVendorModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      });
      mockRestaurantModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([{ vendorId: 'vendor123' }]),
      });

      const result = await service.listAll(0, 10, 'avgRating', true, {
        latitude: 6.5,
        longitude: 3.4,
        radius: 5000,
      });

      expect(mockVendorModel.find).toHaveBeenNthCalledWith(1, {
        isVerified: true,
        location: {
          $near: {
            $geometry: { type: 'Point', coordinates: [3.4, 6.5] },
            $maxDistance: 5000,
          },
        },
        _id: { $in: ['vendor123'] },
      });
      expect(mockVendorModel.find).toHaveBeenNthCalledWith(2, {
        _id: { $in: ['vendor123'] },
        isVerified: true,
      });
      expect(result).toHaveLength(1);
    });

    it('uses the linked restaurant location when the vendor has no location', async () => {
      const vendor = {
        ...mockVendor,
        _id: '507f1f77bcf86cd799439011',
        address: null,
        location: null,
      };
      mockVendorModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnThis(),
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([vendor]),
      });
      mockConsumerEligibility.getConsumerVisibleVendorIds.mockResolvedValueOnce(
        [vendor._id],
      );
      mockRestaurantModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([
          {
            vendorId: vendor._id,
            address: '20 Mutairu Onigbanjo St, Lagos',
            location: { type: 'Point', coordinates: [3.338, 6.506] },
          },
        ]),
      });

      const [result] = await service.listAll();

      expect(result.location).toEqual({
        address: '20 Mutairu Onigbanjo St, Lagos',
        latitude: 6.506,
        longitude: 3.338,
      });
    });
  });

  describe('findById', () => {
    it('should return a vendor by id', async () => {
      const result = await service.findById('507f1f77bcf86cd799439011');
      expect(result).toMatchObject({
        id: 'vendor123',
        businessName: 'Test Restaurant',
        description: 'Test description',
        isVerified: true,
      });
      expect(result).not.toHaveProperty('nin');
      expect(result).not.toHaveProperty('ninDocument');
      expect(result).not.toHaveProperty('selfie');
      expect(
        mockConsumerEligibility.assertConsumerVisibleVendor,
      ).toHaveBeenCalledWith('507f1f77bcf86cd799439011');
    });

    it('uses the linked restaurant location when the vendor has no location', async () => {
      const vendor = {
        ...mockVendor,
        _id: '507f1f77bcf86cd799439011',
        address: null,
        location: null,
      };
      mockConsumerEligibility.assertConsumerVisibleVendor.mockResolvedValueOnce(
        vendor,
      );
      mockRestaurantModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([
          {
            vendorId: vendor._id,
            address: '12 Shoyinka St, Lagos',
            location: { type: 'Point', coordinates: [3.3381, 6.5065] },
          },
        ]),
      });

      const result = await service.findById(vendor._id);

      expect(result.location).toEqual({
        address: '12 Shoyinka St, Lagos',
        latitude: 6.5065,
        longitude: 3.3381,
      });
    });

    it('returns an explicit null location when no vendor or restaurant location exists', async () => {
      const vendor = {
        ...mockVendor,
        _id: '507f1f77bcf86cd799439011',
        address: null,
        location: null,
      };
      mockConsumerEligibility.assertConsumerVisibleVendor.mockResolvedValueOnce(
        vendor,
      );

      const result = await service.findById(vendor._id);

      expect(result).toHaveProperty('location', null);
    });
  });

  describe('createVendor', () => {
    it('should create a new vendor', async () => {
      const dto = {
        businessName: 'New Restaurant',
        description: 'A new place',
        openHours: '09:00',
        closeHours: '22:00',
      };
      await service.createVendor('user123', dto);
      expect(mockVendorModel.create).toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('should update vendor profile', async () => {
      // Ensure vendor exists for updateProfile
      mockVendorModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(mockVendor),
      });
      await service.updateProfile('user123', {
        businessName: 'Updated',
      });
      expect(mockVendorModel.findByIdAndUpdate).toHaveBeenCalled();
    });
  });
});
