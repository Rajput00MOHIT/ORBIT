import { createHash, randomUUID } from 'node:crypto';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

export interface ResolvedStoreMatch {
  storeId: string;
  code: string;
  name: string;
  city: string;
  slaMinutes: number;
  distanceKm: number | null;
  activeOrdersCount: number;
  matchType: 'polygon' | 'radius' | 'pincode';
}

export interface GeoResolveResult {
  serviceable: boolean;
  store: ResolvedStoreMatch | null;
  etaMinutes: number | null;
  alternativesCount: number;
  reason?: string;
}

export interface WaitlistSummaryRow {
  pincode: string;
  city: string | null;
  demandCount: number;
  latestRequestAt: string;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1000) / 1000;
}

function pointInRing(lat: number, lng: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];

    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInGeoJsonPolygon(
  lat: number,
  lng: number,
  geojson: { type?: string; coordinates?: unknown } | null,
): boolean {
  if (!geojson || geojson.type !== 'Polygon' || !Array.isArray(geojson.coordinates)) {
    return false;
  }
  const rings = geojson.coordinates as Array<Array<[number, number]>>;
  if (rings.length === 0 || !Array.isArray(rings[0])) return false;
  if (!pointInRing(lat, lng, rings[0])) return false;
  // Exclude interior holes if present
  for (let r = 1; r < rings.length; r++) {
    if (Array.isArray(rings[r]) && pointInRing(lat, lng, rings[r]!)) {
      return false;
    }
  }
  return true;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const tail = digits.slice(-4);
  return `******${tail}`;
}

