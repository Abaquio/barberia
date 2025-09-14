import { Router } from "express"
import { z } from "zod"
import { supabaseAdmin } from "../lib/supabase.js"

const router = Router()

const LinkInput = z.object({
  barbero_id: z.number().int().positive(),
  servicio_id: z.number().int().positive(),
  precio: z.number().nonnegative().nullable().optional(),                 // opcional (usa precio_base si null)
  duracion_min_override: z.number().int().positive().nullable().optional() // opcional (usa duracion del servicio si null)
})

/**
 * POST /barbero-servicio
 * Crea (o actualiza) la relación N:M entre un barbero y un servicio.
 * Requiere CONSTRAINT única (barbero_id, servicio_id) para que el upsert funcione perfecto.
 * (Si aún no la tienes:  CREATE UNIQUE INDEX IF NOT EXISTS uniq_bs ON barbero_servicio(barbero_id, servicio_id);)
 */
router.post("/", async (req, res) => {
  try {
    const parsed = LinkInput.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() })
    }
    const payload = {
      barbero_id: parsed.data.barbero_id,
      servicio_id: parsed.data.servicio_id,
      precio: parsed.data.precio ?? null,
      duracion_min_override: parsed.data.duracion_min_override ?? null
    }

    const { data, error } = await supabaseAdmin
      .from("barbero_servicio")
      .upsert(payload, { onConflict: "barbero_id,servicio_id" }) // inserta o actualiza
      .select("*")
      .single()

    if (error) {
      console.error("UPSERT barbero_servicio error:", error)
      return res.status(500).json({ error: error.message, code: error.code, details: error.details, hint: error.hint })
    }
    res.status(201).json(data)
  } catch (e) {
    console.error("POST /barbero-servicio exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

/**
 * DELETE /barbero-servicio?barbero_id=..&servicio_id=..
 * Desvincula el servicio del barbero.
 */
router.delete("/", async (req, res) => {
  try {
    const barbero_id = Number(req.query.barbero_id)
    const servicio_id = Number(req.query.servicio_id)
    if (!Number.isInteger(barbero_id) || !Number.isInteger(servicio_id)) {
      return res.status(400).json({ error: "barbero_id y servicio_id requeridos como query" })
    }
    const { error } = await supabaseAdmin
      .from("barbero_servicio")
      .delete()
      .match({ barbero_id, servicio_id })

    if (error) {
      console.error("DELETE barbero_servicio error:", error)
      return res.status(500).json({ error: error.message })
    }
    res.status(204).send()
  } catch (e) {
    console.error("DELETE /barbero-servicio exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

export default router
