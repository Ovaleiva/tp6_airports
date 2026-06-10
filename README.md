# ✈ AeroMap — Práctica #6: API Aeropuertos NoSQL

**Licenciatura en Sistemas de Información — Bases de Datos NoSQL**

Sistema completo de gestión de aeropuertos que integra MongoDB, Redis GEO, Redis Popularidad, una API REST en Node.js y un frontend interactivo con Leaflet.js. Todo orquestado con Docker Compose.

---

## 📋 Tecnologías

| Servicio | Tecnología | Puerto |
|----------|-----------|--------|
| Base de datos principal | MongoDB 7.0 | `27017` |
| Ubicación geoespacial | Redis 7.2 (`redis-geo`) | `6379` |
| Ranking de popularidad | Redis 7.2 (`redis-pop`) | `6380` |
| Backend API REST | Node.js 18 + Express + Mongoose + ioredis | `3000` |
| Frontend | HTML + Leaflet.js + Leaflet.markercluster + Nginx | `8080` |

---

## 📁 Estructura del Proyecto

```
tp6-airportttt/
├── docker-compose.yml          # Orquestación de los 5 servicios
├── README.md
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js               # API REST Express
│   └── data_trasport.json      # Dataset de aeropuertos (2469 registros)
└── frontend/
    ├── Dockerfile
    ├── nginx.conf
    └── index.html              # Mapa interactivo Leaflet
```

---

## 🚀 Cómo Levantar el Proyecto