export class GeoService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async resolveStore(params: {
    lat?: number | undefined;
    lng?: number | undefined;
    pincode?: string | undefined;
  }): Promise<GeoResolveResult> {
    const pool = this.requirePool();
    let lat = params.lat;
    let lng = params.lng;
    const pincode = params.pincode?.trim();

    if ((lat === undefined || lng === undefined) && !pincode) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Provide lat/lng coordinates or a pincode to check serviceability.',
      });
    }

    // Lookup pincode centroid when coordinates are omitted
    if ((lat === undefined || lng === undefined) && pincode) {
      const pinRes = await pool.query<{ lat: number | null; lng: number | null }>(
        `SELECT lat, lng FROM pincodes WHERE code = $1`,
        [pincode],
      );
      if (pinRes.rows[0]?.lat != null && pinRes.rows[0]?.lng != null) {
        lat = Number(pinRes.rows[0].lat);
        lng = Number(pinRes.rows[0].lng);
      }
    }

    const storesRes = await pool.query<{
      id: string;
      code: string;
      name: string;
      city: string;
      lat: number | null;
      lng: number | null;
      service_radius_km: string | number | null;
      service_area_geojson: { type?: string; coordinates?: unknown } | null;
      service_pincodes: string[];
      sla_minutes: number;
      active_orders_count: string;
      rain_mode_enabled: boolean | null;
      surge_mode_enabled: boolean | null;
    }>(
      `SELECT w.id, w.code, w.name, w.city, w.lat, w.lng,
              w.service_radius_km, w.service_area_geojson, w.service_pincodes,
              w.sla_minutes,
              COALESCE(o.cnt, 0)::text AS active_orders_count,
              COALESCE(fs.rain_mode_enabled, false) AS rain_mode_enabled,
              COALESCE(fs.surge_mode_enabled, false) AS surge_mode_enabled
       FROM warehouses w
       LEFT JOIN (
         SELECT warehouse_id, COUNT(*) AS cnt
         FROM store_orders
         WHERE status IN ('new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery')
         GROUP BY warehouse_id
       ) o ON o.warehouse_id = w.id
       LEFT JOIN store_fee_settings fs ON fs.warehouse_id = w.id
       WHERE w.status = 'active' AND w.is_paused = false`,
    );

    const candidates: ResolvedStoreMatch[] = [];

    for (const s of storesRes.rows) {
      const storeLat = s.lat === null ? null : Number(s.lat);
      const storeLng = s.lng === null ? null : Number(s.lng);
      const activeCount = Number(s.active_orders_count);
      const rainMode = Boolean(s.rain_mode_enabled);
      const surgeMode = Boolean(s.surge_mode_enabled) || activeCount >= 15;

      // Dynamic peak-hour / rain radius throttling (min 2 km floor)
      const baseRadiusKm = s.service_radius_km === null ? null : Number(s.service_radius_km);
      const effectiveRadiusKm =
        baseRadiusKm === null
          ? null
          : rainMode
          ? Math.max(2, Math.round(baseRadiusKm * 0.6 * 10) / 10)
          : surgeMode
          ? Math.max(2, Math.round(baseRadiusKm * 0.75 * 10) / 10)
          : baseRadiusKm;

      const dynamicEtaMinutes = Number(s.sla_minutes) + (rainMode ? 5 : 0) + (surgeMode ? 3 : 0);

      const distKm =
        lat !== undefined && lng !== undefined && storeLat !== null && storeLng !== null
          ? haversineKm(lat, lng, storeLat, storeLng)
          : null;

      let matchType: ResolvedStoreMatch['matchType'] | null = null;
      if (lat !== undefined && lng !== undefined) {
        if (pointInGeoJsonPolygon(lat, lng, s.service_area_geojson)) {
          matchType = 'polygon';
        } else if (
          distKm !== null &&
          effectiveRadiusKm !== null &&
          distKm <= effectiveRadiusKm
        ) {
          matchType = 'radius';
        }
      }
      if (!matchType && pincode && Array.isArray(s.service_pincodes) && s.service_pincodes.includes(pincode)) {
        matchType = 'pincode';
      }

      if (matchType) {
        candidates.push({
          storeId: s.id,
          code: s.code,
          name: s.name,
          city: s.city,
          slaMinutes: dynamicEtaMinutes,
          distanceKm: distKm,
          activeOrdersCount: activeCount,
          matchType,
        });
      }
    }

    if (candidates.length === 0) {
      return {
        serviceable: false,
        store: null,
        etaMinutes: null,
        alternativesCount: 0,
        reason: 'No active dark store services this location yet.',
      };
    }

    // BRL-1.02: nearest store first; tie-break on lower active order load, then SLA
    candidates.sort((a, b) => {
      const distA = a.distanceKm ?? Number.POSITIVE_INFINITY;
      const distB = b.distanceKm ?? Number.POSITIVE_INFINITY;
      if (Math.abs(distA - distB) > 0.05) {
        return distA - distB;
      }
      if (a.activeOrdersCount !== b.activeOrdersCount) {
        return a.activeOrdersCount - b.activeOrdersCount;
      }
      return a.slaMinutes - b.slaMinutes;
    });

    const winner = candidates[0]!;
    const distKm = winner.distanceKm ?? 2;
    const pickPackMin = 4 + Math.min(8, Math.floor(winner.activeOrdersCount / 2));
    const travelMin = Math.max(2, Math.ceil((distKm / 22) * 60));
    const dynamicEta = pickPackMin + travelMin;
    return {
      serviceable: true,
      store: { ...winner, slaMinutes: dynamicEta },
      etaMinutes: dynamicEta,
      alternativesCount: candidates.length - 1,
    };
  }

  public async listServiceableCities() {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      code: string;
      name: string;
      state_name: string;
      is_serviceable: boolean;
      cod_enabled: boolean;
      active_stores: string;
    }>(
      `SELECT c.id, c.code, c.name, s.name AS state_name, c.is_serviceable, c.cod_enabled,
              COUNT(w.id) FILTER (WHERE w.status = 'active' AND w.is_paused = false)::text AS active_stores
       FROM cities c
       JOIN states s ON s.id = c.state_id
       LEFT JOIN warehouses w ON LOWER(w.city) = LOWER(c.name)
       GROUP BY c.id, c.code, c.name, s.name, c.is_serviceable, c.cod_enabled
       ORDER BY c.is_serviceable DESC, c.name ASC`,
    );
    return res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      stateName: r.state_name,
      isServiceable: r.is_serviceable,
      codEnabled: r.cod_enabled,
      activeStoreCount: Number(r.active_stores),
    }));
  }

  public async joinWaitlist(input: { phone: string; pincode: string; city?: string | undefined }) {
    const pool = this.requirePool();
    const phoneHash = createHash('sha256').update(input.phone.trim()).digest('hex');
    const phoneMasked = maskPhone(input.phone);
    const id = randomUUID();

    await pool.query(
      `INSERT INTO waitlist (id, phone_hash, phone_masked, pincode, city)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (phone_hash, pincode) DO UPDATE
       SET city = COALESCE(EXCLUDED.city, waitlist.city)`,
      [id, phoneHash, phoneMasked, input.pincode.trim(), input.city?.trim() ?? null],
    );

    return {
      joined: true,
      pincode: input.pincode.trim(),
      phoneMasked,
    };
  }

  public async listWaitlistSummary(): Promise<{
    byPincode: WaitlistSummaryRow[];
    recent: Array<{ id: string; phoneMasked: string; pincode: string; city: string | null; createdAt: string }>;
  }> {
    const pool = this.requirePool();
    const [grouped, recent] = await Promise.all([
      pool.query<{
        pincode: string;
        city: string | null;
        demand_count: string;
        latest_request_at: Date | string;
      }>(
        `SELECT pincode, MAX(city) AS city, COUNT(*)::text AS demand_count, MAX(created_at) AS latest_request_at
         FROM waitlist
         GROUP BY pincode
         ORDER BY COUNT(*) DESC, MAX(created_at) DESC`,
      ),
      pool.query<{
        id: string;
        phone_masked: string;
        pincode: string;
        city: string | null;
        created_at: Date | string;
      }>(
        `SELECT id, phone_masked, pincode, city, created_at
         FROM waitlist
         ORDER BY created_at DESC
         LIMIT 100`,
      ),
    ]);

    return {
      byPincode: grouped.rows.map((r) => ({
        pincode: r.pincode,
        city: r.city,
        demandCount: Number(r.demand_count),
        latestRequestAt:
          r.latest_request_at instanceof Date
            ? r.latest_request_at.toISOString()
            : new Date(r.latest_request_at).toISOString(),
      })),
      recent: recent.rows.map((r) => ({
        id: r.id,
        phoneMasked: r.phone_masked,
        pincode: r.pincode,
        city: r.city,
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : new Date(r.created_at).toISOString(),
      })),
    };
  }

  /** Free OpenStreetMap Nominatim address search with local pincode/city DB fallback. */
  public async geocodeSearch(query: string): Promise<
    Array<{
      displayName: string;
      lat: number;
      lng: number;
      pincode: string | null;
      city: string | null;
      source: 'nominatim' | 'local';
    }>
  > {
    const q = query.trim();
    if (!q) return [];
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ORBIT-WKQC/1.0 (open-source-geocoder)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          display_name: string;
          lat: string;
          lon: string;
          address?: { postcode?: string; city?: string; town?: string; state_district?: string };
        }>;
        if (Array.isArray(rows) && rows.length > 0) {
          return rows.map((r) => ({
            displayName: r.display_name,
            lat: Number(r.lat),
            lng: Number(r.lon),
            pincode: r.address?.postcode ?? null,
            city: r.address?.city ?? r.address?.town ?? r.address?.state_district ?? null,
            source: 'nominatim' as const,
          }));
        }
      }
    } catch {
      // Fall back to local pincodes/cities lookup when offline or rate-limited
    }

    if (!this.pool) return [];
    const localRes = await this.pool.query<{
      code: string;
      area_name: string | null;
      city_name: string | null;
      lat: number | null;
      lng: number | null;
    }>(
      `SELECT p.code, p.area_name, c.name AS city_name, p.lat, p.lng
       FROM pincodes p
       LEFT JOIN cities c ON c.id = p.city_id
       WHERE p.code ILIKE $1 OR COALESCE(p.area_name, '') ILIKE $1 OR COALESCE(c.name, '') ILIKE $1
       LIMIT 5`,
      [`%${q}%`],
    );
    return localRes.rows
      .filter((r) => r.lat !== null && r.lng !== null)
      .map((r) => ({
        displayName: [r.area_name, r.city_name, r.code].filter(Boolean).join(', '),
        lat: Number(r.lat),
        lng: Number(r.lng),
        pincode: r.code,
        city: r.city_name,
        source: 'local' as const,
      }));
  }

  /** Free OpenStreetMap Nominatim reverse geocoding with nearest local pincode fallback. */
  public async reverseGeocode(lat: number, lng: number): Promise<{
    displayName: string;
    lat: number;
    lng: number;
    pincode: string | null;
    city: string | null;
    source: 'nominatim' | 'local';
  }> {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${lat}&lon=${lng}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ORBIT-WKQC/1.0 (open-source-geocoder)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const row = (await res.json()) as {
          display_name?: string;
          address?: { postcode?: string; city?: string; town?: string; state_district?: string };
        };
        if (row.display_name) {
          return {
            displayName: row.display_name,
            lat,
            lng,
            pincode: row.address?.postcode ?? null,
            city: row.address?.city ?? row.address?.town ?? row.address?.state_district ?? null,
            source: 'nominatim',
          };
        }
      }
    } catch {
      // Fallback below
    }

    if (this.pool) {
      const pins = await this.pool.query<{
        code: string;
        area_name: string | null;
        city_name: string | null;
        lat: number | null;
        lng: number | null;
      }>(
        `SELECT p.code, p.area_name, c.name AS city_name, p.lat, p.lng
         FROM pincodes p
         LEFT JOIN cities c ON c.id = p.city_id
         WHERE p.lat IS NOT NULL AND p.lng IS NOT NULL
         LIMIT 200`,
      );
      let best: (typeof pins.rows)[number] | null = null;
      let bestDist = Infinity;
      for (const p of pins.rows) {
        const d = haversineKm(lat, lng, Number(p.lat), Number(p.lng));
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      if (best) {
        return {
          displayName: [best.area_name, best.city_name, best.code].filter(Boolean).join(', '),
          lat,
          lng,
          pincode: best.code,
          city: best.city_name,
          source: 'local',
        };
      }
    }

    return {
      displayName: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      lat,
      lng,
      pincode: null,
      city: null,
      source: 'local',
    };
  }
}
