import { Router } from 'express'
import { z } from 'zod'
import { supabaseAdmin } from '../lib/supabase.js'

const router = Router()

const ReservaInput = z.object({
  cliente: z.object({
    nombre: z.string().min(1),
    apellido: z.string().min(1),
    email: z.string().email(),
    telefono: z.string().min(8)
  }),
  barbero_id: z.number().int().positive(),
  servicio_id: z.number().int().positive(),
  sucursal_id: z.number().int().positive(),
  starts_at: z.string().datetime(), // ISO
  source: z.enum(['web','whatsapp','phone','walk_in']).default('web'),
  notes: z.string().nullable().optional()
})

// POST /reservas
router.post('/', async (req, res) => {
  const parse = ReservaInput.safeParse(req.body)
  if (!parse.success) {
    return res.status(400).json({ error: 'Payload inválido', details: parse.error.flatten() })
  }
  const { cliente, barbero_id, servicio_id, sucursal_id, starts_at, source, notes } = parse.data

  // Llama a la función RPC que creamos antes (fn_create_reserva)
  const { data, error } = await supabaseAdmin.rpc('fn_create_reserva', {
    p_cliente_nombre: cliente.nombre,
    p_cliente_apellido: cliente.apellido,
    p_cliente_email: cliente.email,
    p_cliente_telefono: cliente.telefono,
    p_barbero_id: barbero_id,
    p_servicio_id: servicio_id,
    p_sucursal_id: sucursal_id,
    p_starts_at: starts_at,
    p_source: source,
    p_notes: notes ?? null
  })

  if (error) return res.status(400).json({ error: error.message })
  res.status(201).json(data?.[0] ?? null)
})

// GET /reservas?barbero_id=&from=&to=
router.get('/', async (req, res) => {
  const { barbero_id, from, to } = req.query
  const q = supabaseAdmin.from('reserva').select('*').order('starts_at')

  if (barbero_id) q.eq('barbero_id', Number(barbero_id))
  if (from) q.gte('starts_at', from)
  if (to) q.lte('starts_at', to)

  const { data, error } = await q
  if (error) return res.status(500).json({ error: error.message })
  res.json(data)
})

export default router
