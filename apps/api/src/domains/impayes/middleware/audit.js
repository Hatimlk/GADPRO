import { AsyncLocalStorage } from 'node:async_hooks';
import { query } from '../config/db.js';

const requestStorage = new AsyncLocalStorage();

export function requestAuditDetails(req, details = {}) {
  if (!req) return details;
  return {
    ...details,
    ip: req.ip || details.ip || req.socket?.remoteAddress || 'unknown',
    user_agent: req.get?.('user-agent') || 'unknown',
    method: req.method || null,
    route: (req.originalUrl || req.url || '').split('?')[0] || null,
    session_id: req.sessionId || req.user?.sid || details.session_id || null,
  };
}

export function auditContextMiddleware(req, _res, next) {
  requestStorage.run(req, next);
}

export async function logAudit(utilisateurId, dossierId, actionType, details = {}, req = null) {
  try {
    const enrichedDetails = requestAuditDetails(req || requestStorage.getStore(), details);
    await query(
      `INSERT INTO audit_logs (utilisateur_id, dossier_id, action_type, details_json, date_action)
       VALUES ($1, $2, $3, $4, NOW())`,
      [utilisateurId, dossierId, actionType, JSON.stringify(enrichedDetails)]
    );
  } catch (err) {
    console.error('Erreur audit log:', err);
  }
}