### Requisito previo
Tener instalado **Docker Desktop** ([descargar acá](https://www.docker.com/products/docker-desktop/)).

### Paso 1 — Levantar todos los servicios
Desde la raíz del proyecto:

```bash
docker-compose up --build
```

Esperá hasta ver el mensaje `🚀 API escuchando en http://localhost:3000`.

### Paso 2 — Importar los datos a MongoDB (solo la primera vez)
En **otra terminal**, sin cerrar la anterior:

```bash
docker cp backend/data_trasport.json mongo-airports:/tmp/data_trasport.json
docker exec -it mongo-airports mongoimport --db airport_db --collection airports --drop --file //tmp/data_trasport.json
```

> 💡 En Git Bash de Windows se usa `//tmp` (doble barra) para evitar la conversión automática de rutas.

### Paso 3 — Cargar los datos a Redis GEO (solo la primera vez)
```bash
docker exec -it airport-backend sh -c "cat > /tmp/seed-redis.js << 'EOF'
const mongoose = require('mongoose');
const Redis = require('ioredis');
const redisGeo = new Redis({ host: 'redis-geo', port: 6379 });
mongoose.connect('mongodb://mongo:27017/airport_db').then(async () => {
  const airports = await mongoose.connection.db.collection('airports').find({}).toArray();
  for (const a of airports) {
    if (a.lat && a.lng && a.iata_faa) {
      await redisGeo.geoadd('airports-geo', a.lng, a.lat, a.iata_faa);
    }
  }
  console.log('Redis GEO cargado:', airports.length, 'aeropuertos');
  process.exit(0);
});
EOF"

docker exec -it airport-backend node /tmp/seed-redis.js
```

### Paso 4 — Abrir el frontend
```
http://localhost:8080
```

---

## 📡 Endpoints de la API

La API corre en `http://localhost:3000`.

### CRUD de Aeropuertos

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET` | `/airports` | Lista todos los aeropuertos |
| `POST` | `/airports` | Crea un aeropuerto (MongoDB + Redis GEO) |
| `GET` | `/airports/:iata` | Detalle de un aeropuerto + **+1 popularidad** |
| `PUT` | `/airports/:iata` | Actualiza un aeropuerto |
| `DELETE` | `/airports/:iata` | Elimina de MongoDB, Redis GEO y Redis Popularidad |

### Consultas especiales

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET` | `/airports/nearby?lat=&lng=&radius=` | Aeropuertos cercanos (Redis `GEOSEARCH`) |
| `GET` | `/airports/popular?limit=10` | Top más visitados (Redis `ZRANGE REV WITHSCORES`) |
| `GET` | `/health` | Estado del servicio |

### Ejemplo de body para POST

```json
{
  "iata_faa": "EZE",
  "icao": "SAEZ",
  "name": "Aeropuerto Ministro Pistarini",
  "city": "Buenos Aires, Argentina",
  "lat": -34.8222,
  "lng": -58.5358,
  "alt": 67,
  "tz": "America/Argentina/Buenos_Aires"
}
```

---

## 🗺 Frontend Leaflet

- **Mapa mundial** con tiles de OpenStreetMap (filtro oscuro aplicado por CSS).
- **MarkerCluster** agrupa los 2469 aeropuertos según el nivel de zoom.
- **Sidebar izquierdo** con lista completa y buscador por IATA, ICAO, ciudad o nombre.
- **Panel derecho** con:
  - 🗺 **Detalle**: muestra IATA, ICAO, altitud, coordenadas y zona horaria. Esto se dispara al clickear un marker o un item de la lista, y cuenta como visita en Redis Popularidad.
  - 🌍 **Cercanos**: formulario con lat/lng/radius para buscar usando `GEORADIUS`. Hacé clic en el mapa para capturar coordenadas automáticamente. Dibuja un círculo de búsqueda.
  - 🏆 **Populares**: ranking en vivo de aeropuertos más visitados (Redis ZSET).
  - ➕ **Agregar**: formulario para crear un nuevo aeropuerto. También captura coordenadas al hacer clic en el mapa.
  - ✏ **Editar / 🗑 Eliminar**: disponible desde el detalle de cada aeropuerto.

---

## 🔧 Verificación Manual en Redis

### Redis GEO
```bash
docker exec -it redis-geo redis-cli

# Cantidad de aeropuertos cargados
ZCARD airports-geo

# Buscar cercanos a Buenos Aires en 500km
GEOSEARCH airports-geo FROMLONLAT -58.4156 -34.5592 BYRADIUS 500 km ASC

# Ver coordenadas de un aeropuerto específico
GEOPOS airports-geo EZE
```

### Redis Popularidad
```bash
docker exec -it redis-pop redis-cli

# Top 10 más visitados
ZRANGE airport_popularity 0 9 REV WITHSCORES

# Ver TTL del set (en segundos)
TTL airport_popularity

# Cantidad de aeropuertos con visitas
ZCARD airport_popularity
```

---

## 🏗 Arquitectura

```
                ┌──────────────┐
                │   Browser    │
                │ localhost:8080│
                └──────┬───────┘
                       │
                ┌──────▼───────┐
                │   Frontend   │
                │ Nginx + HTML │
                │   + Leaflet  │
                └──────┬───────┘
                       │ HTTP
                ┌──────▼───────┐
                │   Backend    │
                │  Node.js +   │
                │   Express    │
                └──┬───┬───┬───┘
                   │   │   │
        ┌──────────┘   │   └──────────┐
        ▼              ▼              ▼
  ┌──────────┐  ┌──────────┐  ┌──────────┐
  │ MongoDB  │  │Redis GEO │  │Redis Pop │
  │  :27017  │  │  :6379   │  │  :6380   │
  │          │  │GEOADD/   │  │ZINCRBY/  │
  │ airports │  │GEOSEARCH │  │ZRANGE    │
  └──────────┘  └──────────┘  └──────────┘
```

---

## 📝 Cumplimiento de la Consigna

| Requisito | Implementación |
|-----------|----------------|
| MongoDB con collection `airports` | ✅ Importado vía `mongoimport` |
| Redis GEO con `GEOADD airports-geo lng lat IATA` | ✅ Script de carga inicial |
| Redis Popularidad con `ZINCRBY` | ✅ En cada `GET /airports/:iata` |
| TTL 86400s en popularidad | ✅ Se renueva en cada acceso |
| `POST /airports` → MongoDB + Redis GEO | ✅ |
| `GET /airports` | ✅ |
| `GET /airports/:iata` + popularidad | ✅ |
| `PUT /airports/:iata` | ✅ Actualiza GEO si cambian coords |
| `DELETE /airports/:iata` → 3 lugares | ✅ |
| `GET /airports/nearby` con `GEORADIUS` | ✅ Usa `GEOSEARCH` (Redis 6.2+) con fallback |
| `GET /airports/popular` con `ZREVRANGE` | ✅ Usa `ZRANGE REV WITHSCORES` |
| Frontend Leaflet + MarkerCluster | ✅ |
| Click en marker dispara `GET /:iata` (visita) | ✅ |
| Datos reales del aeropuerto al clickear | ✅ Panel lateral (mejor UX que popup) |
| Docker Compose con los 5 servicios | ✅ Con healthchecks |

---

## 🛑 Comandos útiles

```bash
# Detener todo
docker-compose down

# Detener y borrar volúmenes (resetea datos)
docker-compose down -v

# Ver logs del backend
docker-compose logs -f backend

# Reiniciar solo el backend
docker-compose up --build backend

# Reiniciar solo el frontend
docker-compose up --build frontend

# Entrar al contenedor de MongoDB
docker exec -it mongo-airports mongosh

# Dentro de mongosh
use airport_db
db.airports.countDocuments()
db.airports.findOne({ iata_faa: "EZE" })
```

---

## 👤 Autor

**Práctica #6** — Bases de Datos NoSQL
Licenciatura en Sistemas de Información