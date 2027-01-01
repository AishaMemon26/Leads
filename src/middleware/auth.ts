import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  DEFAULT_TENANT_ID,
  SESSION_COOKIE_NAME,
  hashSessionToken,
  parseCookies,
} from '../lib/security.ts';
import type { UserRole } from '../shared/crm-constants.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  tenantId: string;
  lastLoginAt: Date | null;
  authProvider: 'password' | 'google';
  sessionId?: number;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function verifyCsrfForCookie(req: Request): boolean {
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) return true;
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.toLowerCase() === 'taqvion-crm') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === host.split(',')[0].trim()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export async function authenticateSessionToken(rawToken: string): Promise<AuthenticatedUser | null> {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const rows = await db
    .select({
      sessionId: userSessions.id,
      userId: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      tenantId: users.tenantId,
      lastLoginAt: users.lastLoginAt,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  if (!row.isActive) return null;

  // Update last active timestamp gently without blocking
  db.update(userSessions)
    .set({ lastActiveAt: now })
    .where(eq(userSessions.id, row.sessionId))
    .catch(() => {});

  return {
    id: row.userId,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    role: (row.role as UserRole) || 'sales',
    isActive: row.isActive,
    tenantId: row.tenantId || DEFAULT_TENANT_ID,
    lastLoginAt: row.lastLoginAt,
    authProvider: 'password',
    sessionId: row.sessionId,
  };
}

export function looksLikeJwt(token: string): boolean {
  if (!token || token.length < 100) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

export async function resolveFirebaseUser(idToken: string): Promise<AuthenticatedUser | null> {
  if (!looksLikeJwt(idToken)) return null;
  const decoded = await adminAuth.verifyIdToken(idToken);
  const email = (decoded.email || '').trim().toLowerCase();
  if (!email) return null;

  // Check if user is authorized in DB by uid or email
  let existingRows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      tenantId: users.tenantId,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existingRows.length === 0) {
    return null;
  }

  const user = existingRows[0];
  if (!user.isActive) return null;

  // Link Firebase UID cleanly if placeholder or first Google login and refresh lastLoginAt
  const shouldLinkUid =
    user.uid !== decoded.uid && (user.uid.startsWith('google:') || !user.uid.startsWith('local:'));
  const nextUid = shouldLinkUid ? decoded.uid : user.uid;
  const nextName = shouldLinkUid && decoded.name ? decoded.name : user.fullName;
  const now = new Date();

  await db
    .update(users)
    .set({
      ...(shouldLinkUid ? { uid: nextUid, fullName: nextName } : {}),
      lastLoginAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  return {
    id: user.id,
    uid: nextUid,
    email: user.email,
    fullName: nextName,
    role: (user.role as UserRole) || 'sales',
    isActive: user.isActive,
    tenantId: user.tenantId || DEFAULT_TENANT_ID,
    lastLoginAt: now,
    authProvider: 'google',
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        // First try DB session token (fast indexed lookup)
        if (!token.includes('.')) {
          const sessionUser = await authenticateSessionToken(token);
          if (sessionUser) {
            req.authUser = sessionUser;
            next();
            return;
          }
        } else {
          if (!looksLikeJwt(token)) {
            res.status(401).json({ error: 'Invalid or expired authentication token.' });
            return;
          }
          // JWT format: verify cryptographically as Firebase ID token
          try {
            const firebaseUser = await resolveFirebaseUser(token);
            if (firebaseUser) {
              req.authUser = firebaseUser;
              next();
              return;
            }
            res.status(403).json({
              error: 'Access denied. Your Google account is not authorized for TAQVION HMS I-Hub CRM. Please contact the administrator.',
            });
            return;
          } catch {
            res.status(401).json({ error: 'Invalid or expired authentication token.' });
            return;
          }
        }
      }
    }

    // Fallback: HttpOnly Partitioned session cookie
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      if (!verifyCsrfForCookie(req)) {
        res.status(403).json({ error: 'Security verification failed. Please refresh and try again.' });
        return;
      }
      const sessionUser = await authenticateSessionToken(cookieToken);
      if (sessionUser) {
        req.authUser = sessionUser;
        next();
        return;
      }
    }

    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
  } catch (error) {
    console.error('Authentication middleware error:', error);
    res.status(500).json({ error: 'Unable to verify authentication right now.' });
  }
};

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}
