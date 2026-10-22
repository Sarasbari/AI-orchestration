import { Router, Request, Response, NextFunction } from 'express';
import { registerUser, loginUser, refreshAccessToken } from '../services/auth.service';
import { validateBody, loginSchema, registerSchema } from '../middleware/validation.middleware';

export const authRouter = Router();

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie('refresh_token', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/refresh',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function getCookie(req: Request, name: string): string | undefined {
  return req.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(`${name}=`))?.slice(name.length + 1);
}

const attempts = new Map<string, { count: number; resetAt: number }>();
function authRateLimit(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV !== 'production') {
    return next();
  }
  const key = req.ip || 'unknown';
  const now = Date.now();
  const previous = attempts.get(key);
  const entry = !previous || previous.resetAt < now ? { count: 0, resetAt: now + 15 * 60_000 } : previous;
  entry.count += 1;
  attempts.set(key, entry);
  if (entry.count > 20) {
    res.status(429).json({ error: { message: 'Too many authentication attempts. Please try again in 15 minutes.' } });
    return;
  }
  next();
}

// ==========================================
// POST /api/auth/register
// ==========================================
authRouter.post(
  '/register',
  authRateLimit,
  validateBody(registerSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;
      const result = await registerUser(email, password);

      setRefreshCookie(res, result.refreshToken);
      res.status(201).json({
        message: 'User registered successfully',
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// POST /api/auth/login
// ==========================================
authRouter.post(
  '/login',
  authRateLimit,
  validateBody(loginSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;
      const result = await loginUser(email, password);

      setRefreshCookie(res, result.refreshToken);
      res.json({
        message: 'Login successful',
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// POST /api/auth/refresh
// ==========================================
authRouter.post(
  '/refresh',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refreshToken = getCookie(req, 'refresh_token') || req.body?.refreshToken;
      if (!refreshToken) return res.status(401).json({ error: { message: 'Refresh token required' } });
      const result = await refreshAccessToken(refreshToken);
      setRefreshCookie(res, result.refreshToken);
      res.json({
        message: 'Token refreshed successfully',
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },
);
