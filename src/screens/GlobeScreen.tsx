import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe2, MapPin, Search, X } from 'lucide-react';
import type { Feature, Point } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Button, BottomSheet, Card, Cell, EmptyState, Skeleton, Spinner } from '../components';
import { useColorScheme } from '../hooks/useColorScheme';
import { getWebApp, haptic, isTelegram } from '../lib/telegram';
import {
  placeKindLabel,
  placeZoom,
  searchPlaces,
  type Place,
} from '../lib/geocoding';
import styles from './GlobeScreen.module.css';

// MapLibre 6 вынес воркер в отдельный файл; в Vite его нужно указать вручную.
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const STYLE_URLS = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
} as const;

const WORLD_BOUNDS: [number, number, number, number] = [-179.9, -84, 179.9, 84];
const FIT_PADDING = { top: 150, bottom: 36, left: 12, right: 12 };
const SEARCH_COOLDOWN_MS = 1_100;

type SearchState = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
type CountryLabelFeature = Feature<Point, { name: string; rank: number }>;

const SHORT_COUNTRY_NAMES: Record<string, string> = {
  'Китайская Народная Республика': 'Китай',
  'Демократическая Республика Конго': 'ДР Конго',
  'Республика Корея': 'Южная Корея',
  'Соединенные Штаты Америки': 'США',
  'Папуа — Новая Гвинея': 'Папуа — Н. Гвинея',
};

let countryLabelsPromise: Promise<CountryLabelFeature[]> | null = null;

function loadCountryLabels(): Promise<CountryLabelFeature[]> {
  if (!countryLabelsPromise) {
    countryLabelsPromise = fetch('/data/countries.geojson')
      .then(async (response) => {
        if (!response.ok) throw new Error(`countries_${response.status}`);
        const data = (await response.json()) as {
          features?: Array<{ properties?: Record<string, unknown> }>;
        };
        const features: CountryLabelFeature[] = [];
        for (const item of data.features ?? []) {
          const properties = item.properties ?? {};
          const lon = Number(properties.LABEL_X);
          const lat = Number(properties.LABEL_Y);
          const rawName = String(properties.NAME_RU || properties.NAME || '').trim();
          if (!Number.isFinite(lon) || !Number.isFinite(lat) || !rawName) continue;
          const rank = Number(properties.LABELRANK);
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: {
              name: SHORT_COUNTRY_NAMES[rawName] ?? rawName,
              rank: Number.isFinite(rank) ? rank : 9,
            },
          });
        }
        return features;
      })
      .catch(() => []);
  }
  return countryLabelsPromise;
}

async function addCountryLabels(
  map: maplibregl.Map,
  scheme: 'dark' | 'light',
): Promise<void> {
  if (map.getSource('country-label-points')) return;
  const features = await loadCountryLabels();
  if (features.length === 0 || !map.isStyleLoaded() || map.getSource('country-label-points')) {
    return;
  }

  const dark = scheme === 'dark';
  try {
    map.addSource('country-label-points', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features },
    });
    map.addLayer({
      id: 'country-labels',
      type: 'symbol',
      source: 'country-label-points',
      minzoom: 0,
      maxzoom: 1.95,
      filter: ['<=', ['get', 'rank'], 2],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 0, 9.5, 2, 11.5],
        'text-max-width': 6,
        'text-padding': 3,
        'text-line-height': 1.1,
        'text-allow-overlap': false,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: {
        'text-color': dark ? '#c6d5e4' : '#26313d',
        'text-halo-color': dark ? '#080d14' : '#ffffff',
        'text-halo-width': 1.2,
        'text-opacity': 0.9,
      },
    });
  } catch (error) {
    console.warn('[globe] labels failed:', error instanceof Error ? error.message : error);
  }
}

