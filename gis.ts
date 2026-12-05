// GeoJSON <-> KML <-> GPX (and KMZ) conversion.

type Pos = number[];
export type Geom =
  | { type: 'Point'; coordinates: Pos }
  | { type: 'MultiPoint'; coordinates: Pos[] }
  | { type: 'LineString'; coordinates: Pos[] }
  | { type: 'MultiLineString'; coordinates: Pos[][] }
  | { type: 'Polygon'; coordinates: Pos[][] }
  | { type: 'MultiPolygon'; coordinates: Pos[][][] }
  | { type: 'GeometryCollection'; geometries: Geom[] };

export interface Feature {
  name?: string;
  description?: string;
  props?: Record<string, unknown>;
  geometry: Geom | null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const parseXml = (s: string) => {
  const d = new DOMParser().parseFromString(s, 'text/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('invalid_xml');
  return d;
};
const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.tagName === name);
const kid = (el: Element, name: string) => kids(el, name)[0];
const txt = (el: Element | undefined | null) => el?.textContent?.trim() || undefined;

// ---------------------------------------------------------------- GeoJSON
export function parseGeoJson(text: string): Feature[] {
  let j: { type?: string; features?: unknown[]; geometry?: Geom; properties?: Record<string, unknown> };
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('invalid_json');
  }
  const raw: { geometry?: Geom | null; properties?: Record<string, unknown> | null }[] =
    j.type === 'FeatureCollection' ? (j.features as never[]) ?? [] : j.type === 'Feature' ? [j as never] : [{ geometry: j as unknown as Geom, properties: {} }];
  return raw.map((f) => {
    const p = f.properties ?? {};
    const pick = (...ks: string[]) => {
      for (const k of ks) if (typeof p[k] === 'string' && p[k]) return p[k] as string;
      return undefined;
    };
    return { name: pick('name', 'Name', 'title'), description: pick('description', 'desc', 'Description'), props: p, geometry: f.geometry ?? null };
  });
}

export function toGeoJson(features: Feature[]): string {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: features.map((f) => ({
        type: 'Feature',
        properties: { ...(f.props ?? {}), ...(f.name ? { name: f.name } : {}), ...(f.description ? { description: f.description } : {}) },
        geometry: f.geometry,
      })),
    },
    null,
    2,
  );
}

