# Formatos HSE: recepción diaria de fotos por obra

Sistema básico para que los capataces suban desde el celular las fotos de los formatos de campo (ATS, Charla diaria, Uso de herramientas, Máquinas de poder, Trabajo en caliente, otros) y para que el encargado controle qué falta, avise por WhatsApp y descargue todo ordenado para subirlo al Drive de ALFACO.

## Cómo se usa

**Capataz (celular)** — `https://SU-DOMINIO/`
1. Elige su obra y escribe el PIN de la obra (solo la primera vez; el celular lo recuerda).
2. Toca el formato (por ejemplo, ATS), toma la foto con la cámara (o varias hojas) y presiona **Enviar**.
3. Ve en verde lo que ya envió hoy y en rojo los obligatorios pendientes.

Las fotos se reducen antes de enviarse (≈300–500 KB cada una) para ahorrar datos móviles.

**Encargado (computadora)** — `https://SU-DOMINIO/panel`
- **Control del día**: cuadro obra × formato. Verde = recibido (clic para ver las fotos), rojo = obligatorio pendiente. El botón **Avisar** abre WhatsApp con el mensaje de lo que falta, listo para enviar al capataz.
- **Descargar ZIP del día** (o por obra): carpetas `fecha/obra/formato/`, listas para arrastrar al Drive de ALFACO. Después se marca **Subido al Drive**.
- **Fotos recibidas**: miniaturas, quién envió, a qué hora y su observación. Se filtra por obra, formato o pendientes de Drive.
- **Historial**: cumplimiento diario por obra (7, 14 o 31 días) y porcentaje.
- **Obras**: crear las 10–15 obras con su PIN, capataz y celular. Una obra terminada se marca como "Cerrada".
- **Formatos**: agregar tipos y definir cuáles son obligatorios todos los días (por defecto: ATS y Charla diaria).

## Probarlo en su computadora

Requiere Node.js 18 o superior.

```bash
npm install
ADMIN_PASSWORD=MiClave123 npm start
```
En Windows (PowerShell): `$env:ADMIN_PASSWORD="MiClave123"; npm start`

Abra `http://localhost:3000` (capataz) y `http://localhost:3000/panel` (encargado). Viene una "Obra de prueba" con PIN `1234`.

## Instalar en DigitalOcean (droplet Ubuntu): forma rápida

1. En Cloudflare, cree un registro **A** `hse` que apunte a la IP del droplet (igual que `produce`).
2. Suba esta carpeta al servidor (por ejemplo a `/opt/formatos-hse`) y ejecute:

```bash
cd /opt/formatos-hse
sudo bash instalar.sh hse.veritas-advisors.net 'ClaveDelPanel'
```

El script instala lo necesario, deja la app corriendo con PM2 (puerto 3010 por defecto, para no chocar con sus otras apps), configura Nginx y saca el certificado SSL. Al final muestra los dos enlaces:
- `https://hse.veritas-advisors.net`: app de los capataces (instalable en el celular)
- `https://hse.veritas-advisors.net/panel`: panel del encargado

## Instalar la app en el celular

Hace falta que el sitio abra con **https**.
- **Android (Chrome):** abra el enlace y toque **Instalar** en el aviso azul (o menú ⋮ → *Instalar aplicación*). Queda con ícono "Formatos HSE".
- **iPhone (Safari):** botón **Compartir ⬆️** → *Agregar a inicio*.

## Instalación manual (alternativa)

```bash
# 1. Node 20 y PM2
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs build-essential
sudo npm install -g pm2

# 2. Copiar la carpeta formatos-hse al servidor (o clonar desde GitHub) y entrar
cd /opt/formatos-hse
npm install --omit=dev

# 3. Arrancar con su contraseña y clave secreta
ADMIN_PASSWORD='CAMBIE-ESTA-CLAVE' SECRET="$(openssl rand -hex 32)" PORT=3000 \
  pm2 start server.js --name formatos-hse
pm2 save && pm2 startup
```

**Nginx** (`/etc/nginx/sites-available/hse`):
```nginx
server {
    server_name hse.su-dominio.com;
    client_max_body_size 50M;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```
En Cloudflare cree un registro A `hse` apuntando a la IP del droplet (con proxy activado y SSL en modo "Full"), o use `certbot --nginx` para el certificado.

