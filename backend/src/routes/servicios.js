import { Router } from "express"
import { z } from "zod"
import { supabaseAdmin } from "../lib/supabase.js"

const router = Router()

const ImageSchema = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .refine((s) => {
    if (!s) return true
    if (/^https?:\/\/.+/i.test(s)) return true
    if (/^\/[^ ]+$/i.test(s)) return true
    if (/^[\w,\-\/]+\.(png|jpg|jpeg|webp|gif)$/i.test(s)) return true
    return false
  }, { message: "image debe ser URL http(s), ruta /relativa o nombre de archivo de imagen" })

const toNumberOrUndefined = z.preprocess(
  (v) => {
    if (v === null || v === undefined || v === "") return undefined
    const n = Number(v)
    return Number.isFinite(n) ? n : NaN
  },
  z.number().finite().nonnegative().optional()
)

const ServiceInput = z.object({
  nombre: z.string().min(1, "nombre requerido"),
  descripcion: z.string().optional().default(""),
  duracion_min: toNumberOrUndefined,
  precio_base: toNumberOrUndefined,
  image: ImageSchema,
  activo: z.boolean().optional().default(true),
  // 👇 nuevo: permitir que el front envíe el barbero en el mismo POST
  barber_id: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
    z.number().int().positive().optional()
  ),
})

const normalizeService = (s) => ({
  nombre: (s.nombre ?? "").trim(),
  descripcion: (s.descripcion ?? "").trim(),
  duracion_min: s.duracion_min ?? null,
  precio_base: s.precio_base ?? null,
  image: (s.image ?? "").trim() || null,
  activo: s.activo ?? true,
})

router.post("/", async (req, res) => {
  try {
    const parsed = ServiceInput.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() })
    }

    const { barber_id, ...rest } = parsed.data
    const payload = normalizeService(rest)

    // 1) Crea el servicio
    const { data: servicio, error: errIns } = await supabaseAdmin
      .from("servicio")
      .insert(payload)
      .select("*")
      .single()

    if (errIns) {
      console.error("INSERT servicio error:", errIns)
      return res.status(500).json({ error: errIns.message, code: errIns.code, details: errIns.details, hint: errIns.hint })
    }

    // 2) Si vino barber_id, crea/actualiza vínculo en barbero_servicio
    if (barber_id) {
      const link = { barbero_id: barber_id, servicio_id: servicio.id }
      const { error: errLink } = await supabaseAdmin
        .from("barbero_servicio")
        .upsert(link, { onConflict: "barbero_id,servicio_id" })

      if (errLink) {
        console.error("UPSERT barbero_servicio error:", errLink)
        // no retornamos 500: devolvemos el servicio creado y avisamos que no se pudo vincular
        return res.status(201).json({ ...servicio, _link_warning: "Servicio creado, pero no se pudo vincular al barbero." })
      }
    }

    return res.status(201).json(servicio)
  } catch (e) {
    console.error("POST /servicios exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

router.put("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido" })

    const parsed = ServiceInput.partial().safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() })
    }

    const { barber_id, ...rest } = parsed.data
    const payload = normalizeService(rest)

    const { data: servicio, error } = await supabaseAdmin
      .from("servicio")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single()

    if (error) {
      console.error("UPDATE servicio error:", error)
      return res.status(500).json({ error: error.message, code: error.code, details: error.details, hint: error.hint })
    }

    // Si mandaron barber_id en el PUT, también upsert del vínculo
    if (barber_id) {
      const link = { barbero_id: barber_id, servicio_id: servicio.id }
      const { error: errLink } = await supabaseAdmin
        .from("barbero_servicio")
        .upsert(link, { onConflict: "barbero_id,servicio_id" })
      if (errLink) console.error("UPSERT barbero_servicio (PUT) error:", errLink)
    }

    res.json(servicio)
  } catch (e) {
    console.error("PUT /servicios/:id exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

router.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido" })

    const { error } = await supabaseAdmin.from("servicio").delete().eq("id", id)
    if (error) {
      console.error("DELETE servicio error:", error)
      return res.status(500).json({ error: error.message, code: error.code, details: error.details, hint: error.hint })
    }
    res.status(204).send()
  } catch (e) {
    console.error("DELETE /servicios/:id exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

export default router
