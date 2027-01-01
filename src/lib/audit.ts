import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';
import { DEFAULT_TENANT_ID } from './security.ts';

export interface AuditLogInput {
  tenantId?: string;
  entityType: 'client' | 'contact' | 'follow_up' | 'user' | 'session' | 'backup' | 'import' | 'export';
  entityId?: string | number | null;
  action:
    | 'CREATE'
    | 'UPDATE'
    | 'SOFT_DELETE'
    | 'RESTORE'
    | 'BULK_IMPORT'
    | 'EXPORT'
    | 'LOGIN'
    | 'LOGOUT'
    | 'BACKUP_EXPORT'
    | 'BACKUP_RESTORE'
    | 'CONFLICT_BLOCKED'
    | 'PASSWORD_CHANGE'
    | 'USER_CREATE'
    | 'USER_UPDATE'
    | 'SESSION_REVOKE';
  actorUserId?: number | null;
  actorEmail: string;
  actorName: string;
  summary: string;
  changes?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

type DbExecutor = Pick<typeof db, 'insert'>;

export async function recordAuditLog(input: AuditLogInput, executor: DbExecutor = db): Promise<void> {
  try {
    await executor.insert(auditLogs).values({
      tenantId: input.tenantId || DEFAULT_TENANT_ID,
      entityType: input.entityType,
      entityId: input.entityId !== undefined && input.entityId !== null ? String(input.entityId) : null,
      action: input.action,
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      summary: input.summary,
      changes: input.changes ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}
