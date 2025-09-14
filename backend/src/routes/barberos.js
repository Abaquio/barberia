import { Router } from "express"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { supabaseAdmin } from "../lib/supabase.js"

const router = Router()

// Acepta URL http(s), ruta /relativa o nombreArchivo.png
const FotoSchema = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .refine(
    (s) => {
      if (!s) return true
      if (/^https?:\/\/.+/i.test(s)) return true
      if (/^\/[^ ]+$/i.test(s)) return true
      if (/^[\w,\-\/]+\.(png|jpg|jpeg|webp|gif)$/i.test(s)) return true
      return false
    },
    { message: "foto_url debe ser URL http(s), ruta /relativa o nombre de archivo con extensión de imagen" }
  )

// Si tu tabla tiene CHECK (junior|mid|senior|master), conviene validar:
const NivelEnum = z.enum(["junior", "mid", "senior", "master"]).or(z.string().min(1))

const BarberInput = z.object({
  nombre_artistico: z.string().min(1, "nombre_artistico requerido"),
  nivel: NivelEnum, // "junior" | "mid" | "senior" | "master"
  bio: z.string().optional().default(""),
  telefono: z.string().optional().or(z.literal("")).default(""),
  email: z.string().email().optional().or(z.literal("")).default(""),
  foto_url: FotoSchema,
})

// password opcional; si llega "", se convierte a undefined (no valida min)
const PasswordOptional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().min(6, "password mínimo 6")
).optional()

// Para CREATE aceptamos además password y rol_id (opcionales)
const BarberCreateInput = BarberInput.extend({
  password: PasswordOptional,
  rol_id: z.number().int().optional(), // por defecto 200 (Estilista)
})

const normalizeBarber = (b) => ({
  nombre_artistico: (b.nombre_artistico ?? "").trim(),
  nivel: String(b.nivel ?? "").trim().toLowerCase(), // normaliza a minúsculas
  bio: (b.bio ?? "").trim(),
  telefono: (b.telefono ?? "").trim() || null,
  email: (b.email ?? "").trim() || null,        // vacío → null
  foto_url: (b.foto_url ?? "").trim() || null,  // vacío → null
})

// --- helpers usuario ---
async function upsertUsuarioYRol({ email, password, nombre, telefono, barber_id, rol_id = 200 }) {
  // ¿existe usuario por email?
  const { data: found, error: selErr } = await supabaseAdmin
    .from("usuario")
    .select("id")
    .eq("email", email)
    .limit(1)

  if (selErr) throw selErr

  let usuario_id
  const password_hash = password ? await bcrypt.hash(String(password), 10) : null

  if (found && found.length) {
    // Actualiza barber_id y opcionalmente password
    const updPayload = { barber_id }
    if (password_hash) updPayload.password_hash = password_hash
    if (nombre) updPayload.nombre = nombre
    if (telefono) updPayload.telefono = telefono

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("usuario")
      .update(updPayload)
      .eq("id", found[0].id)
      .select("id")
      .single()
    if (updErr) throw updErr
    usuario_id = updated.id
  } else {
    // Crea usuario con barber_id
    const { data: created, error: insErr } = await supabaseAdmin
      .from("usuario")
      .insert({
        email,
        password_hash,
        nombre: nombre || null,
        telefono: telefono || null,
        barber_id, // 🔗 clave para ON DELETE CASCADE
      })
      .select("id")
      .single()
    if (insErr) throw insErr
    usuario_id = created.id
  }

  // Asegura rol (tabla usuario_rol)
  const { error: roleErr } = await supabaseAdmin
    .from("usuario_rol")
    .upsert({ usuario_id, rol_id }, { onConflict: "usuario_id,rol_id" })
  if (roleErr) throw roleErr

  return usuario_id
}

