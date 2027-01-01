import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  backupSnapshots,
  clientContacts,
  clientFollowUps,
  clients,
  userSessions,
  users,
} from './src/db/schema.ts';
import {
  looksLikeJwt,
  requireAuth,
  requireRole,
  resolveFirebaseUser,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { recordAuditLog } from './src/lib/audit.ts';
import {
  DEFAULT_TENANT_ID,
  SESSION_TTL_DAYS,
  buildDiff,
  clearSessionCookie,
  detectDeviceLabel,
  generateSessionToken,
  getClientIp,
  hashPassword,
  hashSessionToken,
  setSessionCookie,
  sha256Hex,
  verifyPassword,
} from './src/lib/security.ts';
import {
  CLIENT_TYPES,
  FOLLOW_UP_STATUSES,
  HOSPITAL_TYPES,
  LEAD_PRIORITIES,
  SALES_STATUSES,
  USER_ROLES,
  clientCreateSchema,
  clientUpdateSchema,
  contactInputSchema,
  followUpCreateSchema,
  normalizeDateInput,
  normalizeEmail,
  normalizeMobile,
  type ClientContactRecord,
  type ClientRecord,
  type UserRole,
} from './src/shared/crm-constants.ts';
import {
  generateClientsCsv,
  generateClientsWorkbook,
  generateImportTemplateWorkbook,
  parseImportBuffer,
} from './src/lib/excel.ts';

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// Security headers suitable for AI Studio iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const AUDITABLE_CLIENT_FIELDS = [
  'fullName',
  'hospitalName',
  'mobileNumber',
  'whatsappNumber',
  'email',
  'city',
  'state',
  'completeAddress',
  'clientType',
  'hospitalType',
  'numberOfBeds',
  'numberOfDoctors',
  'currentSoftware',
  'hmsRequirements',
  'interestedFeatures',
  'budgetRange',
  'discussionNotes',
  'meetingDate',
  'leadSource',
  'assignedTo',
  'followUpDate',
  'followUpStatus',
  'leadPriority',
  'salesStatus',
  'additionalRemarks',
];

function serializeClient(row: typeof clients.$inferSelect, counts?: { contactCount?: number; followUpCount?: number }): ClientRecord {
  return {
    id: row.id,
    leadCode: row.leadCode,
    fullName: row.fullName,
    hospitalName: row.hospitalName,
    mobileNumber: row.mobileNumber,
    whatsappNumber: row.whatsappNumber,
    email: row.email,
    city: row.city,
    state: row.state,
    completeAddress: row.completeAddress,
    clientType: row.clientType,
    hospitalType: row.hospitalType,
    numberOfBeds: row.numberOfBeds,
    numberOfDoctors: row.numberOfDoctors,
    currentSoftware: row.currentSoftware,
    hmsRequirements: row.hmsRequirements,
    interestedFeatures: Array.isArray(row.interestedFeatures) ? row.interestedFeatures : [],
    budgetRange: row.budgetRange,
    discussionNotes: row.discussionNotes,
    meetingDate: row.meetingDate,
    leadSource: row.leadSource,
    assignedTo: row.assignedTo,
    assignedUserId: row.assignedUserId,
    followUpDate: row.followUpDate,
    followUpStatus: row.followUpStatus,
    leadPriority: row.leadPriority,
    salesStatus: row.salesStatus,
    additionalRemarks: row.additionalRemarks,
    version: row.version,
    isDeleted: row.isDeleted,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(counts?.contactCount !== undefined ? { contactCount: counts.contactCount } : {}),
    ...(counts?.followUpCount !== undefined ? { followUpCount: counts.followUpCount } : {}),
  };
}

function serializeContact(row: typeof clientContacts.$inferSelect): ClientContactRecord {
  return {
    id: row.id,
    clientId: row.clientId,
    fullName: row.fullName,
    designation: row.designation,
    mobileNumber: row.mobileNumber,
    whatsappNumber: row.whatsappNumber,
    email: row.email,
    isPrimary: row.isPrimary,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parsePositiveInt(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function matchEnumValue<T extends readonly string[]>(raw: string | undefined, list: T, fallback: T[number]): T[number] {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  const found = list.find((item) => item.toLowerCase() === lower);
  return found ?? fallback;
}

async function generateNextLeadCode(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<string> {
  const rows = await tx
    .select({ maxId: sql<number>`COALESCE(MAX(${clients.id}), 0)` })
    .from(clients);
  const nextSeq = Number(rows[0]?.maxId ?? 0) + 1;
  return `TQ-IHUB-${String(nextSeq).padStart(4, '0')}`;
}

async function findDuplicateClients(params: {
  tenantId: string;
  mobileNormalized: string;
  emailNormalized: string | null;
  hospitalName: string;
  city: string;
  excludeId?: number;
}) {
  const conditions = [eq(clients.tenantId, params.tenantId)];
  if (params.excludeId) {
    conditions.push(ne(clients.id, params.excludeId));
  }

  const orClauses = [];
  if (params.mobileNormalized.length >= 7) {
    orClauses.push(eq(clients.mobileNormalized, params.mobileNormalized));
  }
  if (params.emailNormalized) {
    orClauses.push(eq(clients.emailNormalized, params.emailNormalized));
  }
  if (params.hospitalName.trim().length >= 3 && params.city.trim().length >= 2) {
    orClauses.push(
      and(
        ilike(clients.hospitalName, params.hospitalName.trim()),
        ilike(clients.city, params.city.trim()),
      ),
    );
  }

  if (orClauses.length === 0) return [];

  const matches = await db
    .select({
      id: clients.id,
      leadCode: clients.leadCode,
      fullName: clients.fullName,
      hospitalName: clients.hospitalName,
      mobileNumber: clients.mobileNumber,
      mobileNormalized: clients.mobileNormalized,
      email: clients.email,
      emailNormalized: clients.emailNormalized,
      city: clients.city,
      salesStatus: clients.salesStatus,
      isDeleted: clients.isDeleted,
    })
    .from(clients)
    .where(and(...conditions, or(...orClauses)))
    .limit(5);

  return matches.map((m) => {
    const reasons: string[] = [];
    if (params.mobileNormalized.length >= 7 && m.mobileNormalized === params.mobileNormalized) {
      reasons.push('Same mobile number');
    }
    if (params.emailNormalized && m.emailNormalized === params.emailNormalized) {
      reasons.push('Same email address');
    }
    if (
      m.hospitalName.trim().toLowerCase() === params.hospitalName.trim().toLowerCase() &&
      m.city.trim().toLowerCase() === params.city.trim().toLowerCase()
    ) {
      reasons.push('Same hospital in this city');
    }
    return {
      id: m.id,
      leadCode: m.leadCode,
      fullName: m.fullName,
      hospitalName: m.hospitalName,
      mobileNumber: m.mobileNumber,
      email: m.email,
      city: m.city,
      salesStatus: m.salesStatus,
      isDeleted: m.isDeleted,
      reasons,
    };
  });
}

// =============================================================================
// Health & Public Check
// =============================================================================
app.get('/api/health', async (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// =============================================================================
// Authentication & Multi-Device Session Management
// =============================================================================
const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = rows[0];
    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    const now = new Date();
    const ipAddress = getClientIp(req);
    const deviceLabel = detectDeviceLabel(req.headers['user-agent']);

    await db.transaction(async (tx) => {
      await tx.insert(userSessions).values({
        userId: user.id,
        tokenHash,
        deviceLabel,
        ipAddress,
        expiresAt,
        lastActiveAt: now,
      });

      await tx
        .update(users)
        .set({ lastLoginAt: now, updatedAt: now })
        .where(eq(users.id, user.id));

      await recordAuditLog(
        {
          tenantId: user.tenantId,
          entityType: 'session',
          entityId: user.id,
          action: 'LOGIN',
          actorUserId: user.id,
          actorEmail: user.email,
          actorName: user.fullName,
          summary: `Signed in via password from ${deviceLabel}`,
          ipAddress,
          userAgent: req.headers['user-agent'],
        },
        tx,
      );
    });

    setSessionCookie(res, rawToken);
    res.json({
      sessionToken: rawToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isActive: user.isActive,
        tenantId: user.tenantId,
        lastLoginAt: now.toISOString(),
        authProvider: 'password',
      },
      serverTimestamp: now.toISOString(),
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Database connectivity error. Please try again shortly.' });
  }
});

app.post('/api/auth/firebase', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const idToken = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  if (!idToken || !looksLikeJwt(idToken)) {
    res.status(401).json({ error: 'Invalid or missing Google sign-in token. Please try signing in again.' });
    return;
  }

  try {
    const authUser = await resolveFirebaseUser(idToken);
    if (!authUser) {
      res.status(403).json({
        error: 'Your Google account is not authorized for TAQVION HMS I-Hub CRM. Please sign in with an authorized account or ask the administrator to grant access.',
      });
      return;
    }

    const now = new Date();
    await recordAuditLog({
      tenantId: authUser.tenantId,
      entityType: 'session',
      entityId: authUser.id,
      action: 'LOGIN',
      actorUserId: authUser.id,
      actorEmail: authUser.email,
      actorName: authUser.fullName,
      summary: `Signed in via Google from ${detectDeviceLabel(req.headers['user-agent'])}`,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.json({
      user: {
        id: authUser.id,
        email: authUser.email,
        fullName: authUser.fullName,
        role: authUser.role,
        isActive: authUser.isActive,
        tenantId: authUser.tenantId,
        lastLoginAt: now.toISOString(),
        authProvider: 'google',
      },
      serverTimestamp: now.toISOString(),
    });
  } catch (error) {
    const errCode = (error as { code?: string })?.code || 'unknown';
    console.warn(`Firebase auth rejected (${errCode})`);
    res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
  }
});

app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    if (u.sessionId) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.id, u.sessionId));
    }
    await recordAuditLog({
      tenantId: u.tenantId,
      entityType: 'session',
      entityId: u.id,
      action: 'LOGOUT',
      actorUserId: u.id,
      actorEmail: u.email,
      actorName: u.fullName,
      summary: 'Signed out from device',
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    clearSessionCookie(res);
    res.json({ ok: true });
  }
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const activeSessions = await db
      .select({ count: sql<number>`count(*)` })
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, u.id),
          isNull(userSessions.revokedAt),
          sql`${userSessions.expiresAt} > NOW()`,
        ),
      );

    res.json({
      user: {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        isActive: u.isActive,
        tenantId: u.tenantId,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        authProvider: u.authProvider,
      },
      activeSessionCount: Number(activeSessions[0]?.count ?? 0),
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to load profile:', error);
    res.status(500).json({ error: 'Unable to load account details.' });
  }
});

