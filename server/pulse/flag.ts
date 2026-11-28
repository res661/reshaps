/** Свайп каналов скрыт по умолчанию. Включить только с RESHAPS_CHANNELS=1 (код и маршруты остаются). */
export function channelsEnabled(): boolean {
  return process.env.RESHAPS_CHANNELS === '1'
}
