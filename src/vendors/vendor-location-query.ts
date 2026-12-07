import { Model, FilterQuery } from 'mongoose';
import { RestaurantDocument } from '../schemas/Restaurant.schema';
import { VendorDocument } from '../schemas/Vendor.schema';

export interface VendorLocationFilter {
  latitude: number;
  longitude: number;
  radius: number;
}

export async function findVendorIdsByLocation(
  vendorModel: Model<VendorDocument>,
  restaurantModel: Model<RestaurantDocument>,
  location: VendorLocationFilter,
  vendorFilter: FilterQuery<VendorDocument> = {},
  allowedVendorIds?: string[],
): Promise<string[]> {
  const near = {
    $near: {
      $geometry: {
        type: 'Point' as const,
        coordinates: [location.longitude, location.latitude],
      },
      $maxDistance: location.radius,
    },
  };
  const vendorQuery = {
    ...vendorFilter,
    location: near,
    ...(allowedVendorIds ? { _id: { $in: allowedVendorIds } } : {}),
  };
  const restaurantQuery = {
    isDeleted: { $ne: true },
    location: near,
    ...(allowedVendorIds ? { vendorId: { $in: allowedVendorIds } } : {}),
  };

  const [vendors, restaurants] = await Promise.all([
    vendorModel.find(vendorQuery).select('_id').lean().exec(),
    restaurantModel.find(restaurantQuery).select('vendorId').lean().exec(),
  ]);
  const vendorIds = new Set<string>();

  for (const vendor of vendors) {
    vendorIds.add(vendor._id.toString());
  }
  for (const restaurant of restaurants) {
    if (restaurant.vendorId) {
      vendorIds.add(restaurant.vendorId.toString());
    }
  }

  return [...vendorIds];
}