// ----------------- CREATE -----------------
router.post("/", async (req, res) => {
  try {
    // Blindaje: si password llega "", elimínalo antes de validar
    if (typeof req.body?.password === "string" && req.body.password.trim() === "") {
      delete req.body.password
    }

    const parsed = BarberCreateInput.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() })
    }

    const { password, rol_id } = parsed.data
    const payloadBarbero = normalizeBarber(parsed.data)

    // 1) Crear barbero primero (sin usuario_id)
    const { data: newBarber, error: insBarbErr } = await supabaseAdmin
      .from("barbero")
      .insert(payloadBarbero)
      .select("*")
      .single()

    if (insBarbErr) {
      console.error("INSERT barbero error:", insBarbErr)
      return res.status(500).json({ error: insBarbErr.message, code: insBarbErr.code, details: insBarbErr.details, hint: insBarbErr.hint })
    }

    let usuario_id = null

    // 2) Si viene email + password ⇒ crear/actualizar usuario con barber_id=newBarber.id
    if (payloadBarbero.email && password) {
      try {
        usuario_id = await upsertUsuarioYRol({
          email: payloadBarbero.email,
          password,
          nombre: payloadBarbero.nombre_artistico,
          telefono: payloadBarbero.telefono || undefined,
          barber_id: newBarber.id,     // 🔗 clave para CASCADE
          rol_id: rol_id ?? 200,
        })
      } catch (e) {
        console.error("upsertUsuarioYRol error:", e)
        // Nota: el barbero ya existe; devolvemos warning
        return res.status(201).json({
          ...newBarber,
          _warning: "Barbero creado, pero no se pudo crear/actualizar el usuario",
          _user_error: { message: e.message, code: e.code, details: e.details },
        })
      }

      // 3) Actualizar barbero con usuario_id (opcional, pero útil)
      const { data: updatedBarber, error: updBarbErr } = await supabaseAdmin
        .from("barbero")
        .update({ usuario_id })
        .eq("id", newBarber.id)
        .select("*")
        .single()

      if (updBarbErr) {
        console.error("UPDATE barbero.usuario_id error:", updBarbErr)
        // No frenamos la creación; devolvemos el barbero original + hint
        return res.status(201).json({
          ...newBarber,
          usuario_id,
          _warning: "Usuario creado y enlazado, pero no se pudo actualizar barbero.usuario_id",
          _barbero_update_error: { message: updBarbErr.message, code: updBarbErr.code },
        })
      }

      return res.status(201).json(updatedBarber)
    }

    // Si no hubo usuario a crear, devolvemos el barbero tal cual
    return res.status(201).json(newBarber)
  } catch (e) {
    console.error("POST /barberos exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

// ----------------- UPDATE -----------------
router.put("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido" })

    const parsed = BarberInput.partial().safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() })
    }
    const payload = normalizeBarber(parsed.data)

    const { data, error } = await supabaseAdmin
      .from("barbero")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single()

    if (error) {
      console.error("UPDATE barbero error:", error)
      return res.status(500).json({ error: error.message, code: error.code, details: error.details, hint: error.hint })
    }
    res.json(data)
  } catch (e) {
    console.error("PUT /barberos/:id exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

// ----------------- DELETE -----------------
// Si tienes FK: usuario.barber_id → barbero.id ON DELETE CASCADE,
// con borrar el barbero, Postgres borra el usuario.
// Dejo un fallback por si la FK no existe o barber_id está null.
router.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido" })

    // Fallback: borra usuario(s) por barber_id primero (no hace daño si no hay)
    await supabaseAdmin.from("usuario").delete().eq("barber_id", id)

    // Borra barbero (si hay FK con CASCADE, esto basta)
    const { error: delBarbErr } = await supabaseAdmin.from("barbero").delete().eq("id", id)
    if (delBarbErr) {
      console.error("DELETE barbero error:", delBarbErr)
      return res.status(500).json({ error: delBarbErr.message, code: delBarbErr.code, details: delBarbErr.details })
    }

    return res.status(204).send()
  } catch (e) {
    console.error("DELETE /barberos/:id exception:", e)
    res.status(500).json({ error: String(e) })
  }
})

export default router