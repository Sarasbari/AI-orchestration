import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { queryOne, query } from '../models/db';
import { createApiError } from '../middleware/error.middleware';
import { logger } from '../utils/logger';
import type { User, AuthTokenResponse } from '@ai-orchestration/shared';

// ==========================================
// Config
// ==========================================

function requiredSecret(name: 'JWT_SECRET' | 'JWT_REFRESH_SECRET'): string {
  const value = process.env[name];
  if (value) return value;
  if (process.env.NODE_ENV === 'test') return `test-only-${name}`;
  throw new Error(`${name} must be configured`);
}
const JWT_SECRET = requiredSecret('JWT_SECRET');
const JWT_REFRESH_SECRET = requiredSecret('JWT_REFRESH_SECRET');
const ACCESS_EXPIRY = process.env.JWT_ACCESS_EXPIRY || '15m';
const REFRESH_EXPIRY = process.env.JWT_REFRESH_EXPIRY || '7d';
const SALT_ROUNDS = 12;

// ==========================================
// Token Generation
// ==========================================

function generateAccessToken(userId: string, email: string): string {
  return jwt.sign(
    { userId, email },
    JWT_SECRET,
    { expiresIn: ACCESS_EXPIRY as jwt.SignOptions['expiresIn'] },
  );
}

function generateRefreshToken(): string {
  return crypto.randomBytes(40).toString('hex');
}

async function storeRefreshToken(userId: string, rawToken: string): Promise<void> {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Calculate expiry (parse JWT_REFRESH_EXPIRY like "7d")
  const daysMatch = REFRESH_EXPIRY.match(/^(\d+)d$/);
  const days = daysMatch ? parseInt(daysMatch[1], 10) : 7;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt.toISOString()],
  );
}

async function consumeRefreshToken(rawToken: string): Promise<{ userId: string } | null> {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const row = await queryOne<{ user_id: string }>(
    `UPDATE refresh_tokens SET revoked = TRUE
     WHERE token_hash = $1 AND revoked = FALSE AND expires_at > NOW()
     RETURNING user_id`,
    [tokenHash],
  );

  if (!row) return null;
  return { userId: row.user_id };
}

async function revokeAllUserTokens(userId: string): Promise<void> {
  await query(
    `UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1`,
    [userId],
  );
}

// ==========================================
// Auth Operations
// ==========================================

export async function registerUser(
  email: string,
  password: string,
): Promise<AuthTokenResponse> {
  // Check existing user
  const existing = await queryOne<User>(
    'SELECT id FROM users WHERE email = $1',
    [email],
  );

  if (existing) {
    throw createApiError('Email already registered', 409);
  }

  // Validate password strength
  if (password.length < 8) {
    throw createApiError('Password must be at least 8 characters', 400);
  }

  // Hash password and create user
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  const user = await queryOne<User>(
    `INSERT INTO users (email, password_hash)
     VALUES ($1, $2)
     RETURNING id, email, created_at`,
    [email, passwordHash],
  );

  if (!user) {
    throw createApiError('Failed to create user', 500);
  }

  // Generate tokens
  const accessToken = generateAccessToken(user.id, user.email);
  const refreshToken = generateRefreshToken();
  await storeRefreshToken(user.id, refreshToken);

  logger.info(`User registered: ${user.email}`);

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, email: user.email },
  };
}

export async function loginUser(
  email: string,
  password: string,
): Promise<AuthTokenResponse> {
  const user = await queryOne<User>(
    'SELECT id, email, password_hash FROM users WHERE email = $1',
    [email],
  );

  if (!user) {
    // Keep unknown-account and wrong-password response timing comparable.
    await bcrypt.compare(password, '$2a$12$C6UzMDM.H6dfI/f/IKcEe.7qkgKqOT5SChTMyP4aqHeHOJ9m3lJ9m');
    throw createApiError('Invalid email or password', 401);
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    throw createApiError('Invalid email or password', 401);
  }

  // Generate tokens
  const accessToken = generateAccessToken(user.id, user.email);
  const refreshToken = generateRefreshToken();
  await storeRefreshToken(user.id, refreshToken);

  logger.info(`User logged in: ${user.email}`);

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, email: user.email },
  };
}

export async function refreshAccessToken(
  rawRefreshToken: string,
): Promise<AuthTokenResponse> {
  // Verify the refresh token
  const tokenData = await consumeRefreshToken(rawRefreshToken);
  if (!tokenData) {
    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
    const reused = await queryOne<{ user_id: string }>('SELECT user_id FROM refresh_tokens WHERE token_hash = $1 AND revoked = TRUE', [tokenHash]);
    if (reused) await revokeAllUserTokens(reused.user_id);
    throw createApiError('Invalid or expired refresh token', 401);
  }

  // Get user
  const user = await queryOne<User>(
    'SELECT id, email FROM users WHERE id = $1',
    [tokenData.userId],
  );

  if (!user) {
    throw createApiError('User not found', 404);
  }

  // Issue new token pair
  const accessToken = generateAccessToken(user.id, user.email);
  const newRefreshToken = generateRefreshToken();
  await storeRefreshToken(user.id, newRefreshToken);

  logger.info(`Token refreshed for: ${user.email}`);

  return {
    accessToken,
    refreshToken: newRefreshToken,
    user: { id: user.id, email: user.email },
  };
}

export { revokeAllUserTokens };
