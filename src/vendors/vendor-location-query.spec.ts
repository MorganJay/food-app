import { findVendorIdsByLocation } from './vendor-location-query';

describe('findVendorIdsByLocation', () => {
  it('finds nearby vendor and restaurant locations and deduplicates vendor IDs', async () => {
    const makeQuery = (result: any[]) => ({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(result),
    });
    const vendorQuery = makeQuery([{ _id: 'vendor-1' }]);
    const restaurantQuery = makeQuery([
      { vendorId: 'vendor-1' },
      { vendorId: 'vendor-2' },
    ]);
    const vendorModel = { find: jest.fn().mockReturnValue(vendorQuery) };
    const restaurantModel = {
      find: jest.fn().mockReturnValue(restaurantQuery),
    };

    const result = await findVendorIdsByLocation(
      vendorModel as any,
      restaurantModel as any,
      { latitude: 6.5, longitude: 3.4, radius: 5000 },
      { isVerified: true },
      ['vendor-1', 'vendor-2'],
    );

    expect(result).toEqual(['vendor-1', 'vendor-2']);
    expect(vendorModel.find).toHaveBeenCalledWith({
      isVerified: true,
      location: {
        $near: {
          $geometry: { type: 'Point', coordinates: [3.4, 6.5] },
          $maxDistance: 5000,
        },
      },
      _id: { $in: ['vendor-1', 'vendor-2'] },
    });
    expect(restaurantModel.find).toHaveBeenCalledWith({
      isDeleted: { $ne: true },
      location: {
        $near: {
          $geometry: { type: 'Point', coordinates: [3.4, 6.5] },
          $maxDistance: 5000,
        },
      },
      vendorId: { $in: ['vendor-1', 'vendor-2'] },
    });
  });
});
