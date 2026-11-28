#!/bin/bash
# Запуск Reshaps на боксе: облачный туннель + сервер с long polling.
# Токен только из /home/box/.reshaps/.env, в вывод и логи не печатается.
# Не трогает чужие cloudflared (в т.ч. порт 8787).
set -euo pipefail
# никогда не включаем set -x — в окружении есть токен
cd "$(dirname "$0")"
export PATH="${HOME}/.local/bin:/usr/local/bin:${PATH}"

PORT="${PORT:-3100}"
URL_FILE="${HOME}/.reshaps/webapp_url.txt"
PID_DIR="${HOME}/.reshaps"
LOG_DIR="$(pwd)"
mkdir -p "$PID_DIR"

if ! command -v cloudflared >/dev/null; then
  echo "cloudflared not found" >&2
  exit 1
fi

# остановить только наш предыдущий сервер и наш туннель на $PORT
if [ -f "$PID_DIR/server.pid" ]; then
  old=$(cat "$PID_DIR/server.pid" || true)
  if [ -n "${old}" ] && kill -0 "$old" 2>/dev/null; then
    kill "$old" 2>/dev/null || true
    sleep 1
    kill -9 "$old" 2>/dev/null || true
  fi
fi
if [ -f "$PID_DIR/tunnel.pid" ]; then
  old=$(cat "$PID_DIR/tunnel.pid" || true)
  if [ -n "${old}" ] && kill -0 "$old" 2>/dev/null; then
    # только если это туннель на наш порт
    cmd=$(ps -p "$old" -o args= || true)
    case "$cmd" in
      *localhost:$PORT*) kill "$old" 2>/dev/null || true; sleep 1; kill -9 "$old" 2>/dev/null || true ;;
    esac
  fi
fi
# на всякий случай — node reshaps-lichka на этом боксе
pkill -f "server/index.ts reshaps-lichka" 2>/dev/null || true
# cloudflared, который смотрит строго на наш порт (не 8787)
for pid in $(ps -eo pid,args | awk -v p="localhost:${PORT}" '$0 ~ p && $0 ~ /cloudflared/ {print $1}'); do
  kill "$pid" 2>/dev/null || true
done
sleep 2

if [ ! -f dist/index.html ]; then
  npm run build
fi

# туннель
: > tunnel.log
: > tunnel.out.log
nohup cloudflared tunnel --no-autoupdate --url "http://localhost:${PORT}" >tunnel.out.log 2>tunnel.log < /dev/null &
echo $! > "$PID_DIR/tunnel.pid"
disown || true

url=""
for i in $(seq 1 60); do
  url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log 2>/dev/null | head -n1 || true)
  if [ -n "$url" ]; then break; fi
  sleep 1
done
if [ -z "$url" ]; then
  echo "tunnel URL not found, see tunnel.log" >&2
  exit 1
fi
printf '%s\n' "$url" > "$URL_FILE"
printf '%s\n' "$url" > public_url.txt
echo "URL: $url"

# окружение сервера: токен из файла бокса, URL туннеля. Значения не echo.
set -a
# shellcheck disable=SC1091
. "${HOME}/.reshaps/.env"
set +a
if [ -z "${BOT_TOKEN:-}" ] && [ -n "${RESHAPS_BOT_TOKEN:-}" ]; then
  export BOT_TOKEN="$RESHAPS_BOT_TOKEN"
fi
export WEBAPP_URL="$url"
export PORT
unset RESHAPS_FULL  # свайп живой, остальные экраны — макет

# сервер в фоне, переживает закрытие терминала
nohup node --experimental-strip-types --no-warnings server/index.ts reshaps-lichka >>reshaps-server.log 2>&1 < /dev/null &
echo $! > "$PID_DIR/server.pid"
disown || true

ok_local=0
for i in $(seq 1 30); do
  if curl -fsS -m 3 "http://127.0.0.1:${PORT}/health" | grep -q '"ok"'; then ok_local=1; break; fi
  sleep 1
done
ok_tun=0
for i in $(seq 1 20); do
  if curl -fsS -m 8 "$url/health" | grep -q '"ok"'; then ok_tun=1; break; fi
  sleep 3
done
echo "local health ok: $ok_local ; tunnel ok: $ok_tun ; logs: reshaps-server.log, tunnel.log"
if [ "$ok_local" != 1 ] || [ "$ok_tun" != 1 ]; then exit 1; fi