const HIDDEN_LAYERS = new Set([
  // Городская застройка и мелкая инфраструктура.
  'landuse_residential',
  'landuse',
  'building',
  'building-top',
  'aeroway-runway',
  'aeroway-taxiway',
  'rail',
  'rail_dash',
  'road_path',
  'road_path_areas',
  'road_service_case',
  'road_service_fill',
  // Магазины, достопримечательности и прочие точки.
  'poi_stadium',
  'poi_park',
  // Подписи, которые создают визуальный шум.
  'waterway_label',
  'watername_lake',
  'watername_lake_pois',
  'watername_lake_line',
  'roadname_minor',
  'roadname_sec',
  'roadname_pri',
  'roadname_major',
  'housenumber',
  'place_suburbs',
  'place_state',
  'place_continent',
  // Второстепенные границы.
  'boundary_state',
  'boundary_county',
]);

const HIDDEN_PREFIXES = ['tunnel_', 'bridge_path', 'bridge_service_'];

/**
 * Оставляем только «дорогой» минимализм: страны, крупные и средние города,
 * воду, парки, дороги. Магазины, мелкие улицы, номера домов и второстепенные
 * границы скрываем.
 */
function applyMinimalStyle(map: maplibregl.Map): void {
  const style = map.getStyle();
  for (const layer of style.layers ?? []) {
    if (
      HIDDEN_LAYERS.has(layer.id) ||
      HIDDEN_PREFIXES.some((prefix) => layer.id.startsWith(prefix))
    ) {
      try {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } catch {
        // Слой мог отсутствовать в другом стиле.
      }
    }
  }

  // Деревни нужны при приближении, но не на уровне города/области.
  try {
    map.setLayerZoomRange('place_villages', 12, 16);
  } catch {
    // no-op
  }
  try {
    map.setLayerZoomRange('place_hamlet', 14, 16);
  } catch {
    // no-op
  }
}

