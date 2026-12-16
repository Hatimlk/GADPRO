import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { centralPool, centralQuery } from '../db.js';
import { clearAuthCookies, hashToken, newCsrfToken, setAuthCookies, signAccess, signRefresh, verifyRefresh } from '../security.js';
import { authenticate } from '../middleware/auth.js';
import { config } from '../config.js';

const router = Router();
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

async function loadAccesses(userId, query) {
  const { rows } = await query(
    `SELECT ma.module_code AS module,ma.role,ma.permissions,ma.data_scope AS "dataScope",li.legacy_user_id AS "legacyUserId"
     FROM module_access ma LEFT JOIN legacy_identities li ON li.central_user_id=ma.user_id
       AND li.source=CASE WHEN ma.module_code='consommations' THEN 'cheques' ELSE ma.module_code END
     WHERE ma.user_id=$1 AND ma.active=true ORDER BY ma.module_code`, [userId]
  );
  const normalized = new Map();
  for (const access of rows) {
    const module = access.module === 'consommations' ? 'cheques' : access.module;
    if (!['cheques', 'impayes', 'logistique'].includes(module)) continue;
    if (!normalized.has(module) || access.module === module) normalized.set(module, { ...access, module });
  }
  return [...normalized.values()];
}
async function publicUser(user, query = centralQuery) {
  return { id: user.id, name: user.name, nom: user.name, email: user.email, active: user.active, platformAdmin: user.platform_admin, accesses: await loadAccesses(user.id, query) };
}
async function createSession(req, user, rotatedFrom = null, query = centralQuery) {
  const sessionId = crypto.randomUUID();
  const refresh = signRefresh(user.id, sessionId);
  await query(
    `INSERT INTO sessions(id,user_id,refresh_token_hash,user_agent,ip_address,expires_at,rotated_from)
     VALUES($1,$2,$3,$4,$5,NOW()+($6 || ' days')::interval,$7)`,
    [sessionId, user.id, hashToken(refresh), req.get('user-agent') || null, req.ip, config.refreshDays, rotatedFrom]
  );
  return [signAccess(user, sessionId), refresh, newCsrfToken()];
}

router.get('/csrf', (_req, res) => {
  const csrf = newCsrfToken();
  res.cookie('gadimat_csrf', csrf, { secure: config.secureCookies, sameSite: 'lax', path: '/', httpOnly: false });
  res.json({ csrfToken: csrf });
});

// Express 4 requires rejected promises to be forwarded to its error middleware.
const asyncRoute = (handler) => (req, res, next) => handler(req, res).catch(next);

router.post('/login', asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { rows } = await centralQuery('SELECT * FROM users WHERE email_normalized=$1', [email]);
  const user = rows[0];
  if (!user || !await bcrypt.compare(String(req.body.password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
  }
  if (!user.active) return res.status(403).json({ error: 'Ce compte est désactivé.' });
  const profile = await publicUser(user);
  await centralQuery('INSERT INTO audit_logs(user_id,event,ip_address) VALUES($1,$2,$3)', [user.id, 'login', req.ip]);
  setAuthCookies(res, ...await createSession(req, user));
  res.json({ user: profile });
}));

router.post('/refresh', asyncRoute(async (req, res) => {
  const token = req.cookies.gadimat_refresh;
  let decoded;
  try {
    decoded = verifyRefresh(token || '');
  } catch {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Session expirée.' });
  }

  const client = await centralPool.connect();
  try {
    await client.query('BEGIN');
    const consumed = await client.query(
      `UPDATE sessions SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND refresh_token_hash=$3
       AND revoked_at IS NULL AND expires_at>NOW() RETURNING id`,
      [decoded.sid, decoded.sub, hashToken(token)]
    );
    const users = consumed.rowCount
      ? await client.query('SELECT * FROM users WHERE id=$1 AND active=true', [decoded.sub])
      : null;
    const user = users?.rows[0];
    if (!user) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Session expirée.' });
    }
    const profile = await publicUser(user, client.query.bind(client));
    const cookies = await createSession(req, user, decoded.sid, client.query.bind(client));
    await client.query('COMMIT');
    setAuthCookies(res, ...cookies);
    res.json({ user: profile });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

router.post('/logout', authenticate, asyncRoute(async (req, res) => {
  await centralQuery('UPDATE sessions SET revoked_at=NOW() WHERE id=$1 AND user_id=$2', [req.sessionId, req.identity.id]);
  clearAuthCookies(res);
  res.status(204).end();
}));

router.get('/me', authenticate, asyncRoute(async (req, res) => res.json(await publicUser(req.identity))));

const limitPasswordAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
});

router.post('/password', authenticate, limitPasswordAttempts, asyncRoute(async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string'
    || newPassword.length < 12 || Buffer.byteLength(newPassword, 'utf8') > 72 || newPassword === currentPassword) {
    return res.status(400).json({ error: 'Choisissez un mot de passe différent, de 12 caractères minimum et de 72 octets maximum.' });
  }
  const { rows } = await centralQuery('SELECT password_hash FROM users WHERE id=$1 AND active=true', [req.identity.id]);
  const previousHash = rows[0]?.password_hash;
  if (!previousHash || !await bcrypt.compare(currentPassword, previousHash)) {
    return res.status(400).json({ error: 'Le mot de passe actuel est incorrect.' });
  }
  const newHash = await bcrypt.hash(newPassword, 12);
  const changed = await centralQuery(
    `WITH changed_user AS (
       UPDATE users SET password_hash=$2,updated_at=NOW() WHERE id=$1 AND password_hash=$3 AND active=true RETURNING id
     ), revoked_sessions AS (
       UPDATE sessions SET revoked_at=NOW() WHERE user_id IN (SELECT id FROM changed_user) AND id<>$4 AND revoked_at IS NULL
     )
     INSERT INTO audit_logs(user_id,event,ip_address)
     SELECT id,'password_changed',$5 FROM changed_user`,
    [req.identity.id, newHash, previousHash, req.sessionId, req.ip]
  );
  if (!changed.rowCount) return res.status(409).json({ error: 'Le compte a changé. Réessayez.' });
  res.status(204).end();
}));

export default router;
