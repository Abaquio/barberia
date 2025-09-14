import { Router } from "express"
import { supabaseAdmin } from "../lib/supabase.js"

const router = Router()

// GET /catalogo/barberos
router.get("/barberos", async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("barbero")
      .select("*")
      .order("nombre_artistico", { ascending: true })

    if (error) return res.status(500).json({ error: error.message })
    res.json(data ?? [])
  } catch (e) {
    res.status(500).json({ error: String(e) })
  }
})

// GET /catalogo/servicios
router.get("/servicios", async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("servicio")
      .select("*")
      .eq("activo", true)
      .order("duracion_min")

    if (error) return res.status(500).json({ error: error.message })
    res.json(data ?? [])
  } catch (e) {
    res.status(500).json({ error: String(e) })
  }
})

// (Opcional) GET /catalogo/barbero-servicio
router.get("/barbero-servicio", async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("barbero_servicio")
      .select("barbero_id, servicio_id, precio, duracion_min_override")

    if (error) return res.status(500).json({ error: error.message })
    res.json(data ?? [])
  } catch (e) {
    res.status(500).json({ error: String(e) })
  }
})

export default router