export function GlobeScreen() {
  const scheme = useColorScheme();

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const lastSearchAtRef = useRef(0);
  const fittedRef = useRef(false);
  const appliedSchemeRef = useRef(scheme);
  const currentSchemeRef = useRef(scheme);
  currentSchemeRef.current = scheme;

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [query, setQuery] = useState('');
  const [searchState, setSearchState] = useState<SearchState>('idle');
  const [results, setResults] = useState<Place[]>([]);
  const [selected, setSelected] = useState<Place | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  useEffect(() => {
    const webApp = getWebApp();
    if (!webApp || !isTelegram()) return;

    try {
      webApp.setHeaderColor('bg_color');
    } catch {
      // Старые клиенты могут не знать ключ цвета.
    }

    const enterFullscreen = () => {
      try {
        webApp.requestFullscreen?.();
      } catch {
        // Не все клиенты поддерживают fullscreen.
      }
    };

    // Пробуем сразу, а если клиенту нужен жест — на первом касании.
    const timer = window.setTimeout(enterFullscreen, 300);
    const onFirstGesture = () => enterFullscreen();
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onFirstGesture);
    };
  }, []);

  useEffect(() => {
    const webApp = getWebApp();
    if (!webApp || !isTelegram()) return;

    const resize = () => {
      mapRef.current?.resize();
    };

    webApp.onEvent('fullscreenChanged', resize);
    webApp.onEvent('safeAreaChanged', resize);
    webApp.onEvent('contentSafeAreaChanged', resize);

    return () => {
      webApp.offEvent('fullscreenChanged', resize);
      webApp.offEvent('safeAreaChanged', resize);
      webApp.offEvent('contentSafeAreaChanged', resize);
    };
  }, []);

  const fitWorld = useCallback((animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;

    const bounds = new maplibregl.LngLatBounds(
      [WORLD_BOUNDS[0], WORLD_BOUNDS[1]],
      [WORLD_BOUNDS[2], WORLD_BOUNDS[3]],
    );
    const camera = map.cameraForBounds(bounds, { padding: FIT_PADDING, maxZoom: 0.9 });
    const center = camera?.center ?? [15, 25];
    const zoom = typeof camera?.zoom === 'number' ? camera.zoom - 0.22 : 0.2;

    if (animate) {
      map.flyTo({ center, zoom, duration: 1_600, essential: true });
    } else {
      map.jumpTo({ center, zoom });
    }
  }, []);

  const clearMarker = useCallback(() => {
    markerRef.current?.remove();
    markerRef.current = null;
  }, []);

  const showMarker = useCallback(
    (place: Place) => {
      const map = mapRef.current;
      if (!map) return;
      clearMarker();

      const element = document.createElement('div');
      element.className = styles.marker;
      element.setAttribute('aria-hidden', 'true');
      const pin = document.createElement('span');
      pin.className = styles.markerPin;
      element.append(pin);

      markerRef.current = new maplibregl.Marker({
        element,
        anchor: 'bottom',
        offset: [0, -14],
      })
        .setLngLat([place.lon, place.lat])
        .addTo(map);
    },
    [clearMarker],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: STYLE_URLS[scheme],
        center: [15, 25],
        zoom: 1,
        minZoom: -1,
        maxZoom: 16,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: false,
        fadeDuration: 150,
        maxTileCacheSize: 80,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        canvasContextAttributes: { antialias: true },
      });
    } catch {
      setMapError('Браузер не смог создать 3D-карту.');
      return;
    }

    mapRef.current = map;
    fittedRef.current = false;
    appliedSchemeRef.current = scheme;
    setMapReady(false);
    map.touchZoomRotate.disableRotation();

    const applyGlobe = () => {
      try {
        map.setProjection({ type: 'globe' });
      } catch {
        // Старый клиент без globe — останется плоская карта.
      }
      try {
        map.setSky({
          'atmosphere-blend': currentSchemeRef.current === 'dark' ? 1 : 0.7,
        });
      } catch {
        // Атмосфера не критична.
      }
      applyMinimalStyle(map);
      void addCountryLabels(map, currentSchemeRef.current);
    };

    const loadTimer = window.setTimeout(() => {
      if (!map.isStyleLoaded()) {
        setMapError('Карта не загрузилась. Проверьте соединение и попробуйте снова.');
      }
    }, 15_000);

    const onError = (event: unknown) => {
      if (map.isStyleLoaded()) return;
      const error = (event as { error?: Error }).error;
      console.warn('[globe] style error:', error?.message ?? 'unknown');
      setMapError('Не удалось загрузить карту мира.');
    };

    map.on('style.load', applyGlobe);
    map.on('error', onError);

    map.once('load', () => {
      map.off('error', onError);
      applyGlobe();

      const desiredScheme = currentSchemeRef.current;
      if (desiredScheme !== appliedSchemeRef.current) {
        appliedSchemeRef.current = desiredScheme;
        try {
          map.setStyle(STYLE_URLS[desiredScheme]);
        } catch {
          // Оставим текущий стиль, если новый не загрузился.
        }
      }

      if (!fittedRef.current) {
        fittedRef.current = true;
        fitWorld(false);
      }
      window.clearTimeout(loadTimer);
      setMapError(null);
      setMapReady(true);
    });

    return () => {
      window.clearTimeout(loadTimer);
      map.off('error', onError);
      try {
        map.remove();
      } catch {
        // Карта могла уже быть уничтожена.
      }
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [retryKey, fitWorld]);

  // Тема меняется на лету: меняем стиль карты, камеру не трогаем.
  useEffect(() => {
    if (appliedSchemeRef.current === scheme) return;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    appliedSchemeRef.current = scheme;
    map.setStyle(STYLE_URLS[scheme]);
  }, [scheme]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      markerRef.current?.remove();
    },
    [],
  );

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (searchState !== 'idle') {
      setSearchState('idle');
      setResults([]);
    }
    abortRef.current?.abort();
    requestIdRef.current += 1;
  };

  const runSearch = useCallback(async () => {
    const text = query.trim();
    if (text.length < 2 || searchState === 'loading') return;

    const now = Date.now();
    if (now - lastSearchAtRef.current < SEARCH_COOLDOWN_MS) return;
    lastSearchAtRef.current = now;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setSearchState('loading');
    setResults([]);

    try {
      const places = await searchPlaces(text, controller.signal);
      if (requestId !== requestIdRef.current) return;
      setResults(places);
      setSearchState(places.length > 0 ? 'ready' : 'empty');
      haptic.tap();
    } catch {
      if (controller.signal.aborted) return;
      if (requestId !== requestIdRef.current) return;
      setSearchState('error');
    }
  }, [query, searchState]);

  const selectPlace = useCallback(
    (place: Place) => {
      setSelected(place);
      setQuery(place.name);
      setResults([]);
      setSearchState('idle');
      inputRef.current?.blur();
      showMarker(place);
      haptic.selection();

      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: [place.lon, place.lat],
        zoom: placeZoom(place),
        duration: 2_200,
        curve: 1.45,
        speed: 1.1,
        essential: true,
      });
    },
    [showMarker],
  );

  const resetView = useCallback(() => {
    setSelected(null);
    setQuery('');
    setResults([]);
    setSearchState('idle');
    abortRef.current?.abort();
    requestIdRef.current += 1;
    clearMarker();
    haptic.tap();
    fitWorld(true);
  }, [clearMarker, fitWorld]);

  const clearQuery = () => {
    setQuery('');
    setResults([]);
    setSearchState('idle');
    abortRef.current?.abort();
    requestIdRef.current += 1;
    inputRef.current?.focus();
  };

  const retryMap = () => {
    setMapError(null);
    setMapReady(false);
    setRetryKey((value) => value + 1);
  };

  const resultsVisible = searchState !== 'idle' && query.trim().length >= 2;

  return (
    <div className={styles.page}>
      <div
        ref={containerRef}
        className={styles.map}
        role="region"
        aria-label="Интерактивная карта мира"
      />
      <div className={styles.scrim} aria-hidden="true" />

      {mapReady && !mapError ? (
        <>
          <div className={styles.top}>
            <header className={styles.header}>
              <div className={styles.brandBlock}>
                <h1 className={styles.brand}>reshaps</h1>
                <p className={styles.tagline}>Карта мира</p>
              </div>
              <div className={styles.headerActions}>
                <button
                  type="button"
                  className={styles.roundButton}
                  aria-label="Источники карты"
                  onClick={() => setSourcesOpen(true)}
                >
                  <span className={styles.copyMark} aria-hidden="true">
                    ©
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.roundButton}
                  aria-label="Показать весь мир"
                  onClick={resetView}
                >
                  <Globe2 size={20} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </header>

            <form
              className={styles.search}
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                void runSearch();
              }}
            >
              <Search size={20} strokeWidth={2} className={styles.searchIcon} aria-hidden="true" />
              <input
                ref={inputRef}
                className={styles.input}
                value={query}
                onChange={(event) => handleQueryChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    if (query) clearQuery();
                    else event.currentTarget.blur();
                  }
                }}
                type="text"
                inputMode="search"
                enterKeyHint="search"
                placeholder="Город, посёлок, деревня"
                aria-label="Поиск города, посёлка или деревни"
                autoComplete="off"
                spellCheck={false}
                maxLength={80}
              />
              {query ? (
                <button
                  type="button"
                  className={styles.clear}
                  aria-label="Очистить поиск"
                  onClick={clearQuery}
                >
                  <X size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="submit"
                className={styles.submit}
                disabled={query.trim().length < 2 || searchState === 'loading'}
              >
                {searchState === 'loading' ? <Spinner size={16} /> : 'Найти'}
              </button>
            </form>

            {resultsVisible ? (
              <div className={styles.results}>
                {searchState === 'loading' ? (
                  <Card padded={false} className={styles.resultCard}>
                    {[0, 1, 2].map((row) => (
                      <div className={styles.skeletonRow} key={row}>
                        <Skeleton width={36} height={36} radius={10} />
                        <div className={styles.skeletonLines}>
                          <Skeleton width={row === 0 ? '58%' : '46%'} height={12} radius={6} />
                          <Skeleton width="72%" height={10} radius={5} />
                        </div>
                      </div>
                    ))}
                  </Card>
                ) : null}

                {searchState === 'ready' ? (
                  <Card padded={false} className={styles.resultCard}>
                    {results.map((place) => (
                      <Cell
                        key={place.id}
                        icon={MapPin}
                        iconColor="blue"
                        title={place.name}
                        subtitle={place.subtitle}
                        onClick={() => selectPlace(place)}
                      />
                    ))}
                  </Card>
                ) : null}

                {searchState === 'empty' ? (
                  <Card className={styles.stateCard}>
                    <p className={styles.stateTitle}>Ничего не найдено</p>
                    <p className={styles.stateText}>
                      Проверьте название или добавьте район, область или страну.
                    </p>
                  </Card>
                ) : null}

                {searchState === 'error' ? (
                  <Card className={styles.stateCard}>
                    <p className={styles.stateTitle}>Поиск не сработал</p>
                    <p className={styles.stateText}>
                      Проверьте соединение и попробуйте ещё раз.
                    </p>
                    <button
                      type="button"
                      className={styles.stateAction}
                      onClick={() => {
                        lastSearchAtRef.current = 0;
                        void runSearch();
                      }}
                    >
                      Повторить
                    </button>
                  </Card>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className={styles.bottom}>
            {selected ? (
              <Card className={styles.placeCard}>
                <span className={styles.placeTag}>{placeKindLabel(selected)}</span>
                <h2 className={styles.placeName}>{selected.name}</h2>
                <p className={styles.placeAddress}>{selected.subtitle || selected.displayName}</p>
                <div className={styles.placeAction}>
                  <Button variant="ghost" icon={Globe2} onClick={resetView}>
                    Весь мир
                  </Button>
                </div>
              </Card>
            ) : null}
          </div>
        </>
      ) : null}

      {!mapReady && !mapError ? (
        <div className={styles.loader}>
          <div className={styles.loaderBrand}>reshaps</div>
          <div className={styles.loaderSub}>Карта мира</div>
          <div className={styles.loaderSpinner}>
            <Spinner size={22} />
          </div>
        </div>
      ) : null}

      {mapError ? (
        <div className={styles.errorScreen}>
          <Card padded={false} className={styles.errorCard}>
            <EmptyState
              icon={Globe2}
              iconColor="slate"
              title="Карта не загрузилась"
              text={mapError}
              action={
                <Button variant="secondary" block={false} onClick={retryMap}>
                  Повторить
                </Button>
              }
            />
          </Card>
        </div>
      ) : null}

      <BottomSheet
        open={sourcesOpen}
        onClose={() => setSourcesOpen(false)}
        title="Источники карты"
        description="Открытые данные, атрибуция обязательна"
        footer={
          <Button onClick={() => setSourcesOpen(false)}>Понятно</Button>
        }
      >
        <div className={styles.sources}>
          <p className={styles.sourcesText}>
            Карта и поиск работают на открытых данных. Ссылки на источники:
          </p>
          <a
            className={styles.sourceLink}
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors
          </a>
          <a
            className={styles.sourceLink}
            href="https://carto.com/attributions"
            target="_blank"
            rel="noreferrer"
          >
            © CARTO — стили карты
          </a>
          <a
            className={styles.sourceLink}
            href="https://nominatim.org/"
            target="_blank"
            rel="noreferrer"
          >
            Nominatim — поиск населённых пунктов
          </a>
          <a
            className={styles.sourceLink}
            href="https://www.naturalearthdata.com/"
            target="_blank"
            rel="noreferrer"
          >
            Natural Earth — подписи стран
          </a>
          <a
            className={styles.sourceLink}
            href="https://maplibre.org/"
            target="_blank"
            rel="noreferrer"
          >
            MapLibre GL JS — рендер карты
          </a>
        </div>
      </BottomSheet>
    </div>
  );
}
