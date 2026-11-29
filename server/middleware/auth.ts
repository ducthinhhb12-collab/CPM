import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { tenantContextStorage } from '../../prisma/middleware/tenantIsolation';

export interface JwtClaims {
  userId: string;
  tenantId?: string;
  role: 'landlord' | 'tenant';
  email?: string;
  iat: number;
  exp: number;
}

export interface AuthRequest extends Request {
  userId?: string;
  tenantId?: string;
  role?: 'landlord' | 'tenant';
  context?: {
    tenantId?: string;
    userId?: string;
    role?: 'landlord' | 'tenant';
  };
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = 4 - (input.length % 4 || 4);
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad === 4 ? 0 : pad);
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET environment variable must be set in production');
    }
    return 'angia-dev-jwt-secret-change-in-production';
  }
  return secret;
}

/**
 * Signs a standard RFC 7519 HS256 JWT containing immutable role and tenantId.
 */
export function signJwt(
  payload: Omit<JwtClaims, 'iat' | 'exp'>,
  expiresInSeconds: number = 60 * 60 * 24 * 7,
  secretOverride?: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: nowSec,
      exp: nowSec + expiresInSeconds,
    })
  );
  const secret = secretOverride ?? getJwtSecret();
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}

/**
 * Verifies an HS256 JWT signature (constant-time) and expiration claim.
 */
export function verifyJwt(token: string, secretOverride?: string): JwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, bodyB64, sigB64] = parts;
  const secret = secretOverride ?? getJwtSecret();
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${headerB64}.${bodyB64}`).digest()
  );

  const actualBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const claims = JSON.parse(base64UrlDecode(bodyB64)) as JwtClaims;
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    throw new Error('JWT expired');
  }
  if (!claims.userId || (claims.role !== 'landlord' && claims.role !== 'tenant')) {
    throw new Error('Invalid JWT claims');
  }
  return claims;
}

/**
 * Express authentication middleware that extracts JWT claims and runs the remainder
 * of the request inside `tenantContextStorage` so Prisma & PostgreSQL RLS auto-scope every query.
 */
export function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const decoded = verifyJwt(token);
    req.userId = decoded.userId;
    req.tenantId = decoded.tenantId;
    req.role = decoded.role;
    req.context = {
      userId: decoded.userId,
      tenantId: decoded.tenantId,
      role: decoded.role,
    };

    tenantContextStorage.run(req.context, () => {
      next();
    });
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...roles: Array<'landlord' | 'tenant'>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.role || !roles.includes(req.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    next();
  };
}

export function requireTenantContext(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.tenantId) {
    res.status(403).json({ error: 'Missing multi-tenant isolation context (tenantId)' });
    return;
  }
  next();
}
