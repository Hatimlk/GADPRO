import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const centralQuery = vi.fn();
const connect = vi.fn();
vi.mock('../src/db.js', () => ({ centralQuery, centralPool: { connect } }));

const { default: authRoutes } = await import('../src/routes/auth.js');
const { requireCsrf } = await import('../src/middleware/auth.js');
const { signAccess, signRefresh } = await import('../src/security.js');

const user = {
  id: 'account-1', name: 'Camille', email: 'camille@example.test', active: true, platform_admin: false,
  session_version: 1, revoked_at: null, expires_at: new Date(Date.now() + 60000),
};

function testApp() {
  const app = express();
  app.use(express.json(), cookieParser(), requireCsrf, authRoutes);
  app.use((_error, _req, res, _next) => res.status(500).json({ error: 'Indisponible' }));
  return request(app);
}

function authenticated(req) {
  return req.set('Cookie', ['gadimat_csrf=fixture', `gadimat_access=${signAccess(user, 'session-1')}`]);
}

describe('session centrale et mot de passe', () => {
  const oldHash = bcrypt.hashSync('ancien', 4);
  beforeEach(() => vi.resetAllMocks());

  it('distingue un incident de session ou de lecture des accès d’une session expirée', async () => {
    centralQuery.mockRejectedValueOnce(new Error('PostgreSQL indisponible'));
    await authenticated(testApp().get('/me')).expect(500);
    centralQuery.mockResolvedValueOnce({ rows: [user] }).mockRejectedValueOnce(new Error('Accès indisponibles'));
    await authenticated(testApp().get('/me')).expect(500);
    await testApp().get('/me').expect(401);
  });

  it('annule la rotation si la lecture des accès échoue', async () => {
    const tx = vi.fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [user] })
      .mockRejectedValueOnce(new Error('Accès indisponibles'));
    const release = vi.fn();
    connect.mockResolvedValueOnce({ query: tx, release });
    const response = await testApp().post('/refresh').set('X-CSRF-Token', 'fixture')
      .set('Cookie', ['gadimat_csrf=fixture', `gadimat_refresh=${signRefresh(user.id, 'session-1')}`]).expect(500);
    expect(tx).toHaveBeenLastCalledWith('ROLLBACK');
    expect(release).toHaveBeenCalledOnce();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('exige une session, un jeton CSRF et le mot de passe actuel', async () => {
    const body = { currentPassword: 'incorrect', newPassword: 'nouveau-different' };
    await testApp().post('/password').set('X-CSRF-Token', 'fixture').set('Cookie', 'gadimat_csrf=fixture').send(body).expect(401);
    await authenticated(testApp().post('/password')).send(body).expect(403);
    centralQuery.mockResolvedValueOnce({ rows: [user] }).mockResolvedValueOnce({ rows: [{ password_hash: oldHash }] });
    await authenticated(testApp().post('/password')).set('X-CSRF-Token', 'fixture').send(body).expect(400);
    expect(centralQuery).toHaveBeenCalledTimes(2);
  });

  it('met à jour le compte authentifié en conservant sa session courante', async () => {
    centralQuery.mockResolvedValueOnce({ rows: [user] }).mockResolvedValueOnce({ rows: [{ password_hash: oldHash }] }).mockResolvedValueOnce({ rowCount: 1 });
    await authenticated(testApp().post('/password')).set('X-CSRF-Token', 'fixture')
      .send({ currentPassword: 'ancien', newPassword: 'nouveau-different', userId: 'autre-compte' }).expect(204);
    const updatedHash = centralQuery.mock.lastCall[1][1];
    expect(await bcrypt.compare('nouveau-different', updatedHash)).toBe(true);
    expect(centralQuery).toHaveBeenLastCalledWith(
      expect.stringContaining("SELECT id,'password_changed'"),
      [user.id, updatedHash, oldHash, 'session-1', expect.any(String)],
    );
  });
});
