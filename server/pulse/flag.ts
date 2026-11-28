/** Свайп каналов скрыт по умолчанию. Включить только с RESHAPS_CHANNELS=1 (код и маршруты остаются). */
export function channelsEnabled(): boolean {
  return process.env.RESHAPS_CHANNELS === '1'
}

/** Раздел «Друзья» скрыт по умолчанию. Включить только с RESHAPS_FRIENDS=1 (код и маршруты остаются). */
export function friendsEnabled(): boolean {
  return process.env.RESHAPS_FRIENDS === '1'
}

/** Зал славы в ленте скрыт по умолчанию. Включить только с RESHAPS_HALL=1. */
export function hallEnabled(): boolean {
  return process.env.RESHAPS_HALL === '1'
}

/** Ряд live-сторис в ленте скрыт по умолчанию. Включить только с RESHAPS_STORIES=1. */
export function storiesEnabled(): boolean {
  return process.env.RESHAPS_STORIES === '1'
}