## Variables de entorno

| Variable | Uso | Por defecto |
|---|---|---|
| `ADMIN_PASSWORD` | Contraseña del panel | `admin123` (cámbiela) |
| `SECRET` | Firma de las sesiones; si cambia, todos vuelven a ingresar | derivada de la contraseña |
| `PORT` | Puerto | `3000` |
| `DATA_DIR` | Dónde se guardan la base y las fotos | `./data` |

## Respaldo

Todo queda en la carpeta `data/`: `hse.db` (registros) y `fotos/AAAA-MM-DD/obra/`. Respáldela a diario, por ejemplo con un snapshot del droplet o con `rsync`.
Espacio estimado: 15 obras × ~6 fotos × 400 KB ≈ 36 MB por día, ≈ 1 GB por mes.

## Límites de esta versión básica

- Un solo usuario administrador (una contraseña). El PIN es por obra, no por persona; el nombre de quien envía queda registrado.
- La subida al Drive de ALFACO es manual (ZIP + marcar). Se puede automatizar después con la API de Google Drive.
- Si no hay señal en obra, el envío falla con aviso y las fotos quedan en pantalla para reintentar. No guarda envíos sin conexión.
- Los domingos o días sin trabajo aparecen en rojo en el historial.

## Versión 2: actividad del día, formatos digitales y reportes

**Capataz (celular)**
- Cada envío lleva: foto del formato (si es en papel) y **actividad realizada** (texto obligatorio). La **foto de la actividad** solo se pide en el ATS.
- Si no tiene el formato físico, elige **"Llenar en digital"**: llena el formulario en el celular y firma con el dedo (carácter de declaración jurada).
- En el **ATS en papel** también debe escribir un **cuadro en letra clara** (actividad y pasos del trabajo con peligros, riesgos y medidas).
- Pestaña **Mis envíos**: lista de lo enviado por fechas y descarga en PDF.
- Lo que va llenando se guarda en el celular hasta que se envía.

**Panel → Reportes**
- Filtros por fechas, obra y formato. **Descargar PDF** (resumen de actividades por día + una página por envío con datos y fotos) y **Descargar Excel** (hoja "Actividades" + una hoja por tipo de formato).
- **Ver / editar**: muestra las fotos al lado del formulario; el encargado corrige y guarda como **Revisado**.

**Lectura automática de las fotos con IA (opcional)**
Para que el sistema lea las fotos de los formatos escritos a mano, guarde una clave de API de Anthropic (console.anthropic.com) en el servidor y reinstale:
```bash
echo 'sk-ant-...' > /opt/formatos-hse/.ia_key && chmod 600 /opt/formatos-hse/.ia_key
cd /opt/formatos-hse && bash instalar-docker.sh 'ClaveDelPanel'
```
Sin clave, los reportes salen de lo que escribe el capataz (cuadro del ATS y formatos digitales). Con clave, cada foto se lee al llegar y aparece como "IA – verificar" hasta que el encargado la revise.

**Fotos en PDF para el OneDrive de ALFACO**
- En *Fotos recibidas* y en *Reportes*, el botón **⬇ PDF** convierte las fotos del formato de ese envío en un PDF (una página A4 por hoja). Si el formato se llenó en digital, el PDF es el formato con sus datos y la firma.
- En *Control del día*, **PDFs del día para OneDrive** (o **PDFs** en cada obra) descarga un ZIP con un PDF por envío, ordenado en carpetas `fecha/obra/formato`.

**Protocolos (pruebas de hermeticidad)**
- Formato "Protocolos" en el celular: el capataz elige o agrega la **ubicación** (torre, piso, departamento), elige la prueba (**1ª tendido**, **2ª levantamiento de puntos**, **3ª mayólica instalada**), sube la **foto de la prueba** (obligatoria) y registra presión, tiempo y **resultado** (Aprobada / Observada / Desaprobada).
- Avance por ubicación en **porcentaje**: cada prueba aprobada suma 33 % (3 aprobadas = 100 %). Una prueba observada se puede repetir.
- Panel → pestaña **Protocolos**: cuadro por obra y ubicación con el estado de las 3 pruebas, avance, y **Excel de protocolos**.