// ---------------------------------------------------------------- KML
const coords = (el: Element | undefined): Pos[] =>
  (el?.textContent ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((s) => s.split(',').map(Number))
    .filter((c) => c.length >= 2 && c.every(Number.isFinite));

function kmlGeom(el: Element): Geom | null {
  switch (el.tagName) {
    case 'Point': {
      const c = coords(kid(el, 'coordinates'))[0];
      return c ? { type: 'Point', coordinates: c } : null;
    }
    case 'LineString':
    case 'LinearRing':
      return { type: 'LineString', coordinates: coords(kid(el, 'coordinates')) };
    case 'Polygon': {
      const rings: Pos[][] = [];
      const outer = kid(el, 'outerBoundaryIs');
      if (outer) rings.push(coords(kid(kid(outer, 'LinearRing') ?? outer, 'coordinates')));
      for (const inner of kids(el, 'innerBoundaryIs')) rings.push(coords(kid(kid(inner, 'LinearRing') ?? inner, 'coordinates')));
      return { type: 'Polygon', coordinates: rings };
    }
    case 'MultiGeometry': {
      const parts = Array.from(el.children).map(kmlGeom).filter((g): g is Geom => !!g);
      if (!parts.length) return null;
      if (parts.every((p) => p.type === 'Point')) return { type: 'MultiPoint', coordinates: parts.map((p) => (p as { coordinates: Pos }).coordinates) };
      if (parts.every((p) => p.type === 'LineString')) return { type: 'MultiLineString', coordinates: parts.map((p) => (p as { coordinates: Pos[] }).coordinates) };
      if (parts.every((p) => p.type === 'Polygon')) return { type: 'MultiPolygon', coordinates: parts.map((p) => (p as { coordinates: Pos[][] }).coordinates) };
      return { type: 'GeometryCollection', geometries: parts };
    }
    default:
      return null;
  }
}

export function parseKml(text: string): Feature[] {
  const doc = parseXml(text);
  return Array.from(doc.getElementsByTagName('Placemark')).map((pm) => {
    const geomEl = Array.from(pm.children).find((c) => ['Point', 'LineString', 'LinearRing', 'Polygon', 'MultiGeometry'].includes(c.tagName));
    return { name: txt(kid(pm, 'name')), description: txt(kid(pm, 'description')), geometry: geomEl ? kmlGeom(geomEl) : null };
  });
}

const cs = (c: Pos[]) => c.map((p) => p.join(',')).join(' ');

function geomToKml(g: Geom): string {
  switch (g.type) {
    case 'Point': return `<Point><coordinates>${g.coordinates.join(',')}</coordinates></Point>`;
    case 'LineString': return `<LineString><coordinates>${cs(g.coordinates)}</coordinates></LineString>`;
    case 'Polygon':
      return (
        '<Polygon>' +
        g.coordinates.map((r, i) => `<${i ? 'inner' : 'outer'}BoundaryIs><LinearRing><coordinates>${cs(r)}</coordinates></LinearRing></${i ? 'inner' : 'outer'}BoundaryIs>`).join('') +
        '</Polygon>'
      );
    case 'MultiPoint': return `<MultiGeometry>${g.coordinates.map((c) => geomToKml({ type: 'Point', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiLineString': return `<MultiGeometry>${g.coordinates.map((c) => geomToKml({ type: 'LineString', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiPolygon': return `<MultiGeometry>${g.coordinates.map((c) => geomToKml({ type: 'Polygon', coordinates: c })).join('')}</MultiGeometry>`;
    case 'GeometryCollection': return `<MultiGeometry>${g.geometries.map(geomToKml).join('')}</MultiGeometry>`;
  }
}

export function toKml(features: Feature[]): string {
  const marks = features
    .map(
      (f, i) =>
        `<Placemark><name>${esc(f.name ?? `Feature ${i + 1}`)}</name>${f.description ? `<description>${esc(f.description)}</description>` : ''}${f.geometry ? geomToKml(f.geometry) : ''}</Placemark>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>BaBaPro Tools</name>\n${marks}\n</Document></kml>\n`;
}

// ---------------------------------------------------------------- GPX
const pt = (el: Element): Pos => {
  const p = [Number(el.getAttribute('lon')), Number(el.getAttribute('lat'))];
  const ele = txt(kid(el, 'ele'));
  if (ele !== undefined && Number.isFinite(Number(ele))) p.push(Number(ele));
  return p;
};

export function parseGpx(text: string): Feature[] {
  const doc = parseXml(text);
  const out: Feature[] = [];
  const root = doc.documentElement;
  for (const w of kids(root, 'wpt')) out.push({ name: txt(kid(w, 'name')), description: txt(kid(w, 'desc')), geometry: { type: 'Point', coordinates: pt(w) } });
  for (const r of kids(root, 'rte')) out.push({ name: txt(kid(r, 'name')), description: txt(kid(r, 'desc')), geometry: { type: 'LineString', coordinates: kids(r, 'rtept').map(pt) } });
  for (const t of kids(root, 'trk')) {
    const segs = kids(t, 'trkseg').map((s) => kids(s, 'trkpt').map(pt));
    out.push({
      name: txt(kid(t, 'name')),
      description: txt(kid(t, 'desc')),
      geometry: segs.length === 1 ? { type: 'LineString', coordinates: segs[0] } : { type: 'MultiLineString', coordinates: segs },
    });
  }
  return out;
}

export function toGpx(features: Feature[]): string {
  const wpts: string[] = [];
  const trks: string[] = [];
  const wpt = (c: Pos, name?: string, desc?: string) =>
    `<wpt lat="${c[1]}" lon="${c[0]}">${c[2] !== undefined ? `<ele>${c[2]}</ele>` : ''}${name ? `<name>${esc(name)}</name>` : ''}${desc ? `<desc>${esc(desc)}</desc>` : ''}</wpt>`;
  const seg = (c: Pos[]) => `<trkseg>${c.map((p) => `<trkpt lat="${p[1]}" lon="${p[0]}">${p[2] !== undefined ? `<ele>${p[2]}</ele>` : ''}</trkpt>`).join('')}</trkseg>`;
  const trk = (segs: Pos[][], name?: string, desc?: string) =>
    `<trk>${name ? `<name>${esc(name)}</name>` : ''}${desc ? `<desc>${esc(desc)}</desc>` : ''}${segs.map(seg).join('')}</trk>`;
  const add = (g: Geom, name?: string, desc?: string) => {
    switch (g.type) {
      case 'Point': wpts.push(wpt(g.coordinates, name, desc)); break;
      case 'MultiPoint': g.coordinates.forEach((c) => wpts.push(wpt(c, name, desc))); break;
      case 'LineString': trks.push(trk([g.coordinates], name, desc)); break;
      case 'MultiLineString': trks.push(trk(g.coordinates, name, desc)); break;
      case 'Polygon': trks.push(trk(g.coordinates, name, desc)); break;
      case 'MultiPolygon': trks.push(trk(g.coordinates.flat(), name, desc)); break;
      case 'GeometryCollection': g.geometries.forEach((x) => add(x, name, desc)); break;
    }
  };
  features.forEach((f) => f.geometry && add(f.geometry, f.name, f.description));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="BaBaPro Tools" xmlns="http://www.topografix.com/GPX/1/1">\n${wpts.join('\n')}\n${trks.join('\n')}\n</gpx>\n`;
}

// ---------------------------------------------------------------- CSV (lat / lon columns)
const LAT = ['lat', 'latitude', 'y', 'enlem'];
const LON = ['lon', 'lng', 'long', 'longitude', 'x', 'boylam'];

export function csvToFeatures(rows: Record<string, string>[]): Feature[] {
  const keys = rows.length ? Object.keys(rows[0]) : [];
  const find = (names: string[]) => keys.find((k) => names.includes(k.trim().toLowerCase()));
  const latK = find(LAT);
  const lonK = find(LON);
  if (!latK || !lonK) throw new Error('gis_no_coords');
  const nameK = find(['name', 'title', 'ad', 'label']);
  const descK = find(['description', 'desc', 'note']);
  const out: Feature[] = [];
  for (const r of rows) {
    const lat = parseFloat(r[latK].replace(',', '.'));
    const lon = parseFloat(r[lonK].replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const props: Record<string, unknown> = {};
    for (const k of keys) if (k !== latK && k !== lonK && k !== nameK && k !== descK) props[k] = r[k];
    out.push({ name: nameK ? r[nameK] || undefined : undefined, description: descK ? r[descK] || undefined : undefined, props, geometry: { type: 'Point', coordinates: [lon, lat] } });
  }
  if (!out.length) throw new Error('gis_no_coords');
  return out;
}

export function featuresToCsvRows(features: Feature[]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  const add = (g: Geom, f: Feature) => {
    const pts: Pos[] =
      g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' || g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' || g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
    if (g.type === 'GeometryCollection') return g.geometries.forEach((x) => add(x, f));
    pts.forEach((p) => rows.push({ name: f.name ?? '', description: f.description ?? '', type: g.type, lat: p[1], lon: p[0], ele: p[2] ?? '' }));
  };
  features.forEach((f) => f.geometry && add(f.geometry, f));
  return rows;
}
