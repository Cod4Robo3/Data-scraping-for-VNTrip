// ============================================================
//  GEO - Point-in-polygon, BBox, and Haversine utilities
// ============================================================

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  return haversineMeters(lat1, lon1, lat2, lon2) / 1000;
}

export function isInBbox(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(lon, lat, rings) {
  if (!Array.isArray(rings) || rings.length === 0) return false;
  if (!pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

export function pointInFeature(lat, lon, feature) {
  if (!feature?.geometry) return false;
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') {
    return pointInPolygonCoords(lon, lat, coordinates);
  }
  if (type === 'MultiPolygon') {
    return coordinates.some((poly) => pointInPolygonCoords(lon, lat, poly));
  }
  return false;
}

function minDistanceToFeatureKm(lat, lon, feature) {
  if (!feature?.geometry) return Infinity;
  const { type, coordinates } = feature.geometry;
  const polys = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : [];
  let minKm = Infinity;
  for (const poly of polys) {
    const outer = poly[0] || [];
    // Sample every step to keep O(1) ms even on detailed boundaries
    const step = outer.length > 400 ? Math.ceil(outer.length / 400) : 1;
    for (let i = 0; i < outer.length; i += step) {
      const [vLon, vLat] = outer[i];
      const d = haversineKm(lat, lon, vLat, vLon);
      if (d < minKm) minKm = d;
    }
  }
  return minKm;
}

/**
 * Checks whether (lat, lon) belongs to target province:
 * 1) Must be strictly within province.bbox (required by dataValidator.js)
 * 2) Preferably inside the province boundary polygon
 * 3) Or if coastal/marine (e.g. Ha Long Bay), within 8km of the boundary and NOT inside any other province polygon
 */
export function belongsToProvince(lat, lon, province, featureById) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (!isInBbox(lat, lon, province.bbox)) return false;

  const targetFeature = featureById.get(province.id);
  if (!targetFeature) return true;
  if (pointInFeature(lat, lon, targetFeature)) return true;

  for (const [otherId, otherFeat] of featureById.entries()) {
    if (otherId !== province.id && pointInFeature(lat, lon, otherFeat)) {
      return false;
    }
  }
  return minDistanceToFeatureKm(lat, lon, targetFeature) <= 8;
}
