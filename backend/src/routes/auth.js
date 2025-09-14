// backend/src/routes/auth.js
import { Router } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { supabaseAdmin } from "../lib/supabase.js";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

// POST /auth/login  { email, password }
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ ok:false, error:"missing_fields" });

    const { data: user, error: uErr } = await supabaseAdmin
      .from("usuario")
      .select("id, email, password_hash, nombre")
      .eq("email", email)
      .maybeSingle();
    if (uErr) throw uErr;
    if (!user) return res.status(401).json({ ok:false, error:"invalid_credentials" });

    const ok = await bcrypt.compare(password, user.password_hash || "");
    if (!ok) return res.status(401).json({ ok:false, error:"invalid_credentials" });

    const { data: rolesRows, error: rErr } = await supabaseAdmin
      .from("usuario_rol")
      .select("rol_id")
      .eq("usuario_id", user.id);
    if (rErr) throw rErr;

    const roles = (rolesRows || []).map(r => r.rol_id); // ej. [100, 200]

    const token = jwt.sign({ sub:user.id, email:user.email, roles }, JWT_SECRET, { expiresIn:"8h" });

    res.json({ ok:true, token, user:{ id:user.id, email:user.email, nombre:user.nombre, roles } });
  } catch (e) {
    console.error("auth/login", e);
    res.status(500).json({ ok:false, error:"server_error" });
  }
});

// Middlewares reutilizables
export function requireAuth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ ok:false, error:"no_token" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ ok:false, error:"invalid_token" });
  }
}
export function requireRole(roleId) {
  return (req, res, next) => {
    const roles = req.user?.roles || [];
    if (!roles.includes(roleId)) return res.status(403).json({ ok:false, error:"forbidden" });
    next();
  };
}

export default router;
