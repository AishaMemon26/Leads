import { relations } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull().default('sales'),
    passwordHash: text('password_hash'),
    isActive: boolean('is_active').notNull().default(true),
    tenantId: text('tenant_id').notNull().default('taqvion-ihub'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_tenant_email').on(table.tenantId, table.email),
  ],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    ipAddress: text('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_sessions_user_id').on(table.userId),
    index('idx_user_sessions_expires_at').on(table.expiresAt),
  ],
);

export const clients = pgTable(
  'clients',
  {
    id: serial('id').primaryKey(),
    leadCode: text('lead_code').notNull().unique(),
    tenantId: text('tenant_id').notNull().default('taqvion-ihub'),

    // Primary contact & hospital details
    fullName: text('full_name').notNull(),
    hospitalName: text('hospital_name').notNull(),
    mobileNumber: text('mobile_number').notNull(),
    mobileNormalized: text('mobile_normalized').notNull(),
    whatsappNumber: text('whatsapp_number'),
    email: text('email'),
    emailNormalized: text('email_normalized'),
    city: text('city').notNull(),
    state: text('state'),
    completeAddress: text('complete_address'),

    // Classification & facility specs
    clientType: text('client_type').notNull().default('Hospital Owner'),
    hospitalType: text('hospital_type').notNull().default('Multi-specialty'),
    numberOfBeds: integer('number_of_beds'),
    numberOfDoctors: integer('number_of_doctors'),
    currentSoftware: text('current_software'),

    // Requirements & commercials
    hmsRequirements: text('hms_requirements'),
    interestedFeatures: jsonb('interested_features').$type<string[]>().notNull().default([]),
    budgetRange: text('budget_range'),
    discussionNotes: text('discussion_notes'),

    // Pipeline & follow-up
    meetingDate: date('meeting_date'),
    leadSource: text('lead_source').notNull().default('I-Hub Event'),
    assignedTo: text('assigned_to'),
    assignedUserId: integer('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    followUpDate: date('follow_up_date'),
    followUpStatus: text('follow_up_status').notNull().default('Pending'),
    leadPriority: text('lead_priority').notNull().default('Medium'),
    salesStatus: text('sales_status').notNull().default('New'),
    additionalRemarks: text('additional_remarks'),

    // Concurrency control & soft deletion
    version: integer('version').notNull().default(1),
    isDeleted: boolean('is_deleted').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedByUserId: integer('deleted_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_clients_tenant_deleted').on(table.tenantId, table.isDeleted),
    index('idx_clients_mobile_norm').on(table.mobileNormalized),
    index('idx_clients_email_norm').on(table.emailNormalized),
    index('idx_clients_city').on(table.city),
    index('idx_clients_sales_status').on(table.salesStatus),
    index('idx_clients_priority').on(table.leadPriority),
    index('idx_clients_followup_date').on(table.followUpDate),
    index('idx_clients_meeting_date').on(table.meetingDate),
    index('idx_clients_updated_at').on(table.updatedAt),
  ],
);

export const clientContacts = pgTable(
  'client_contacts',
  {
    id: serial('id').primaryKey(),
    clientId: integer('client_id')
      .references(() => clients.id, { onDelete: 'cascade' })
      .notNull(),
    tenantId: text('tenant_id').notNull().default('taqvion-ihub'),
    fullName: text('full_name').notNull(),
    designation: text('designation'),
    mobileNumber: text('mobile_number').notNull(),
    whatsappNumber: text('whatsapp_number'),
    email: text('email'),
    isPrimary: boolean('is_primary').notNull().default(false),
    notes: text('notes'),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_client_contacts_client_id').on(table.clientId),
  ],
);

export const clientFollowUps = pgTable(
  'client_follow_ups',
  {
    id: serial('id').primaryKey(),
    clientId: integer('client_id')
      .references(() => clients.id, { onDelete: 'cascade' })
      .notNull(),
    tenantId: text('tenant_id').notNull().default('taqvion-ihub'),
    entryType: text('entry_type').notNull().default('Call'),
    summary: text('summary').notNull(),
    detailedNotes: text('detailed_notes'),
    outcome: text('outcome'),
    nextFollowUpDate: date('next_follow_up_date'),
    followUpStatus: text('follow_up_status').notNull().default('Completed'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_client_followups_client_id').on(table.clientId),
    index('idx_client_followups_created_at').on(table.createdAt),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: text('tenant_id').notNull().default('taqvion-ihub'),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    action: text('action').notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    actorName: text('actor_name').notNull(),
    summary: text('summary').notNull(),
    changes: jsonb('changes').$type<Record<string, unknown> | null>(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_entity').on(table.entityType, table.entityId),
    index('idx_audit_logs_created_at').on(table.createdAt),
  ],
);

export const backupSnapshots = pgTable('backup_snapshots', {
  id: serial('id').primaryKey(),
  tenantId: text('tenant_id').notNull().default('taqvion-ihub'),
  label: text('label').notNull(),
  clientCount: integer('client_count').notNull(),
  contactCount: integer('contact_count').notNull(),
  followUpCount: integer('follow_up_count').notNull(),
  checksumSha256: text('checksum_sha256').notNull(),
  createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdByEmail: text('created_by_email').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(userSessions),
}));

export const clientsRelations = relations(clients, ({ many }) => ({
  contacts: many(clientContacts),
  followUps: many(clientFollowUps),
}));

export const clientContactsRelations = relations(clientContacts, ({ one }) => ({
  client: one(clients, {
    fields: [clientContacts.clientId],
    references: [clients.id],
  }),
}));

export const clientFollowUpsRelations = relations(clientFollowUps, ({ one }) => ({
  client: one(clients, {
    fields: [clientFollowUps.clientId],
    references: [clients.id],
  }),
}));
