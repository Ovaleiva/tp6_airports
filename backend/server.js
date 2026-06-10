const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const Redis = require("ioredis");

const app = express();
app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────
// CONEXIONES
// ─────────────────────────────────────────
const MONGO_URI     = process.env.MONGO_URI       || "mongodb://mongo:27017/airport_db";
const REDIS_GEO_HOST = process.env.REDIS_GEO_HOST || "redis-geo";
const REDIS_GEO_PORT = parseInt(process.env.REDIS_GEO_PORT || "6379");
const REDIS_POP_HOST = process.env.REDIS_POP_HOST || "redis-pop";
const REDIS_POP_PORT = parseInt(process.env.REDIS_POP_PORT || "6379");

const redisGeo = new Redis({ host: REDIS_GEO_HOST, port: REDIS_GEO_PORT });
const redisPop = new Redis({ host: REDIS_POP_HOST, port: REDIS_POP_PORT });

const GEO_KEY = "airports-geo";
const POP_KEY = "airport_popularity";
const POP_TTL = 86400;

// ─────────────────────────────────────────
// MODELO MONGOOSE  (estructura de data_trasport.json)
// ─────────────────────────────────────────
const airportSchema = new mongoose.Schema({
  iata_faa: { type: String, required: true, unique: true, uppercase: true },
  icao:     { type: String, default: "" },
  name:     { type: String, required: true },
  city:     { type: String, required: true },
  lat:      { type: Number, required: true },
  lng:      { type: Number, required: true },
  alt:      { type: Number, default: 0 },
  tz:       { type: String, default: "" },
});

const Airport = mongoose.model("Airport", airportSchema);

// ─────────────────────────────────────────
// RUTAS
// ─────────────────────────────────────────

// POST /airports - Crear aeropuerto
app.post("/airports", async (req, res) => {
  try {
    const { iata_faa, icao, name, city, lat, lng, alt, tz } = req.body;
    if (!iata_faa || !name || !city || lat == null || lng == null) {
      return res.status(400).json({ error: "Faltan campos obligatorios: iata_faa, name, city, lat, lng" });
    }

    const airport = new Airport({ iata_faa, icao, name, city, lat, lng, alt, tz });
    await airport.save();

    await redisGeo.geoadd(GEO_KEY, lng, lat, iata_faa.toUpperCase());

    res.status(201).json({ message: "Aeropuerto creado", airport });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "Ya existe un aeropuerto con ese código IATA" });
    }
    res.status(500).json({ error: err.message });
  }
});

// GET /airports - Listar todos
app.get("/airports", async (req, res) => {
  try {
    const airports = await Airport.find({}, "-__v").lean();
    res.json(airports);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /airports/popular - Top aeropuertos más visitados
app.get("/airports/popular", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    let results;
    try {
      results = await redisPop.zrange(POP_KEY, 0, limit - 1, "REV", "WITHSCORES");
    } catch {
      results = await redisPop.zrevrange(POP_KEY, 0, limit - 1, "WITHSCORES");
    }

    const popular = [];
    for (let i = 0; i < results.length; i += 2) {
      const iata = results[i];
      const score = parseInt(results[i + 1]);
      const airport = await Airport.findOne({ iata_faa: iata }, "-__v").lean();
      if (airport) popular.push({ ...airport, visits: score });
    }

    res.json(popular);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /airports/nearby - Búsqueda geoespacial
app.get("/airports/nearby", async (req, res) => {
  try {
    const { lat, lng, radius } = req.query;
    if (!lat || !lng || !radius) {
      return res.status(400).json({ error: "Se requieren parámetros: lat, lng, radius (km)" });
    }

    let nearbyIatas;
    try {
      nearbyIatas = await redisGeo.geosearch(
        GEO_KEY,
        "FROMLONLAT", parseFloat(lng), parseFloat(lat),
        "BYRADIUS", parseFloat(radius), "km",
        "ASC"
      );
    } catch {
      nearbyIatas = await redisGeo.georadius(
        GEO_KEY,
        parseFloat(lng), parseFloat(lat),
        parseFloat(radius), "km",
        "ASC"
      );
    }

    const airports = await Airport.find({ iata_faa: { $in: nearbyIatas } }, "-__v").lean();
    res.json({ count: airports.length, radius_km: parseFloat(radius), airports });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /airports/:iata - Obtener aeropuerto por IATA
app.get("/airports/:iata", async (req, res) => {
  try {
    const iata = req.params.iata.toUpperCase();
    const airport = await Airport.findOne({ iata_faa: iata }, "-__v").lean();

    if (!airport) {
      return res.status(404).json({ error: `Aeropuerto ${iata} no encontrado` });
    }

    await redisPop.zincrby(POP_KEY, 1, iata);
    await redisPop.expire(POP_KEY, POP_TTL);

    res.json(airport);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /airports/:iata - Actualizar aeropuerto
app.put("/airports/:iata", async (req, res) => {
  try {
    const iata = req.params.iata.toUpperCase();
    const updates = req.body;
    delete updates.iata_faa;

    const airport = await Airport.findOneAndUpdate(
      { iata_faa: iata },
      { $set: updates },
      { new: true, runValidators: true }
    ).lean();

    if (!airport) {
      return res.status(404).json({ error: `Aeropuerto ${iata} no encontrado` });
    }

    if (updates.lat != null || updates.lng != null) {
      const lat = updates.lat ?? airport.lat;
      const lng = updates.lng ?? airport.lng;
      await redisGeo.geoadd(GEO_KEY, lng, lat, iata);
    }

    res.json({ message: "Aeropuerto actualizado", airport });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /airports/:iata - Eliminar aeropuerto
app.delete("/airports/:iata", async (req, res) => {
  try {
    const iata = req.params.iata.toUpperCase();
    const airport = await Airport.findOneAndDelete({ iata_faa: iata });

    if (!airport) {
      return res.status(404).json({ error: `Aeropuerto ${iata} no encontrado` });
    }

    await redisGeo.zrem(GEO_KEY, iata);
    await redisPop.zrem(POP_KEY, iata);

    res.json({ message: `Aeropuerto ${iata} eliminado correctamente` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ─────────────────────────────────────────
// ARRANQUE
// ─────────────────────────────────────────
async function start() {
  let retries = 10;
  while (retries > 0) {
    try {
      await mongoose.connect(MONGO_URI);
      console.log("✅  Conectado a MongoDB.");
      break;
    } catch (err) {
      retries--;
      console.log(`⏳  Esperando MongoDB... (${retries} intentos restantes)`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  if (mongoose.connection.readyState !== 1) {
    console.error("❌ No se pudo conectar a MongoDB. Abortando.");
    process.exit(1);
  }

  await new Promise((r) => setTimeout(r, 2000));

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`🚀  API escuchando en http://localhost:${PORT}`);
  });
}

start();