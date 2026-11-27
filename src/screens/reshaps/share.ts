import { shareLink } from '../../lib/telegram.ts'

/** Ссылка на оценку: открывает чат с ботом, там звёзды и «Оценить в приложении» */
export function rateLink(bot: string, id: string) {
  return `https://t.me/${bot}?start=review_${id}`
}

/** Отправить просьбу ссылкой через окно «Переслать» Telegram */
export async function shareRequest(bot: string, id: string, who: string) {
  return shareLink(rateLink(bot, id), `🙏 Оцени, пожалуйста, работу ${who} — это 10 секунд ⭐`)
}
