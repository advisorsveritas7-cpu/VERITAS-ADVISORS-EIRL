#!/usr/bin/env bash
# Instalación de Formatos HSE en un droplet Ubuntu (DigitalOcean)
# Uso:  sudo bash instalar.sh hse.veritas-advisors.net 'ClaveDelPanel' [puerto]
set -euo pipefail

DOMINIO="${1:?Indique el dominio, ej.: hse.veritas-advisors.net}"
CLAVE="${2:?Indique la contraseña del panel}"
PUERTO="${3:-3010}"
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "==> Node.js y PM2"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs build-essential
fi
command -v pm2 >/dev/null || npm install -g pm2

echo "==> Dependencias"
cd "$DIR"
npm install --omit=dev

echo "==> Configuración"
if [ ! -f .env ]; then
  echo "SECRET=$(openssl rand -hex 32)" > .env
fi
sed -i '/^ADMIN_PASSWORD=/d;/^PORT=/d' .env
echo "ADMIN_PASSWORD=$CLAVE" >> .env
echo "PORT=$PUERTO" >> .env
chmod 600 .env

echo "==> Arranque con PM2"
pm2 delete formatos-hse >/dev/null 2>&1 || true
set -a; . ./.env; set +a
pm2 start server.js --name formatos-hse --update-env
pm2 save
pm2 startup systemd -u "$(whoami)" --hp "$HOME" >/dev/null 2>&1 || true

echo "==> Nginx para $DOMINIO"
command -v nginx >/dev/null || apt-get install -y nginx
cat > /etc/nginx/sites-available/formatos-hse <<EOF
server {
    listen 80;
    server_name $DOMINIO;
    client_max_body_size 60M;
    location / {
        proxy_pass http://127.0.0.1:$PUERTO;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
}
EOF
ln -sf /etc/nginx/sites-available/formatos-hse /etc/nginx/sites-enabled/formatos-hse
nginx -t && systemctl reload nginx

echo "==> Certificado SSL (necesario para instalar la app en el celular)"
if command -v certbot >/dev/null || apt-get install -y certbot python3-certbot-nginx; then
  certbot --nginx -d "$DOMINIO" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || echo "AVISO: certbot no pudo emitir el certificado. Si usa el proxy de Cloudflare, active SSL 'Flexible' o 'Full' en Cloudflare."
fi

echo
echo "Listo."
echo "  App de los capataces:  https://$DOMINIO"
echo "  Panel del encargado:   https://$DOMINIO/panel"
