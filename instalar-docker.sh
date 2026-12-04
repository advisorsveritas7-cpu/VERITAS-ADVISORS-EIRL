#!/usr/bin/env bash
# Instala Formatos HSE como contenedor Docker en la misma red que sus otras apps
# (va-produce, conta-veritas, red-avance), para que el túnel veritas-planillas la alcance
# en http://formatos-hse:8507
# Uso:  sudo bash instalar-docker.sh 'ClaveDelPanel'
set -euo pipefail

CLAVE="${1:?Indique la contraseña del panel}"
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

# Red Docker donde está va-produce (la misma que usa cloudflared)
RED="$(docker inspect va-produce -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' 2>/dev/null | awk '{print $1}')"
if [ -z "$RED" ]; then
  echo "No encontré el contenedor va-produce. Contenedores actuales:"
  docker ps --format '{{.Names}}'
  exit 1
fi
echo "==> Red Docker: $RED"

mkdir -p "$DIR/data"
[ -f "$DIR/.secret" ] || openssl rand -hex 32 > "$DIR/.secret"
chmod 600 "$DIR/.secret"

echo "==> Construyendo imagen"
docker build -t formatos-hse .

echo "==> Arrancando contenedor"
docker rm -f formatos-hse >/dev/null 2>&1 || true
docker run -d --name formatos-hse --restart unless-stopped \
  --network "$RED" \
  -e ADMIN_PASSWORD="$CLAVE" -e SECRET="$(cat "$DIR/.secret")" \
  -v "$DIR/data:/app/data" \
  formatos-hse

sleep 3
if docker run --rm --network "$RED" curlimages/curl -s -m 5 http://formatos-hse:8507/api/config | grep -q '"hoy"'; then
  echo
  echo "Listo. La app responde dentro de la red Docker."
  echo "  App de los capataces:  https://hse.veritas-advisors.net"
  echo "  Panel del encargado:   https://hse.veritas-advisors.net/panel"
else
  echo "El contenedor arrancó pero no respondió. Revise: docker logs formatos-hse"
fi
