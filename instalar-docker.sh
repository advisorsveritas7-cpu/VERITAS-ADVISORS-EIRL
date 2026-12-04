#!/usr/bin/env bash
# Instala Formatos HSE como contenedor Docker junto a las demás apps de Veritas
# y la publica por el túnel local de Cloudflare en hse.veritas-advisors.net
# Uso:  sudo bash instalar-docker.sh 'ClaveDelPanel'
set -euo pipefail

CLAVE="${1:?Indique la contraseña del panel}"
HOST="${HSE_HOST:-hse.veritas-advisors.net}"
TUNEL="${HSE_TUNEL:-veritas-tunel-1}"
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

# 1. Red Docker del túnel (así cloudflared encuentra la app por su nombre)
RED="$(docker inspect "$TUNEL" -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' 2>/dev/null | awk '{print $1}')"
[ -n "$RED" ] || { echo "No encontré el contenedor $TUNEL"; docker ps --format '{{.Names}}'; exit 1; }
echo "==> Red Docker del túnel: $RED"

# 2. Construir y arrancar la app
mkdir -p "$DIR/data"
[ -f "$DIR/.secret" ] || openssl rand -hex 32 > "$DIR/.secret"
chmod 600 "$DIR/.secret"
echo "==> Construyendo imagen (tarda 1-3 minutos)"
docker build -q -t formatos-hse . >/dev/null
docker rm -f formatos-hse >/dev/null 2>&1 || true
docker run -d --name formatos-hse --restart unless-stopped --network "$RED" \
  -e ADMIN_PASSWORD="$CLAVE" -e SECRET="$(cat "$DIR/.secret")" \
  $( [ -s "$DIR/.ia_key" ] && echo "-e ANTHROPIC_API_KEY=$(cat "$DIR/.ia_key")" ) \
  -v "$DIR/data:/app/data" formatos-hse >/dev/null
echo "==> Contenedor formatos-hse en marcha"

# 3. Agregar la ruta al config.yml del túnel (con copia de respaldo)
CONF_DIR="$(docker inspect "$TUNEL" -f '{{range .Mounts}}{{if eq .Destination "/etc/cloudflared"}}{{.Source}}{{end}}{{end}}')"
CONF="$(grep -l 'ingress' "$CONF_DIR"/*.yml "$CONF_DIR"/*.yaml 2>/dev/null | head -1 || true)"
[ -n "$CONF" ] || { echo "No encontré el config.yml del túnel en $CONF_DIR"; exit 1; }
REINICIAR=0
if grep -q "$HOST" "$CONF"; then
  echo "==> La ruta $HOST ya estaba en $CONF (no se toca el túnel)"
else
  REINICIAR=1
  cp "$CONF" "$CONF.bak-$(date +%Y%m%d%H%M%S)"
  python3 - "$CONF" "$HOST" <<'PY'
import sys, re
ruta, host = sys.argv[1], sys.argv[2]
lineas = open(ruta).read().split('\n')
for i, l in enumerate(lineas):
    if 'http_status:404' in l:
        sangria = re.match(r'(\s*)', l).group(1)
        nuevas = [f'{sangria}- hostname: {host}', f'{sangria}  service: http://formatos-hse:8507']
        # si la regla 404 está escrita como "- service: ...", insertar antes de esa línea
        lineas[i:i] = nuevas
        break
else:
    sys.exit('No encontré la regla final http_status:404 en ' + ruta)
open(ruta, 'w').write('\n'.join(lineas))
PY
  echo "==> Ruta agregada en $CONF (respaldo guardado junto al archivo)"
fi

# 4. Reiniciar el túnel y comprobar
if [ "$REINICIAR" = 1 ]; then docker restart "$TUNEL" >/dev/null; echo "==> Túnel reiniciado"; fi
echo "==> Comprobando..."
sleep 6
if docker exec formatos-hse node -e "fetch('http://localhost:8507/api/config').then(r=>r.ok?process.exit(0):process.exit(1)).catch(()=>process.exit(1))"; then
  echo
  echo "LISTO"
  echo "  App de los capataces (instalable en el celular): https://$HOST"
  echo "  Panel del encargado:                             https://$HOST/panel"
else
  echo "La app no respondió. Revise: docker logs formatos-hse"
fi
docker logs --tail 5 "$TUNEL" 2>&1 | grep -iE 'error|ERR' || true
