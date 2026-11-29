import type { GeoCoords, RentalListing, RoomType } from '../types/cpm';

export interface WorkplacePreset {
  id: string;
  label: string;
  district: string;
  coordinates: GeoCoords;
}

export const HCMC_WORKPLACE_PRESETS: WorkplacePreset[] = [
  {
    id: 'wp-q1-bitexco',
    label: 'Bitexco / Trung tâm Quận 1',
    district: 'Quận 1',
    coordinates: { lat: 10.7717, lng: 106.7044 },
  },
  {
    id: 'wp-q3-ntmk',
    label: 'Trục Nguyễn Thị Minh Khai, Quận 3',
    district: 'Quận 3',
    coordinates: { lat: 10.7775, lng: 106.6897 },
  },
  {
    id: 'wp-binhthanh-lm81',
    label: 'Landmark 81, Bình Thạnh',
    district: 'Bình Thạnh',
    coordinates: { lat: 10.7950, lng: 106.7218 },
  },
  {
    id: 'wp-tanbinh-etown',
    label: 'Etown Cộng Hòa / Sân bay Tân Sơn Nhất',
    district: 'Tân Bình',
    coordinates: { lat: 10.8012, lng: 106.6414 },
  },
  {
    id: 'wp-q7-pmh',
    label: 'Phú Mỹ Hưng, Quận 7',
    district: 'Quận 7',
    coordinates: { lat: 10.7294, lng: 106.7219 },
  },
  {
    id: 'wp-thuduc-shtp',
    label: 'Khu Công Nghệ Cao TP. Thủ Đức',
    district: 'TP. Thủ Đức',
    coordinates: { lat: 10.8548, lng: 106.7856 },
  },
];

export interface RankedRentalListing extends RentalListing {
  distanceKm: number;
  motorbikeMinutes: number;
  carMinutes: number;
}

export interface ListingSearchFilters {
  query: string;
  workplaceCoords: GeoCoords;
  maxRadiusKm: number;
  maxPrice: number;
  roomType: RoomType | 'all';
  sortBy: 'commute' | 'distance' | 'price_asc';
}

/**
 * Computes great-circle distance in kilometers using the Haversine formula.
 */
export function haversineKm(a: GeoCoords, b: GeoCoords): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Number((R * c).toFixed(2));
}

/**
 * Estimates urban Vietnam commute minutes from straight-line distance (road factor ~1.32x).
 */
export function estimateCommuteMinutes(distanceKm: number): {
  motorbikeMinutes: number;
  carMinutes: number;
} {
  const roadKm = Math.max(0.2, distanceKm * 1.32);
  // Urban HCMC typical speed: motorbike ~24 km/h, car ~18 km/h + 3 min signal buffer
  const motorbikeMinutes = Math.max(3, Math.round((roadKm / 24) * 60 + 3));
  const carMinutes = Math.max(5, Math.round((roadKm / 18) * 60 + 5));
  return { motorbikeMinutes, carMinutes };
}

export function filterAndRankListings(
  listings: RentalListing[],
  filters: ListingSearchFilters
): RankedRentalListing[] {
  const normalizedQuery = filters.query.trim().toLowerCase();

  const ranked: RankedRentalListing[] = listings
    .filter((item) => item.available)
    .map((item) => {
      const distanceKm = haversineKm(filters.workplaceCoords, item.coordinates);
      const { motorbikeMinutes, carMinutes } = estimateCommuteMinutes(distanceKm);
      return {
        ...item,
        distanceKm,
        motorbikeMinutes,
        carMinutes,
      };
    })
    .filter((item) => {
      if (item.distanceKm > filters.maxRadiusKm) return false;
      if (item.monthlyRent > filters.maxPrice) return false;
      if (filters.roomType !== 'all' && item.type !== filters.roomType) return false;
      if (normalizedQuery) {
        const hay = `${item.title} ${item.address} ${item.district} ${item.buildingName} ${item.amenities.join(' ')}`.toLowerCase();
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });

  return ranked.sort((a, b) => {
    if (filters.sortBy === 'price_asc') return a.monthlyRent - b.monthlyRent;
    if (filters.sortBy === 'distance') return a.distanceKm - b.distanceKm;
    return a.motorbikeMinutes - b.motorbikeMinutes || a.distanceKm - b.distanceKm;
  });
}
