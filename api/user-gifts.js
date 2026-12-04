// Vercel serverless route: GET /api/user-gifts?user_id=...
// Uses the Telegram Bot API getUserGifts method. The bot token never leaves the server.

const EMPTY = {
  ok: true,
  configured: false,
  total: 0,
  gifts: []
};

function normalizeGift(item, index) {
  const gift = item?.gift || {};
  const sticker = gift.sticker || {};
  const id =
    item?.owned_gift_id ||
    gift?.id ||
    item?.id ||
    `${item?.sender_user?.id || "gift"}-${index}`;
  return {
    id: String(id),
    name: sticker.emoji || gift.name || "Telegram Gift",
    emoji: sticker.emoji || "🎁",
    type: item?.type || "regular",
    starCount: Number(gift.star_count) || 0,
    rarity: item?.type === "unique" ? "Unique" : "Telegram Gift",
    senderName: item?.sender_user?.first_name || ""
  };
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=60, stale-while-revalidate=180"
  );

  if (req.method !== "GET") {
    res.status(405).json({ ...EMPTY, ok: false, error: "Method not allowed" });
    return;
  }

  const userId = String(req.query?.user_id || "").trim();
  if (!/^\d{1,20}$/.test(userId)) {
    res.status(400).json({ ...EMPTY, ok: false, error: "Invalid user_id" });
    return;
  }

  const token = process.env.BOT_TOKEN;
  if (!token) {
    res.status(200).json(EMPTY);
    return;
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/getUserGifts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: Number(userId),
          limit: 24,
          sort_by_price: true
        })
      }
    );
    const payload = await response.json();
    if (!payload?.ok) {
      res.status(200).json({
        ...EMPTY,
        configured: true,
        error: payload?.description || "Telegram getUserGifts failed"
      });
      return;
    }
    const result = payload.result || {};
    const gifts = Array.isArray(result.gifts)
      ? result.gifts.map(normalizeGift)
      : [];
    res.status(200).json({
      ok: true,
      configured: true,
      total: Number(result.total_count) || gifts.length,
      gifts
    });
  } catch (error) {
    res.status(200).json({
      ...EMPTY,
      configured: true,
      error: "Telegram request failed"
    });
  }
}