app.get('/api/auth/sessions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const rows = await db
      .select({
        id: userSessions.id,
        deviceLabel: userSessions.deviceLabel,
        ipAddress: userSessions.ipAddress,
        lastActiveAt: userSessions.lastActiveAt,
        expiresAt: userSessions.expiresAt,
        createdAt: userSessions.createdAt,
      })
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, u.id),
          isNull(userSessions.revokedAt),
          sql`${userSessions.expiresAt} > NOW()`,
        ),
      )
      .orderBy(desc(userSessions.lastActiveAt));

    res.json({
      sessions: rows.map((r) => ({
        ...r,
        isCurrent: u.sessionId === r.id,
        lastActiveAt: r.lastActiveAt.toISOString(),
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Failed to fetch sessions:', error);
    res.status(500).json({ error: 'Unable to load active device sessions.' });
  }
});

app.delete('/api/auth/sessions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const sessionId = parsePositiveInt(String(req.params.id));
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  try {
    const u = req.authUser!;
    const updated = await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, u.id)))
      .returning({ id: userSessions.id });

    if (updated.length === 0) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    await recordAuditLog({
      tenantId: u.tenantId,
      entityType: 'session',
      entityId: sessionId,
      action: 'SESSION_REVOKE',
      actorUserId: u.id,
      actorEmail: u.email,
      actorName: u.fullName,
      summary: `Revoked active device session #${sessionId}`,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to revoke session:', error);
    res.status(500).json({ error: 'Unable to revoke session.' });
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
  revokeOtherSessions: z.boolean().optional().default(true),
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
    return;
  }
  try {
    const u = req.authUser!;
    const rows = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, u.id))
      .limit(1);

    const existing = rows[0];
    if (!existing || !existing.passwordHash) {
      res.status(400).json({ error: 'Password change is not available for Google-only accounts.' });
      return;
    }
    if (!verifyPassword(parsed.data.currentPassword, existing.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    const newHash = hashPassword(parsed.data.newPassword);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: newHash, updatedAt: new Date() })
        .where(eq(users.id, u.id));

      if (parsed.data.revokeOtherSessions) {
        const revokeCond = u.sessionId
          ? and(eq(userSessions.userId, u.id), isNull(userSessions.revokedAt), ne(userSessions.id, u.sessionId))
          : and(eq(userSessions.userId, u.id), isNull(userSessions.revokedAt));
        await tx.update(userSessions).set({ revokedAt: new Date() }).where(revokeCond);
      }

      await recordAuditLog(
        {
          tenantId: u.tenantId,
          entityType: 'user',
          entityId: u.id,
          action: 'PASSWORD_CHANGE',
          actorUserId: u.id,
          actorEmail: u.email,
          actorName: u.fullName,
          summary: 'Changed account password',
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Password change error:', error);
    res.status(500).json({ error: 'Unable to update password.' });
  }
});

// =============================================================================
// Authorized Team & RBAC Management
// =============================================================================
app.get('/api/users', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        hasPassword: sql<boolean>`${users.passwordHash} IS NOT NULL`,
      })
      .from(users)
      .where(eq(users.tenantId, u.tenantId))
      .orderBy(asc(users.fullName));

    res.json({
      users: rows.map((r) => ({
        ...r,
        lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Failed to list users:', error);
    res.status(500).json({ error: 'Unable to load authorized team members.' });
  }
});

const createUserSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  role: z.enum(USER_ROLES).default('sales'),
  password: z.string().min(8).max(128).optional().or(z.literal('')),
});

app.post('/api/users', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid team member data.' });
    return;
  }
  const actor = req.authUser!;
  const email = parsed.data.email.toLowerCase();
  try {
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = parsed.data.password ? hashPassword(parsed.data.password) : null;
    const uid = passwordHash ? `local:${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : `google:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(users)
        .values({
          uid,
          email,
          fullName: parsed.data.fullName,
          role: parsed.data.role,
          passwordHash,
          isActive: true,
          tenantId: actor.tenantId,
        })
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'user',
          entityId: inserted.id,
          action: 'USER_CREATE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Added team member ${inserted.fullName} (${inserted.email}) with role ${inserted.role}`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );

      return inserted;
    });

    res.status(201).json({
      user: { ...created, hasPassword: Boolean(passwordHash), createdAt: created.createdAt.toISOString(), lastLoginAt: null },
    });
  } catch (error) {
    console.error('Failed to create user:', error);
    res.status(500).json({ error: 'Unable to create authorized user.' });
  }
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).max(128).optional().or(z.literal('')),
});

app.patch('/api/users/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  const userId = parsePositiveInt(String(req.params.id));
  if (!userId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
    return;
  }
  const actor = req.authUser!;
  if (userId === actor.id && parsed.data.isActive === false) {
    res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), eq(users.tenantId, actor.tenantId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }

    const patch: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.fullName !== undefined) patch.fullName = parsed.data.fullName;
    if (parsed.data.role !== undefined) patch.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) patch.isActive = parsed.data.isActive;
    if (parsed.data.newPassword) patch.passwordHash = hashPassword(parsed.data.newPassword);

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set(patch)
        .where(eq(users.id, userId))
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        });

      if (parsed.data.isActive === false) {
        await tx.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
      }

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'user',
          entityId: userId,
          action: 'USER_UPDATE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Updated access for ${row.fullName} (${row.email})`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );

      return row;
    });

    res.json({
      user: {
        ...updated,
        lastLoginAt: updated.lastLoginAt ? updated.lastLoginAt.toISOString() : null,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Failed to update user:', error);
    res.status(500).json({ error: 'Unable to update team member.' });
  }
});

// =============================================================================
// Real-Time Multi-Device Sync Watermark
// =============================================================================
app.get('/api/sync/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.authUser!.tenantId;
    const [stats] = await db
      .select({
        activeCount: sql<number>`count(*) filter (where ${clients.isDeleted} = false)`,
        deletedCount: sql<number>`count(*) filter (where ${clients.isDeleted} = true)`,
        lastUpdated: sql<Date | null>`MAX(${clients.updatedAt})`,
      })
      .from(clients)
      .where(eq(clients.tenantId, tenantId));

    const [auditMax] = await db
      .select({ lastAuditAt: sql<Date | null>`MAX(${auditLogs.createdAt})` })
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId));

    res.json({
      activeCount: Number(stats?.activeCount ?? 0),
      deletedCount: Number(stats?.deletedCount ?? 0),
      lastUpdatedAt: stats?.lastUpdated ? new Date(stats.lastUpdated).toISOString() : null,
      lastAuditAt: auditMax?.lastAuditAt ? new Date(auditMax.lastAuditAt).toISOString() : null,
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Sync status error:', error);
    res.status(500).json({ error: 'Unable to verify synchronization status.' });
  }
});

