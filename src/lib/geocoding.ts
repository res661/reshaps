export interface Place {
  id: string;
  name: string;
  displayName: string;
  subtitle: string;
  kind: string;
  lat: number;
  lon: number;
}

interface NominatimResult {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  type?: string;
  addresstype?: string;
  class?: string;
}

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

const KIND_LABELS: Record<string, string> = {
  city: 'Город',
  town: 'Город',
  village: 'Деревня',
  hamlet: 'Посёлок',
  isolated_dwelling: 'Хутор',
  suburb: 'Район',
  neighbourhood: 'Район',
  quarter: 'Квартал',
  municipality: 'Муниципалитет',
  county: 'Округ',
  state: 'Регион',
  country: 'Страна',
};

const PLACE_ZOOM: Record<string, number> = {
  city: 12,
  town: 13.5,
  village: 15,
  hamlet: 15.4,
  isolated_dwelling: 15.4,
  suburb: 13.5,
  neighbourhood: 14,
  quarter: 14,
  state: 7,
  country: 4.5,
};

export function placeKindLabel(place: Place): string {
  return KIND_LABELS[place.kind] ?? 'Место';
}

export function placeZoom(place: Place): number {
  return PLACE_ZOOM[place.kind] ?? 13;
}

function stripLeadingName(name: string, displayName: string): string {
  if (!name) return displayName;
  if (displayName.startsWith(`${name},`)) {
    return displayName.slice(name.length + 1).trim();
  }
  return displayName;
}

/**
 * Поиск населённых пунктов через Nominatim (OSM).
 * Публичный Nominatim просит не спамить: один запрос в секунду,
 * поэтому в интерфейсе поиск запускается по кнопке/Enter, без autocomplete.
 */
export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '8');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'ru');
  url.searchParams.set('featureType', 'settlement');
  url.searchParams.set('dedupe', '1');

  const response = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`geocoder_${response.status}`);
  }

  const raw = (await response.json()) as NominatimResult[];
  const seen = new Set<string>();
  const places: Place[] = [];

  for (const item of raw) {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const name = (item.name || item.display_name.split(',')[0] || '').trim();
    if (!name) continue;

    const id = `${item.osm_type ?? 'place'}:${item.osm_id ?? item.place_id ?? `${lat},${lon}`}`;
    if (seen.has(id)) continue;
    seen.add(id);

    places.push({
      id,
      name,
      displayName: item.display_name,
      subtitle: stripLeadingName(name, item.display_name),
      kind: item.addresstype || item.type || 'place',
      lat,
      lon,
    });
  }

  // Точное совпадение названия должно быть выше похожих деревень.
  const queryText = query.trim().toLocaleLowerCase('ru');
  const score = (place: Place): number => {
    const name = place.name.toLocaleLowerCase('ru');
    if (name === queryText) return 3;
    if (name.startsWith(queryText)) return 2;
    if (name.includes(queryText)) return 1;
    return 0;
  };

  return places.sort((a, b) => score(b) - score(a));
}
