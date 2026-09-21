import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { authenticateToken } from './auth.middleware';

function run(header?: string) {
  return new Promise<{ error?: any; user?: unknown }>(resolve => {
    const req: any = { headers: { authorization: header } };
    authenticateToken(req, {} as any, error => resolve({ error, user: req.user }));
  });
}

describe('authenticateToken', () => {
  it('rejects a missing bearer token', async () => {
    const result = await run();
    expect(result.error.statusCode).toBe(401);
  });

  it('accepts HS256 tokens and rejects another algorithm', async () => {
    const good = jwt.sign({ userId: 'u', email: 'u@example.test' }, 'test-only-JWT_SECRET', { algorithm: 'HS256' });
    expect((await run(`Bearer ${good}`)).user).toMatchObject({ userId: 'u' });
    const wrongAlgorithm = jwt.sign({ userId: 'u', email: 'u@example.test' }, 'test-only-JWT_SECRET', { algorithm: 'HS384' });
    expect((await run(`Bearer ${wrongAlgorithm}`)).error.statusCode).toBe(401);
  });
});