// =============================================================================
// Dashboard Analytics
// =============================================================================
app.get('/api/dashboard/stats', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.authUser!.tenantId;
    const allActive = await db
      .select()
      .from(clients)
      .where(and(eq(clients.tenantId, tenantId), eq(clients.isDeleted, false)));

    const totalClients = allActive.length;
    const totalHospitals = allActive.filter((c) => c.hospitalType !== 'Clinic').length;
    const totalDoctors = allActive.filter((c) => c.clientType === 'Doctor' || c.clientType === 'Surgeon').length;
    const highPriorityLeads = allActive.filter((c) => c.leadPriority === 'High').length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const followUpsPending = allActive.filter(
      (c) =>
        (c.followUpStatus === 'Pending' ||
          c.followUpStatus === 'Overdue' ||
          c.followUpStatus === 'Rescheduled' ||
          (c.followUpDate && c.followUpDate <= todayStr && c.followUpStatus !== 'Completed' && c.followUpStatus !== 'Not Required')) &&
        c.salesStatus !== 'Converted' &&
        c.salesStatus !== 'Not Interested',
    ).length;
    const demosScheduled = allActive.filter((c) => c.salesStatus === 'Demo Scheduled').length;
    const convertedClients = allActive.filter((c) => c.salesStatus === 'Converted').length;
    const notInterestedClients = allActive.filter((c) => c.salesStatus === 'Not Interested').length;

    const statusCounts: Record<string, number> = {};
    for (const s of SALES_STATUSES) statusCounts[s] = 0;
    const priorityCounts: Record<string, number> = {};
    for (const p of LEAD_PRIORITIES) priorityCounts[p] = 0;
    const cityCounts = new Map<string, number>();
    const clientTypeCounts = new Map<string, number>();
    const hospitalTypeCounts = new Map<string, number>();
    let totalBeds = 0;
    let totalDoctorsSum = 0;

    for (const c of allActive) {
      statusCounts[c.salesStatus] = (statusCounts[c.salesStatus] ?? 0) + 1;
      priorityCounts[c.leadPriority] = (priorityCounts[c.leadPriority] ?? 0) + 1;
      const cityKey = c.city.trim();
      cityCounts.set(cityKey, (cityCounts.get(cityKey) ?? 0) + 1);
      clientTypeCounts.set(c.clientType, (clientTypeCounts.get(c.clientType) ?? 0) + 1);
      hospitalTypeCounts.set(c.hospitalType, (hospitalTypeCounts.get(c.hospitalType) ?? 0) + 1);
      if (c.numberOfBeds) totalBeds += c.numberOfBeds;
      if (c.numberOfDoctors) totalDoctorsSum += c.numberOfDoctors;
    }

    const salesFunnel = SALES_STATUSES.map((name) => ({ name, count: statusCounts[name] ?? 0 }));
    const priorityDistribution = LEAD_PRIORITIES.map((name) => ({ name, count: priorityCounts[name] ?? 0 }));
    const cityDistribution = Array.from(cityCounts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
    const clientTypeDistribution = Array.from(clientTypeCounts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
    const hospitalTypeDistribution = Array.from(hospitalTypeCounts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);

    // Upcoming & pending follow-ups
    const upcomingFollowUps = allActive
      .filter(
        (c) =>
          c.followUpDate &&
          c.followUpStatus !== 'Completed' &&
          c.followUpStatus !== 'Not Required' &&
          c.salesStatus !== 'Not Interested',
      )
      .sort((a, b) => (a.followUpDate || '').localeCompare(b.followUpDate || ''))
      .slice(0, 8)
      .map((c) => ({
        id: c.id,
        leadCode: c.leadCode,
        fullName: c.fullName,
        hospitalName: c.hospitalName,
        city: c.city,
        mobileNumber: c.mobileNumber,
        followUpDate: c.followUpDate,
        followUpStatus: c.followUpStatus,
        leadPriority: c.leadPriority,
        salesStatus: c.salesStatus,
        assignedTo: c.assignedTo,
      }));

    // Recent audit activity
    const recentActivity = await db
      .select({
        id: auditLogs.id,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        action: auditLogs.action,
        actorName: auditLogs.actorName,
        actorEmail: auditLogs.actorEmail,
        summary: auditLogs.summary,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(10);

    res.json({
      kpis: {
        totalClients,
        totalHospitals,
        totalDoctors,
        highPriorityLeads,
        followUpsPending,
        demosScheduled,
        convertedClients,
        notInterestedClients,
        totalBedsRepresented: totalBeds,
        totalDoctorsRepresented: totalDoctorsSum,
      },
      salesFunnel,
      priorityDistribution,
      cityDistribution,
      clientTypeDistribution,
      hospitalTypeDistribution,
      upcomingFollowUps,
      recentActivity: recentActivity.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({ error: 'Unable to load dashboard analytics from database.' });
  }
});

// =============================================================================
// Clients CRUD, Search, Filter, Duplicate Check, Export & Bulk Import
// (Note: Static routes BEFORE :id route)
// =============================================================================
app.get('/api/clients/check-duplicate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const mobile = normalizeMobile(String(req.query.mobile || ''));
    const email = normalizeEmail(String(req.query.email || ''));
    const hospitalName = String(req.query.hospitalName || '');
    const city = String(req.query.city || '');
    const excludeId = req.query.excludeId ? parsePositiveInt(String(req.query.excludeId)) ?? undefined : undefined;

    const duplicates = await findDuplicateClients({
      tenantId: req.authUser!.tenantId,
      mobileNormalized: mobile,
      emailNormalized: email,
      hospitalName,
      city,
      excludeId,
    });

    res.json({ duplicates });
  } catch (error) {
    console.error('Duplicate check error:', error);
    res.status(500).json({ error: 'Unable to check duplicates right now.' });
  }
});

app.get('/api/clients/import-template', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const buffer = await generateImportTemplateWorkbook();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="TAQVION_IHub_Leads_Template.xlsx"');
    res.send(buffer);
  } catch (error) {
    console.error('Template generation error:', error);
    res.status(500).json({ error: 'Unable to generate import template.' });
  }
});

app.get('/api/clients/export', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const city = String(req.query.city || '').trim();
    const salesStatus = String(req.query.salesStatus || '').trim();
    const priority = String(req.query.priority || '').trim();
    const clientType = String(req.query.clientType || '').trim();

    const conditions = [eq(clients.tenantId, actor.tenantId), eq(clients.isDeleted, false)];
    if (city) conditions.push(ilike(clients.city, city));
    if (salesStatus) conditions.push(eq(clients.salesStatus, salesStatus));
    if (priority) conditions.push(eq(clients.leadPriority, priority));
    if (clientType) conditions.push(eq(clients.clientType, clientType));

    const rows = await db
      .select()
      .from(clients)
      .where(and(...conditions))
      .orderBy(desc(clients.updatedAt));

    const serialized = rows.map((r) => serializeClient(r));
    const clientIds = rows.map((r) => r.id);
    let contactsList: (ClientContactRecord & { hospitalName?: string; leadCode?: string })[] = [];
    if (clientIds.length > 0 && format === 'xlsx') {
      const clientMap = new Map(rows.map((r) => [r.id, r]));
      const contactRows = await db
        .select()
        .from(clientContacts)
        .where(and(inArray(clientContacts.clientId, clientIds), eq(clientContacts.isDeleted, false)));
      contactsList = contactRows.map((ct) => ({
        ...serializeContact(ct),
        hospitalName: clientMap.get(ct.clientId)?.hospitalName,
        leadCode: clientMap.get(ct.clientId)?.leadCode,
      }));
    }

    await recordAuditLog({
      tenantId: actor.tenantId,
      entityType: 'export',
      action: 'EXPORT',
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorName: actor.fullName,
      summary: `Exported ${serialized.length} client records to ${format.toUpperCase()}`,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const csv = generateClientsCsv(serialized);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="TAQVION_IHub_Clients_${stamp}.csv"`);
      res.send(csv);
      return;
    }

    const buffer = await generateClientsWorkbook(serialized, contactsList);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="TAQVION_IHub_Clients_${stamp}.xlsx"`);
    res.send(buffer);
  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ error: 'Unable to export client records.' });
  }
});

const importPayloadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  fileBase64: z.string().min(1).max(8_000_000),
});

app.post('/api/clients/import', requireAuth, requireRole(['admin', 'manager', 'sales']), async (req: AuthRequest, res: Response) => {
  const parsed = importPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please upload a valid Excel (.xlsx) or CSV (.csv) file under 5 MB.' });
    return;
  }

  const actor = req.authUser!;
  try {
    const cleanBase64 = parsed.data.fileBase64.includes(',')
      ? parsed.data.fileBase64.split(',')[1]
      : parsed.data.fileBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'File must be between 1 byte and 5 MB.' });
      return;
    }

    const rawRows = await parseImportBuffer(buffer, parsed.data.fileName);
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'No data rows found in the uploaded file. Check column headers.' });
      return;
    }
    if (rawRows.length > 500) {
      res.status(400).json({ error: 'Please import at most 500 rows per file.' });
      return;
    }

    // Load existing duplicate keys from DB
    const existingRows = await db
      .select({
        mobileNormalized: clients.mobileNormalized,
        emailNormalized: clients.emailNormalized,
        hospitalName: clients.hospitalName,
        city: clients.city,
      })
      .from(clients)
      .where(eq(clients.tenantId, actor.tenantId));

    const existingMobiles = new Set(existingRows.map((r) => r.mobileNormalized).filter(Boolean));
    const existingEmails = new Set(existingRows.map((r) => r.emailNormalized).filter((e): e is string => Boolean(e)));
    const existingHospitals = new Set(
      existingRows.map((r) => `${r.hospitalName.trim().toLowerCase()}|${r.city.trim().toLowerCase()}`),
    );

    let importedCount = 0;
    const skippedDuplicates: Array<{ rowNumber: number; hospitalName: string; reason: string }> = [];
    const invalidRows: Array<{ rowNumber: number; reason: string }> = [];

    await db.transaction(async (tx) => {
      const seqResult = await tx
        .select({ maxId: sql<number>`COALESCE(MAX(${clients.id}), 0)` })
        .from(clients);
      let nextSeq = Number(seqResult[0]?.maxId ?? 0) + 1;

      for (const { rowNumber, data } of rawRows) {
        const featuresRaw = data.interestedFeatures || '';
        const featuresList = featuresRaw
          ? featuresRaw
              .split(/[,;]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

        const validated = clientCreateSchema.safeParse({
          fullName: data.fullName,
          hospitalName: data.hospitalName,
          mobileNumber: data.mobileNumber,
          whatsappNumber: data.whatsappNumber || null,
          email: data.email || null,
          city: data.city,
          state: data.state || null,
          completeAddress: data.completeAddress || null,
          clientType: matchEnumValue(data.clientType, CLIENT_TYPES, 'Hospital Owner'),
          hospitalType: matchEnumValue(data.hospitalType, HOSPITAL_TYPES, 'Multi-specialty'),
          numberOfBeds: data.numberOfBeds || null,
          numberOfDoctors: data.numberOfDoctors || null,
          currentSoftware: data.currentSoftware || null,
          hmsRequirements: data.hmsRequirements || null,
          interestedFeatures: featuresList,
          budgetRange: data.budgetRange || null,
          discussionNotes: data.discussionNotes || null,
          meetingDate: normalizeDateInput(data.meetingDate),
          leadSource: data.leadSource || 'I-Hub Event',
          assignedTo: data.assignedTo || null,
          followUpDate: normalizeDateInput(data.followUpDate),
          followUpStatus: matchEnumValue(data.followUpStatus, FOLLOW_UP_STATUSES, 'Pending'),
          leadPriority: matchEnumValue(data.leadPriority, LEAD_PRIORITIES, 'Medium'),
          salesStatus: matchEnumValue(data.salesStatus, SALES_STATUSES, 'New'),
          additionalRemarks: data.additionalRemarks || null,
        });

        if (!validated.success) {
          invalidRows.push({
            rowNumber,
            reason: validated.error.issues.map((i) => i.message).join('; '),
          });
          continue;
        }

        const v = validated.data;
        const mobileNorm = normalizeMobile(v.mobileNumber);
        const emailNorm = normalizeEmail(v.email);
        const hospitalKey = `${v.hospitalName.trim().toLowerCase()}|${v.city.trim().toLowerCase()}`;

        if (mobileNorm.length >= 7 && existingMobiles.has(mobileNorm)) {
          skippedDuplicates.push({ rowNumber, hospitalName: v.hospitalName, reason: 'Duplicate mobile number' });
          continue;
        }
        if (emailNorm && existingEmails.has(emailNorm)) {
          skippedDuplicates.push({ rowNumber, hospitalName: v.hospitalName, reason: 'Duplicate email address' });
          continue;
        }
        if (existingHospitals.has(hospitalKey)) {
          skippedDuplicates.push({ rowNumber, hospitalName: v.hospitalName, reason: 'Duplicate hospital in city' });
          continue;
        }

        const leadCode = `TQ-IHUB-${String(nextSeq++).padStart(4, '0')}`;
        await tx.insert(clients).values({
          leadCode,
          tenantId: actor.tenantId,
          fullName: v.fullName,
          hospitalName: v.hospitalName,
          mobileNumber: v.mobileNumber,
          mobileNormalized: mobileNorm,
          whatsappNumber: v.whatsappNumber,
          email: v.email,
          emailNormalized: emailNorm,
          city: v.city,
          state: v.state,
          completeAddress: v.completeAddress,
          clientType: v.clientType,
          hospitalType: v.hospitalType,
          numberOfBeds: v.numberOfBeds,
          numberOfDoctors: v.numberOfDoctors,
          currentSoftware: v.currentSoftware,
          hmsRequirements: v.hmsRequirements,
          interestedFeatures: v.interestedFeatures,
          budgetRange: v.budgetRange,
          discussionNotes: v.discussionNotes,
          meetingDate: normalizeDateInput(v.meetingDate),
          leadSource: v.leadSource,
          assignedTo: v.assignedTo,
          followUpDate: normalizeDateInput(v.followUpDate),
          followUpStatus: v.followUpStatus,
          leadPriority: v.leadPriority,
          salesStatus: v.salesStatus,
          additionalRemarks: v.additionalRemarks,
          createdByUserId: actor.id,
          updatedByUserId: actor.id,
        });

        existingMobiles.add(mobileNorm);
        if (emailNorm) existingEmails.add(emailNorm);
        existingHospitals.add(hospitalKey);
        importedCount++;
      }

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'import',
          action: 'BULK_IMPORT',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Bulk imported ${importedCount} leads from ${parsed.data.fileName} (${skippedDuplicates.length} duplicates skipped, ${invalidRows.length} invalid)`,
          changes: { importedCount, skippedCount: skippedDuplicates.length, invalidCount: invalidRows.length },
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );
    });

    res.json({
      importedCount,
      skippedDuplicates,
      invalidRows,
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Bulk import error:', error);
    res.status(500).json({ error: 'Unable to parse or import file. Ensure it is a valid .xlsx or .csv file.' });
  }
});

app.get('/api/clients', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const search = String(req.query.search || '').trim();
    const city = String(req.query.city || '').trim();
    const clientType = String(req.query.clientType || '').trim();
    const hospitalType = String(req.query.hospitalType || '').trim();
    const priority = String(req.query.priority || '').trim();
    const salesStatus = String(req.query.salesStatus || '').trim();
    const followUpStatus = String(req.query.followUpStatus || '').trim();
    const assignedTo = String(req.query.assignedTo || '').trim();
    const includeDeleted = req.query.deleted === 'true' && actor.role === 'admin';
    const sortBy = String(req.query.sortBy || 'updatedAt');
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(5, parseInt(String(req.query.pageSize || '25'), 10) || 25));

    const conditions = [
      eq(clients.tenantId, actor.tenantId),
      eq(clients.isDeleted, includeDeleted),
    ];

    if (search) {
      const pattern = `%${search}%`;
      const normSearch = normalizeMobile(search);
      const searchClauses = [
        ilike(clients.fullName, pattern),
        ilike(clients.hospitalName, pattern),
        ilike(clients.mobileNumber, pattern),
        ilike(clients.email, pattern),
        ilike(clients.city, pattern),
        ilike(clients.leadCode, pattern),
      ];
      if (normSearch.length >= 4) {
        searchClauses.push(ilike(clients.mobileNormalized, `%${normSearch}%`));
      }
      conditions.push(or(...searchClauses)!);
    }

    if (city) conditions.push(ilike(clients.city, city));
    if (clientType) conditions.push(eq(clients.clientType, clientType));
    if (hospitalType) conditions.push(eq(clients.hospitalType, hospitalType));
    if (priority) conditions.push(eq(clients.leadPriority, priority));
    if (salesStatus) conditions.push(eq(clients.salesStatus, salesStatus));
    if (followUpStatus) conditions.push(eq(clients.followUpStatus, followUpStatus));
    if (assignedTo) conditions.push(ilike(clients.assignedTo, assignedTo));

    const whereClause = and(...conditions);

    let orderExpr;
    switch (sortBy) {
      case 'meetingDate':
        orderExpr = sortDir === 'asc' ? asc(clients.meetingDate) : desc(clients.meetingDate);
        break;
      case 'followUpDate':
        orderExpr = sortDir === 'asc' ? asc(clients.followUpDate) : desc(clients.followUpDate);
        break;
      case 'hospitalName':
        orderExpr = sortDir === 'asc' ? asc(clients.hospitalName) : desc(clients.hospitalName);
        break;
      case 'createdAt':
        orderExpr = sortDir === 'asc' ? asc(clients.createdAt) : desc(clients.createdAt);
        break;
      case 'leadPriority':
        orderExpr =
          sortDir === 'asc'
            ? sql`CASE ${clients.leadPriority} WHEN 'Low' THEN 1 WHEN 'Medium' THEN 2 WHEN 'High' THEN 3 ELSE 4 END ASC`
            : sql`CASE ${clients.leadPriority} WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 WHEN 'Low' THEN 3 ELSE 4 END ASC`;
        break;
      default:
        orderExpr = sortDir === 'asc' ? asc(clients.updatedAt) : desc(clients.updatedAt);
    }

    const [totalRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(clients)
      .where(whereClause);

    const rows = await db
      .select()
      .from(clients)
      .where(whereClause)
      .orderBy(orderExpr, desc(clients.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const ids = rows.map((r) => r.id);
    const contactCountMap = new Map<number, number>();
    const followUpCountMap = new Map<number, number>();
    if (ids.length > 0) {
      const ctCounts = await db
        .select({ clientId: clientContacts.clientId, count: sql<number>`count(*)` })
        .from(clientContacts)
        .where(and(inArray(clientContacts.clientId, ids), eq(clientContacts.isDeleted, false)))
        .groupBy(clientContacts.clientId);
      ctCounts.forEach((c) => contactCountMap.set(c.clientId, Number(c.count)));

      const fuCounts = await db
        .select({ clientId: clientFollowUps.clientId, count: sql<number>`count(*)` })
        .from(clientFollowUps)
        .where(inArray(clientFollowUps.clientId, ids))
        .groupBy(clientFollowUps.clientId);
      fuCounts.forEach((f) => followUpCountMap.set(f.clientId, Number(f.count)));
    }

    // Distinct city & assigned facets for filters
    const cityFacetRows = await db
      .selectDistinct({ city: clients.city })
      .from(clients)
      .where(and(eq(clients.tenantId, actor.tenantId), eq(clients.isDeleted, false)))
      .orderBy(asc(clients.city));
    const assigneeFacetRows = await db
      .selectDistinct({ assignedTo: clients.assignedTo })
      .from(clients)
      .where(and(eq(clients.tenantId, actor.tenantId), eq(clients.isDeleted, false), isNotNull(clients.assignedTo)));

    res.json({
      clients: rows.map((r) =>
        serializeClient(r, {
          contactCount: contactCountMap.get(r.id) ?? 0,
          followUpCount: followUpCountMap.get(r.id) ?? 0,
        }),
      ),
      pagination: {
        page,
        pageSize,
        total: Number(totalRow?.count ?? 0),
        totalPages: Math.max(1, Math.ceil(Number(totalRow?.count ?? 0) / pageSize)),
      },
      facets: {
        cities: cityFacetRows.map((c) => c.city).filter(Boolean),
        assignees: assigneeFacetRows.map((a) => a.assignedTo).filter((a): a is string => Boolean(a)),
      },
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to list clients:', error);
    res.status(500).json({ error: 'Unable to load client records from database.' });
  }
});

app.get('/api/clients/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }
  try {
    const actor = req.authUser!;
    const [row] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId)))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Client record not found.' });
      return;
    }

    const [contacts, followUps, history] = await Promise.all([
      db
        .select()
        .from(clientContacts)
        .where(and(eq(clientContacts.clientId, clientId), eq(clientContacts.isDeleted, false)))
        .orderBy(desc(clientContacts.isPrimary), asc(clientContacts.id)),
      db
        .select()
        .from(clientFollowUps)
        .where(eq(clientFollowUps.clientId, clientId))
        .orderBy(desc(clientFollowUps.createdAt)),
      db
        .select({
          id: auditLogs.id,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          action: auditLogs.action,
          actorEmail: auditLogs.actorEmail,
          actorName: auditLogs.actorName,
          summary: auditLogs.summary,
          changes: auditLogs.changes,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .where(and(eq(auditLogs.tenantId, actor.tenantId), eq(auditLogs.entityType, 'client'), eq(auditLogs.entityId, String(clientId))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    res.json({
      client: serializeClient(row, { contactCount: contacts.length, followUpCount: followUps.length }),
      contacts: contacts.map(serializeContact),
      followUps: followUps.map((f) => ({
        id: f.id,
        clientId: f.clientId,
        entryType: f.entryType,
        summary: f.summary,
        detailedNotes: f.detailedNotes,
        outcome: f.outcome,
        nextFollowUpDate: f.nextFollowUpDate,
        followUpStatus: f.followUpStatus,
        createdByName: f.createdByName,
        createdAt: f.createdAt.toISOString(),
      })),
      activityHistory: history.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
      serverTimestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Failed to load client detail:', error);
    res.status(500).json({ error: 'Unable to load client profile from database.' });
  }
});

app.post('/api/clients', requireAuth, requireRole(['admin', 'manager', 'sales']), async (req: AuthRequest, res: Response) => {
  const parsed = clientCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Please check the required client fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const actor = req.authUser!;
  const v = parsed.data;
  const mobileNormalized = normalizeMobile(v.mobileNumber);
  const emailNormalized = normalizeEmail(v.email);

  try {
    const duplicates = await findDuplicateClients({
      tenantId: actor.tenantId,
      mobileNormalized,
      emailNormalized,
      hospitalName: v.hospitalName,
      city: v.city,
    });

    if (duplicates.length > 0 && !(v.allowDuplicate && actor.role === 'admin')) {
      res.status(409).json({
        error: 'A matching client or hospital record already exists in the centralized database.',
        code: 'DUPLICATE_DETECTED',
        duplicates,
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const leadCode = await generateNextLeadCode(tx);
      const now = new Date();
      const [inserted] = await tx
        .insert(clients)
        .values({
          leadCode,
          tenantId: actor.tenantId,
          fullName: v.fullName,
          hospitalName: v.hospitalName,
          mobileNumber: v.mobileNumber,
          mobileNormalized,
          whatsappNumber: v.whatsappNumber,
          email: v.email,
          emailNormalized,
          city: v.city,
          state: v.state,
          completeAddress: v.completeAddress,
          clientType: v.clientType,
          hospitalType: v.hospitalType,
          numberOfBeds: v.numberOfBeds,
          numberOfDoctors: v.numberOfDoctors,
          currentSoftware: v.currentSoftware,
          hmsRequirements: v.hmsRequirements,
          interestedFeatures: v.interestedFeatures,
          budgetRange: v.budgetRange,
          discussionNotes: v.discussionNotes,
          meetingDate: normalizeDateInput(v.meetingDate),
          leadSource: v.leadSource,
          assignedTo: v.assignedTo || actor.fullName,
          assignedUserId: v.assignedUserId ?? actor.id,
          followUpDate: normalizeDateInput(v.followUpDate),
          followUpStatus: v.followUpStatus,
          leadPriority: v.leadPriority,
          salesStatus: v.salesStatus,
          additionalRemarks: v.additionalRemarks,
          version: 1,
          createdByUserId: actor.id,
          updatedByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (v.contacts && v.contacts.length > 0) {
        await tx.insert(clientContacts).values(
          v.contacts.map((ct, index) => ({
            clientId: inserted.id,
            tenantId: actor.tenantId,
            fullName: ct.fullName,
            designation: ct.designation ?? null,
            mobileNumber: ct.mobileNumber,
            whatsappNumber: ct.whatsappNumber ?? null,
            email: ct.email ?? null,
            isPrimary: ct.isPrimary ?? index === 0,
            notes: ct.notes ?? null,
          })),
        );
      }

      if (v.discussionNotes) {
        await tx.insert(clientFollowUps).values({
          clientId: inserted.id,
          tenantId: actor.tenantId,
          entryType: 'Meeting',
          summary: `Initial ${v.leadSource} meeting note`,
          detailedNotes: v.discussionNotes,
          nextFollowUpDate: normalizeDateInput(v.followUpDate),
          followUpStatus: v.followUpStatus === 'Completed' ? 'Completed' : 'Pending',
          createdByUserId: actor.id,
          createdByName: actor.fullName,
        });
      }

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'client',
          entityId: inserted.id,
          action: 'CREATE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Added lead ${inserted.leadCode} — ${inserted.hospitalName} (${inserted.fullName})`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );

      return inserted;
    });

    res.status(201).json({
      client: serializeClient(result, { contactCount: v.contacts?.length ?? 0, followUpCount: v.discussionNotes ? 1 : 0 }),
      savedAt: result.updatedAt.toISOString(),
      persisted: true,
    });
  } catch (error) {
    console.error('Create client error:', error);
    res.status(500).json({ error: 'Database write failed. The client was NOT saved—please retry.' });
  }
});

