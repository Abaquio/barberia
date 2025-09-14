import "dotenv/config"

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE) {
  console.error("❌ Faltan env SUPABASE_URL o SUPABASE_SERVICE_ROLE")
  process.exit(1)
} else {
  console.log("✅ Env OK:", process.env.SUPABASE_URL, `key_len=${process.env.SUPABASE_SERVICE_ROLE.length}`)
}

import express from "express"
import cors from "cors"
import catalogoRoutes from "./routes/catalogo.js"
import reservasRoutes from "./routes/reservas.js"
import barberosRoutes from "./routes/barberos.js"
import serviciosRoutes from "./routes/servicios.js"
import barberoServicioRoutes from "./routes/barbero-servicio.js"
import authRoutes, { requireAuth, requireRole } from "./routes/auth.js"

const app = express()

// --- CORS (incluye preflight OPTIONS) ---
const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true) // curl/postman
    if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true)
    return cb(new Error("CORS: origin no permitido"))
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204,
}))
app.options("*", cors())

app.use(express.json())

app.get("/health", (_req, res) => res.json({ ok: true }))

// 🔐 Auth
app.use("/auth", authRoutes)

// Rutas públicas
app.use("/catalogo", catalogoRoutes)
app.use("/reservas", reservasRoutes)

// 🔒 Rutas protegidas (Admin rol 100)
app.use("/barberos", requireAuth, requireRole(100), barberosRoutes)
app.use("/servicios", requireAuth, requireRole(100), serviciosRoutes)
app.use("/barbero-servicio", requireAuth, requireRole(100), barberoServicioRoutes)

const PORT = process.env.PORT || 4000
app.listen(PORT, () => console.log(`✅ API listening on http://localhost:${PORT}`))

import { supabaseAdmin } from "./lib/supabase.js"
;(async () => {
  const { error } = await supabaseAdmin.from("barbero").select("id").limit(1)
  if (error) console.error("Ping Supabase falló:", error.message)
  else console.log("✅ Ping Supabase OK")
})()