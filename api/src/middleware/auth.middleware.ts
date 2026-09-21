import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { createApiError } from './error.middleware';

// ==========================================
// JWT Payload Interface
// ==========================================

export interface JwtPayload {
  userId: string;
  email: string;
  iat: number;
  exp: number;
}

// Extend Express Request to include user
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

// ==========================================
// Auth Middleware
// ==========================================

const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-only-JWT_SECRET' : '');

/**
 * Verifies JWT access token from Authorization header.
 * Attaches decoded payload to req.user.
 * 
 * Usage: router.get('/protected', authenticateToken, handler)
 */
export function authenticateToken(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return next(createApiError('Authorization header required', 401));
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return next(createApiError('Authorization header must be: Bearer <token>', 401));
  }

  const token = parts[1];

  try {
    if (!JWT_SECRET) return next(createApiError('Authentication is not configured', 500));
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
    req.user = decoded;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(createApiError('Access token expired', 401));
    }
    if (err instanceof jwt.JsonWebTokenError) {
      return next(createApiError('Invalid access token', 401));
    }
    return next(createApiError('Authentication failed', 401));
  }
}