app.patch('/api/clients/:id', requireAuth, requireRole(['admin', 'manager', 'sales']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }

  const parsed = clientUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid client update payload.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const actor = req.authUser!;
  const v = parsed.data;

  try {
    const [existing] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Client record not found.' });
      return;
    }

    if (v.expectedVersion !== undefined && existing.version !== v.expectedVersion) {
      await recordAuditLog({
        tenantId: actor.tenantId,
        entityType: 'client',
        entityId: clientId,
        action: 'CONFLICT_BLOCKED',
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorName: actor.fullName,
        summary: `Prevented stale overwrite on ${existing.leadCode} (device v${v.expectedVersion} vs server v${existing.version})`,
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });
      res.status(409).json({
        error: 'This record was updated on another device while you were editing. Review the latest record before saving again.',
        code: 'VERSION_CONFLICT',
        latestClient: serializeClient(existing),
      });
      return;
    }

    // Duplicate check if mobile/email/hospital/city changed
    const nextMobile = v.mobileNumber ?? existing.mobileNumber;
    const nextMobileNorm = normalizeMobile(nextMobile);
    const nextEmail = v.email !== undefined ? v.email : existing.email;
    const nextEmailNorm = normalizeEmail(nextEmail);
    const nextHospital = v.hospitalName ?? existing.hospitalName;
    const nextCity = v.city ?? existing.city;

    if (
      nextMobileNorm !== existing.mobileNormalized ||
      nextEmailNorm !== existing.emailNormalized ||
      nextHospital.toLowerCase() !== existing.hospitalName.toLowerCase()
    ) {
      const duplicates = await findDuplicateClients({
        tenantId: actor.tenantId,
        mobileNormalized: nextMobileNorm,
        emailNormalized: nextEmailNorm,
        hospitalName: nextHospital,
        city: nextCity,
        excludeId: clientId,
      });
      if (duplicates.length > 0 && duplicates.some((d) => !d.isDeleted)) {
        res.status(409).json({
          error: 'Another active client record already uses this mobile, email, or hospital name.',
          code: 'DUPLICATE_DETECTED',
          duplicates,
        });
        return;
      }
    }

    const now = new Date();
    const updatePatch: Partial<typeof clients.$inferInsert> = {
      updatedAt: now,
      updatedByUserId: actor.id,
      version: existing.version + 1,
    };

    if (v.fullName !== undefined) updatePatch.fullName = v.fullName;
    if (v.hospitalName !== undefined) updatePatch.hospitalName = v.hospitalName;
    if (v.mobileNumber !== undefined) {
      updatePatch.mobileNumber = v.mobileNumber;
      updatePatch.mobileNormalized = nextMobileNorm;
    }
    if (v.whatsappNumber !== undefined) updatePatch.whatsappNumber = v.whatsappNumber;
    if (v.email !== undefined) {
      updatePatch.email = v.email;
      updatePatch.emailNormalized = nextEmailNorm;
    }
    if (v.city !== undefined) updatePatch.city = v.city;
    if (v.state !== undefined) updatePatch.state = v.state;
    if (v.completeAddress !== undefined) updatePatch.completeAddress = v.completeAddress;
    if (v.clientType !== undefined) updatePatch.clientType = v.clientType;
    if (v.hospitalType !== undefined) updatePatch.hospitalType = v.hospitalType;
    if (v.numberOfBeds !== undefined) updatePatch.numberOfBeds = v.numberOfBeds;
    if (v.numberOfDoctors !== undefined) updatePatch.numberOfDoctors = v.numberOfDoctors;
    if (v.currentSoftware !== undefined) updatePatch.currentSoftware = v.currentSoftware;
    if (v.hmsRequirements !== undefined) updatePatch.hmsRequirements = v.hmsRequirements;
    if (v.interestedFeatures !== undefined) updatePatch.interestedFeatures = v.interestedFeatures;
    if (v.budgetRange !== undefined) updatePatch.budgetRange = v.budgetRange;
    if (v.discussionNotes !== undefined) updatePatch.discussionNotes = v.discussionNotes;
    if (v.meetingDate !== undefined) updatePatch.meetingDate = normalizeDateInput(v.meetingDate);
    if (v.leadSource !== undefined) updatePatch.leadSource = v.leadSource;
    if (v.assignedTo !== undefined) updatePatch.assignedTo = v.assignedTo;
    if (v.assignedUserId !== undefined) updatePatch.assignedUserId = v.assignedUserId;
    if (v.followUpDate !== undefined) updatePatch.followUpDate = normalizeDateInput(v.followUpDate);
    if (v.followUpStatus !== undefined) updatePatch.followUpStatus = v.followUpStatus;
    if (v.leadPriority !== undefined) updatePatch.leadPriority = v.leadPriority;
    if (v.salesStatus !== undefined) updatePatch.salesStatus = v.salesStatus;
    if (v.additionalRemarks !== undefined) updatePatch.additionalRemarks = v.additionalRemarks;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(clients)
        .set(updatePatch)
        .where(and(eq(clients.id, clientId), eq(clients.version, existing.version)))
        .returning();

      if (!row) {
        return null;
      }

      const diff = buildDiff(
        existing as unknown as Record<string, unknown>,
        row as unknown as Record<string, unknown>,
        AUDITABLE_CLIENT_FIELDS,
      );

      if (diff) {
        const changedKeys = Object.keys(diff).join(', ');
        await recordAuditLog(
          {
            tenantId: actor.tenantId,
            entityType: 'client',
            entityId: clientId,
            action: 'UPDATE',
            actorUserId: actor.id,
            actorEmail: actor.email,
            actorName: actor.fullName,
            summary: `Updated ${row.leadCode} (${row.hospitalName}): ${changedKeys}`,
            changes: diff,
            ipAddress: getClientIp(req),
            userAgent: req.headers['user-agent'],
          },
          tx,
        );
      }

      return row;
    });

    if (!updated) {
      res.status(409).json({
        error: 'Record was modified concurrently by another device. Please refresh and try again.',
        code: 'VERSION_CONFLICT',
      });
      return;
    }

    res.json({
      client: serializeClient(updated),
      savedAt: updated.updatedAt.toISOString(),
      persisted: true,
    });
  } catch (error) {
    console.error('Update client error:', error);
    res.status(500).json({ error: 'Database write failed. Changes were NOT saved—please retry.' });
  }
});

// SOFT DELETE ONLY — never permanently delete records
app.delete('/api/clients/:id', requireAuth, requireRole(['admin', 'manager']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }
  const actor = req.authUser!;
  try {
    const [updated] = await db.transaction(async (tx) => {
      const now = new Date();
      const rows = await tx
        .update(clients)
        .set({
          isDeleted: true,
          deletedAt: now,
          deletedByUserId: actor.id,
          updatedAt: now,
          updatedByUserId: actor.id,
          version: sql`${clients.version} + 1`,
        })
        .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId), eq(clients.isDeleted, false)))
        .returning();

      if (rows[0]) {
        await recordAuditLog(
          {
            tenantId: actor.tenantId,
            entityType: 'client',
            entityId: clientId,
            action: 'SOFT_DELETE',
            actorUserId: actor.id,
            actorEmail: actor.email,
            actorName: actor.fullName,
            summary: `Archived (soft-deleted) ${rows[0].leadCode} — ${rows[0].hospitalName}`,
            ipAddress: getClientIp(req),
            userAgent: req.headers['user-agent'],
          },
          tx,
        );
      }
      return rows;
    });

    if (!updated) {
      res.status(404).json({ error: 'Active client record not found.' });
      return;
    }
    res.json({ ok: true, client: serializeClient(updated) });
  } catch (error) {
    console.error('Soft delete error:', error);
    res.status(500).json({ error: 'Unable to archive client record.' });
  }
});

app.post('/api/clients/:id/restore', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }
  const actor = req.authUser!;
  try {
    const [updated] = await db.transaction(async (tx) => {
      const now = new Date();
      const rows = await tx
        .update(clients)
        .set({
          isDeleted: false,
          deletedAt: null,
          deletedByUserId: null,
          updatedAt: now,
          updatedByUserId: actor.id,
          version: sql`${clients.version} + 1`,
        })
        .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId), eq(clients.isDeleted, true)))
        .returning();

      if (rows[0]) {
        await recordAuditLog(
          {
            tenantId: actor.tenantId,
            entityType: 'client',
            entityId: clientId,
            action: 'RESTORE',
            actorUserId: actor.id,
            actorEmail: actor.email,
            actorName: actor.fullName,
            summary: `Restored ${rows[0].leadCode} — ${rows[0].hospitalName} from archive`,
            ipAddress: getClientIp(req),
            userAgent: req.headers['user-agent'],
          },
          tx,
        );
      }
      return rows;
    });

    if (!updated) {
      res.status(404).json({ error: 'Archived client record not found.' });
      return;
    }
    res.json({ ok: true, client: serializeClient(updated) });
  } catch (error) {
    console.error('Restore client error:', error);
    res.status(500).json({ error: 'Unable to restore client record.' });
  }
});

// =============================================================================
// Multiple Contact Persons per Hospital
// =============================================================================
app.post('/api/clients/:id/contacts', requireAuth, requireRole(['admin', 'manager', 'sales']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }
  const parsed = contactInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact details.' });
    return;
  }
  const actor = req.authUser!;
  try {
    const [parent] = await db
      .select({ id: clients.id, leadCode: clients.leadCode, hospitalName: clients.hospitalName })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId)))
      .limit(1);
    if (!parent) {
      res.status(404).json({ error: 'Client record not found.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [ct] = await tx
        .insert(clientContacts)
        .values({
          clientId,
          tenantId: actor.tenantId,
          fullName: parsed.data.fullName,
          designation: parsed.data.designation,
          mobileNumber: parsed.data.mobileNumber,
          whatsappNumber: parsed.data.whatsappNumber,
          email: parsed.data.email,
          isPrimary: parsed.data.isPrimary ?? false,
          notes: parsed.data.notes,
        })
        .returning();

      await tx
        .update(clients)
        .set({ updatedAt: new Date(), updatedByUserId: actor.id })
        .where(eq(clients.id, clientId));

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'client',
          entityId: clientId,
          action: 'CREATE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Added contact person ${ct.fullName}${ct.designation ? ` (${ct.designation})` : ''} to ${parent.leadCode}`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );

      return ct;
    });

    res.status(201).json({ contact: serializeContact(created), persisted: true });
  } catch (error) {
    console.error('Add contact error:', error);
    res.status(500).json({ error: 'Unable to save contact person.' });
  }
});

app.delete('/api/clients/:id/contacts/:contactId', requireAuth, requireRole(['admin', 'manager']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  const contactId = parsePositiveInt(String(req.params.contactId));
  if (!clientId || !contactId) {
    res.status(400).json({ error: 'Invalid ID.' });
    return;
  }
  const actor = req.authUser!;
  try {
    const [updated] = await db
      .update(clientContacts)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(and(eq(clientContacts.id, contactId), eq(clientContacts.clientId, clientId), eq(clientContacts.tenantId, actor.tenantId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }

    await recordAuditLog({
      tenantId: actor.tenantId,
      entityType: 'client',
      entityId: clientId,
      action: 'SOFT_DELETE',
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorName: actor.fullName,
      summary: `Removed contact person ${updated.fullName}`,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete contact error:', error);
    res.status(500).json({ error: 'Unable to remove contact.' });
  }
});

// =============================================================================
// Follow-up History & Discussion Notes
// =============================================================================
app.post('/api/clients/:id/follow-ups', requireAuth, requireRole(['admin', 'manager', 'sales']), async (req: AuthRequest, res: Response) => {
  const clientId = parsePositiveInt(String(req.params.id));
  if (!clientId) {
    res.status(400).json({ error: 'Invalid client ID.' });
    return;
  }
  const parsed = followUpCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid follow-up entry.' });
    return;
  }
  const actor = req.authUser!;
  const v = parsed.data;
  try {
    const [parent] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.tenantId, actor.tenantId)))
      .limit(1);
    if (!parent) {
      res.status(404).json({ error: 'Client record not found.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const now = new Date();
      const nextDate = normalizeDateInput(v.nextFollowUpDate);
      const [fu] = await tx
        .insert(clientFollowUps)
        .values({
          clientId,
          tenantId: actor.tenantId,
          entryType: v.entryType,
          summary: v.summary,
          detailedNotes: v.detailedNotes,
          outcome: v.outcome,
          nextFollowUpDate: nextDate,
          followUpStatus: v.followUpStatus,
          createdByUserId: actor.id,
          createdByName: actor.fullName,
        })
        .returning();

      const clientPatch: Partial<typeof clients.$inferInsert> = {
        updatedAt: now,
        updatedByUserId: actor.id,
        version: parent.version + 1,
      };
      if (nextDate) {
        clientPatch.followUpDate = nextDate;
        clientPatch.followUpStatus = 'Pending';
      } else {
        clientPatch.followUpStatus = v.followUpStatus;
      }
      if (v.updateClientSalesStatus) {
        clientPatch.salesStatus = v.updateClientSalesStatus;
      }
      if (v.updateClientPriority) {
        clientPatch.leadPriority = v.updateClientPriority;
      }

      const [updatedClient] = await tx
        .update(clients)
        .set(clientPatch)
        .where(eq(clients.id, clientId))
        .returning();

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'client',
          entityId: clientId,
          action: 'UPDATE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Logged ${v.entryType} follow-up on ${parent.leadCode}: ${v.summary}`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );

      return { fu, updatedClient };
    });

    res.status(201).json({
      followUp: {
        id: result.fu.id,
        clientId: result.fu.clientId,
        entryType: result.fu.entryType,
        summary: result.fu.summary,
        detailedNotes: result.fu.detailedNotes,
        outcome: result.fu.outcome,
        nextFollowUpDate: result.fu.nextFollowUpDate,
        followUpStatus: result.fu.followUpStatus,
        createdByName: result.fu.createdByName,
        createdAt: result.fu.createdAt.toISOString(),
      },
      client: serializeClient(result.updatedClient),
      persisted: true,
    });
  } catch (error) {
    console.error('Create follow-up error:', error);
    res.status(500).json({ error: 'Unable to save follow-up entry.' });
  }
});

// =============================================================================
// Audit Logs & Database Backup / Recovery
// =============================================================================
app.get('/api/audit-logs', requireAuth, requireRole(['admin', 'manager']), async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.authUser!.tenantId;
    const action = String(req.query.action || '').trim();
    const limit = Math.min(200, Math.max(10, parseInt(String(req.query.limit || '100'), 10) || 100));

    const conditions = [eq(auditLogs.tenantId, tenantId)];
    if (action) conditions.push(eq(auditLogs.action, action));

    const rows = await db
      .select({
        id: auditLogs.id,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        action: auditLogs.action,
        actorEmail: auditLogs.actorEmail,
        actorName: auditLogs.actorName,
        summary: auditLogs.summary,
        changes: auditLogs.changes,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);

    res.json({
      logs: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

app.get('/api/backups', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(backupSnapshots)
      .where(eq(backupSnapshots.tenantId, req.authUser!.tenantId))
      .orderBy(desc(backupSnapshots.createdAt))
      .limit(30);

    res.json({
      snapshots: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (error) {
    console.error('Backups list error:', error);
    res.status(500).json({ error: 'Unable to load backup history.' });
  }
});

app.post('/api/backups/export', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  const actor = req.authUser!;
  try {
    const [clientRows, contactRows, followUpRows] = await Promise.all([
      db.select().from(clients).where(eq(clients.tenantId, actor.tenantId)).orderBy(asc(clients.id)),
      db.select().from(clientContacts).where(eq(clientContacts.tenantId, actor.tenantId)).orderBy(asc(clientContacts.id)),
      db.select().from(clientFollowUps).where(eq(clientFollowUps.tenantId, actor.tenantId)).orderBy(asc(clientFollowUps.id)),
    ]);

    const payload = {
      schemaVersion: '1.0',
      application: 'TAQVION HMS I-Hub CRM',
      tenantId: actor.tenantId,
      exportedAt: new Date().toISOString(),
      exportedBy: actor.email,
      data: {
        clients: clientRows,
        contacts: contactRows,
        followUps: followUpRows,
      },
    };

    const canonical = JSON.stringify(payload.data);
    const checksumSha256 = sha256Hex(canonical);
    const label = `Backup ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;

    await db.transaction(async (tx) => {
      await tx.insert(backupSnapshots).values({
        tenantId: actor.tenantId,
        label,
        clientCount: clientRows.length,
        contactCount: contactRows.length,
        followUpCount: followUpRows.length,
        checksumSha256,
        createdByUserId: actor.id,
        createdByEmail: actor.email,
      });

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'backup',
          action: 'BACKUP_EXPORT',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Created verified database backup (${clientRows.length} clients, ${contactRows.length} contacts, ${followUpRows.length} follow-ups)`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );
    });

    res.json({
      backup: {
        ...payload,
        checksumSha256,
      },
    });
  } catch (error) {
    console.error('Backup export error:', error);
    res.status(500).json({ error: 'Unable to create database backup.' });
  }
});

const backupRestoreSchema = z.object({
  backup: z.object({
    schemaVersion: z.string(),
    checksumSha256: z.string().min(16),
    data: z.object({
      clients: z.array(z.record(z.string(), z.unknown())),
      contacts: z.array(z.record(z.string(), z.unknown())).optional().default([]),
      followUps: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    }),
  }),
});

app.post('/api/backups/restore', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
  const parsed = backupRestoreSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid backup file format.' });
    return;
  }

  const actor = req.authUser!;
  const { data, checksumSha256 } = parsed.data.backup;
  const computed = sha256Hex(JSON.stringify(data));
  if (computed !== checksumSha256) {
    res.status(400).json({ error: 'Backup integrity check failed (checksum mismatch). No data was modified.' });
    return;
  }

  try {
    let restoredClients = 0;
    let skippedExisting = 0;

    await db.transaction(async (tx) => {
      const existingRows = await tx
        .select({ leadCode: clients.leadCode })
        .from(clients)
        .where(eq(clients.tenantId, actor.tenantId));
      const existingCodes = new Set(existingRows.map((r) => r.leadCode));

      const idMap = new Map<number, number>();
      for (const raw of data.clients) {
        const leadCode = String(raw.leadCode || '');
        if (!leadCode) continue;
        if (existingCodes.has(leadCode)) {
          skippedExisting++;
          continue;
        }
        const validated = clientCreateSchema.safeParse({
          fullName: raw.fullName,
          hospitalName: raw.hospitalName,
          mobileNumber: raw.mobileNumber,
          whatsappNumber: raw.whatsappNumber ?? null,
          email: raw.email ?? null,
          city: raw.city,
          state: raw.state ?? null,
          completeAddress: raw.completeAddress ?? null,
          clientType: raw.clientType || 'Hospital Owner',
          hospitalType: raw.hospitalType || 'Multi-specialty',
          numberOfBeds: raw.numberOfBeds ?? null,
          numberOfDoctors: raw.numberOfDoctors ?? null,
          currentSoftware: raw.currentSoftware ?? null,
          hmsRequirements: raw.hmsRequirements ?? null,
          interestedFeatures: Array.isArray(raw.interestedFeatures) ? raw.interestedFeatures : [],
          budgetRange: raw.budgetRange ?? null,
          discussionNotes: raw.discussionNotes ?? null,
          meetingDate: raw.meetingDate ? String(raw.meetingDate).slice(0, 10) : null,
          leadSource: String(raw.leadSource || 'I-Hub Event'),
          assignedTo: raw.assignedTo ?? null,
          followUpDate: raw.followUpDate ? String(raw.followUpDate).slice(0, 10) : null,
          followUpStatus: raw.followUpStatus || 'Pending',
          leadPriority: raw.leadPriority || 'Medium',
          salesStatus: raw.salesStatus || 'New',
          additionalRemarks: raw.additionalRemarks ?? null,
        });
        if (!validated.success) continue;
        const v = validated.data;
        const [inserted] = await tx
          .insert(clients)
          .values({
            leadCode,
            tenantId: actor.tenantId,
            fullName: v.fullName,
            hospitalName: v.hospitalName,
            mobileNumber: v.mobileNumber,
            mobileNormalized: normalizeMobile(v.mobileNumber),
            whatsappNumber: v.whatsappNumber,
            email: v.email,
            emailNormalized: normalizeEmail(v.email),
            city: v.city,
            state: v.state,
            completeAddress: v.completeAddress,
            clientType: v.clientType,
            hospitalType: v.hospitalType,
            numberOfBeds: v.numberOfBeds,
            numberOfDoctors: v.numberOfDoctors,
            currentSoftware: v.currentSoftware,
            hmsRequirements: v.hmsRequirements,
            interestedFeatures: v.interestedFeatures,
            budgetRange: v.budgetRange,
            discussionNotes: v.discussionNotes,
            meetingDate: normalizeDateInput(v.meetingDate),
            leadSource: v.leadSource,
            assignedTo: v.assignedTo,
            followUpDate: normalizeDateInput(v.followUpDate),
            followUpStatus: v.followUpStatus,
            leadPriority: v.leadPriority,
            salesStatus: v.salesStatus,
            additionalRemarks: v.additionalRemarks,
            isDeleted: Boolean(raw.isDeleted),
            createdByUserId: actor.id,
            updatedByUserId: actor.id,
          })
          .returning({ id: clients.id });

        if (typeof raw.id === 'number') {
          idMap.set(raw.id, inserted.id);
        }
        restoredClients++;
      }

      for (const rawCt of data.contacts) {
        const oldClientId = Number(rawCt.clientId);
        const newClientId = idMap.get(oldClientId);
        if (!newClientId) continue;
        const parsedCt = contactInputSchema.safeParse({
          fullName: rawCt.fullName,
          designation: rawCt.designation ?? null,
          mobileNumber: rawCt.mobileNumber,
          whatsappNumber: rawCt.whatsappNumber ?? null,
          email: rawCt.email ?? null,
          isPrimary: Boolean(rawCt.isPrimary),
          notes: rawCt.notes ?? null,
        });
        if (!parsedCt.success) continue;
        await tx.insert(clientContacts).values({
          clientId: newClientId,
          tenantId: actor.tenantId,
          fullName: parsedCt.data.fullName,
          designation: parsedCt.data.designation,
          mobileNumber: parsedCt.data.mobileNumber,
          whatsappNumber: parsedCt.data.whatsappNumber,
          email: parsedCt.data.email,
          isPrimary: parsedCt.data.isPrimary ?? false,
          notes: parsedCt.data.notes,
          isDeleted: Boolean(rawCt.isDeleted),
        });
      }

      await recordAuditLog(
        {
          tenantId: actor.tenantId,
          entityType: 'backup',
          action: 'BACKUP_RESTORE',
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorName: actor.fullName,
          summary: `Verified non-destructive backup restore completed (${restoredClients} restored, ${skippedExisting} existing preserved)`,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
        },
        tx,
      );
    });

    res.json({ ok: true, restoredClients, skippedExisting });
  } catch (error) {
    console.error('Backup restore error:', error);
    res.status(500).json({ error: 'Backup restore failed and rolled back cleanly. Existing records are untouched.' });
  }
});

// Unknown API routes return JSON 404
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// =============================================================================
// Start Server with Vite Dev Middleware or Production Static Serving
// =============================================================================
async function startServer() {
  const httpServer = createServer(app);
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const distDir = fs.existsSync(path.resolve(process.cwd(), 'dist'))
    ? path.resolve(process.cwd(), 'dist')
    : path.resolve(currentDir, 'dist');
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    console.warn(`Production dist directory not found at ${distDir}`);
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`TAQVION HMS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
