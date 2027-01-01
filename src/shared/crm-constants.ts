import { z } from 'zod';

export const CLIENT_TYPES = [
  'Hospital Owner',
  'Doctor',
  'Surgeon',
  'Administrator',
  'Clinic Owner',
  'Other',
] as const;

export const HOSPITAL_TYPES = [
  'Multi-specialty',
  'General',
  'Private',
  'Government',
  'Clinic',
  'Other',
] as const;

export const LEAD_PRIORITIES = ['High', 'Medium', 'Low'] as const;

export const SALES_STATUSES = [
  'New',
  'Interested',
  'Demo Scheduled',
  'Negotiation',
  'Converted',
  'Not Interested',
] as const;

export const FOLLOW_UP_STATUSES = [
  'Pending',
  'Completed',
  'Rescheduled',
  'Overdue',
  'Not Required',
] as const;

export const FOLLOW_UP_ENTRY_TYPES = [
  'Call',
  'WhatsApp',
  'Email',
  'Meeting',
  'Demo',
  'Note',
  'Status Change',
] as const;

export const USER_ROLES = ['admin', 'manager', 'sales', 'viewer'] as const;

export const BUDGET_RANGES = [
  'Under ₹50,000',
  '₹50,000 – ₹1,50,000',
  '₹1,50,000 – ₹3,00,000',
  '₹3,00,000 – ₹5,00,000',
  '₹5,00,000 – ₹10,00,000',
  'Above ₹10,00,000',
  'To Be Discussed',
] as const;

export const HMS_FEATURES = [
  'OPD & Appointment Management',
  'IPD & Bed Management',
  'EMR / Electronic Medical Records',
  'Billing & GST Invoicing',
  'Pharmacy & Inventory',
  'Laboratory / LIS Integration',
  'Radiology / PACS',
  'Operation Theatre (OT) Scheduling',
  'TPA / Insurance Claims',
  'HR & Doctor Payroll',
  'Patient Portal / Mobile App',
  'WhatsApp / SMS Reminders',
  'ABDM / ABHA Compliance',
  'Multi-Branch Analytics',
] as const;

export type ClientType = (typeof CLIENT_TYPES)[number];
export type HospitalType = (typeof HOSPITAL_TYPES)[number];
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];
export type SalesStatus = (typeof SALES_STATUSES)[number];
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
export type FollowUpEntryType = (typeof FOLLOW_UP_ENTRY_TYPES)[number];
export type UserRole = (typeof USER_ROLES)[number];

export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeDateInput(val: string | null | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export const optionalString = (max = 2000) =>
  z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined) return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((v) => v === null || v.length <= max, {
      message: `Must be at most ${max} characters`,
    });

export const optionalInt = (max = 100000) =>
  z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === '') return null;
      const num = typeof v === 'number' ? v : Number(String(v).trim());
      if (!Number.isFinite(num)) return null;
      return Math.max(0, Math.round(num));
    })
    .refine((v) => v === null || (v >= 0 && v <= max), {
      message: `Must be between 0 and ${max}`,
    });

export const contactInputSchema = z.object({
  fullName: z.string().trim().min(1, 'Contact name is required').max(150),
  designation: optionalString(120),
  mobileNumber: z.string().trim().min(6, 'Valid mobile number is required').max(30),
  whatsappNumber: optionalString(30),
  email: optionalString(180).refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    { message: 'Enter a valid email address' },
  ),
  isPrimary: z.boolean().optional().default(false),
  notes: optionalString(500),
});

export const clientCreateSchema = z.object({
  fullName: z.string().trim().min(2, 'Client full name is required').max(160),
  hospitalName: z.string().trim().min(2, 'Hospital or clinic name is required').max(200),
  mobileNumber: z.string().trim().min(7, 'Valid mobile number is required').max(30),
  whatsappNumber: optionalString(30),
  email: optionalString(180).refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    { message: 'Enter a valid email address' },
  ),
  city: z.string().trim().min(2, 'City is required').max(120),
  state: optionalString(120),
  completeAddress: optionalString(600),
  clientType: z.enum(CLIENT_TYPES).default('Hospital Owner'),
  hospitalType: z.enum(HOSPITAL_TYPES).default('Multi-specialty'),
  numberOfBeds: optionalInt(50000),
  numberOfDoctors: optionalInt(20000),
  currentSoftware: optionalString(200),
  hmsRequirements: optionalString(3000),
  interestedFeatures: z.array(z.string().trim().max(120)).max(30).optional().default([]),
  budgetRange: optionalString(120),
  discussionNotes: optionalString(4000),
  meetingDate: optionalString(30),
  leadSource: z.string().trim().min(1).max(120).optional().default('I-Hub Event'),
  assignedTo: optionalString(150),
  assignedUserId: z.number().int().positive().nullable().optional(),
  followUpDate: optionalString(30),
  followUpStatus: z.enum(FOLLOW_UP_STATUSES).optional().default('Pending'),
  leadPriority: z.enum(LEAD_PRIORITIES).optional().default('Medium'),
  salesStatus: z.enum(SALES_STATUSES).optional().default('New'),
  additionalRemarks: optionalString(3000),
  contacts: z.array(contactInputSchema).max(20).optional().default([]),
  allowDuplicate: z.boolean().optional().default(false),
});

const patchOptionalString = (max = 2000) =>
  z
    .union([z.string(), z.null()])
    .transform((v) => {
      if (v === null) return null;
      const trimmed = v.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((v) => v === null || v.length <= max, {
      message: `Must be at most ${max} characters`,
    })
    .optional();

const patchOptionalInt = (max = 100000) =>
  z
    .union([z.number(), z.string(), z.null()])
    .transform((v) => {
      if (v === null || v === '') return null;
      const num = typeof v === 'number' ? v : Number(String(v).trim());
      if (!Number.isFinite(num)) return null;
      return Math.max(0, Math.round(num));
    })
    .refine((v) => v === null || (v >= 0 && v <= max), {
      message: `Must be between 0 and ${max}`,
    })
    .optional();

export const clientUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'Client full name is required').max(160).optional(),
  hospitalName: z.string().trim().min(2, 'Hospital or clinic name is required').max(200).optional(),
  mobileNumber: z.string().trim().min(7, 'Valid mobile number is required').max(30).optional(),
  whatsappNumber: patchOptionalString(30),
  email: patchOptionalString(180).refine(
    (v) => v === undefined || v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    { message: 'Enter a valid email address' },
  ),
  city: z.string().trim().min(2, 'City is required').max(120).optional(),
  state: patchOptionalString(120),
  completeAddress: patchOptionalString(600),
  clientType: z.enum(CLIENT_TYPES).optional(),
  hospitalType: z.enum(HOSPITAL_TYPES).optional(),
  numberOfBeds: patchOptionalInt(50000),
  numberOfDoctors: patchOptionalInt(20000),
  currentSoftware: patchOptionalString(200),
  hmsRequirements: patchOptionalString(3000),
  interestedFeatures: z.array(z.string().trim().max(120)).max(30).optional(),
  budgetRange: patchOptionalString(120),
  discussionNotes: patchOptionalString(4000),
  meetingDate: patchOptionalString(30),
  leadSource: z.string().trim().min(1).max(120).optional(),
  assignedTo: patchOptionalString(150),
  assignedUserId: z.number().int().positive().nullable().optional(),
  followUpDate: patchOptionalString(30),
  followUpStatus: z.enum(FOLLOW_UP_STATUSES).optional(),
  leadPriority: z.enum(LEAD_PRIORITIES).optional(),
  salesStatus: z.enum(SALES_STATUSES).optional(),
  additionalRemarks: patchOptionalString(3000),
  expectedVersion: z.number().int().positive().optional(),
});

export const followUpCreateSchema = z.object({
  entryType: z.enum(FOLLOW_UP_ENTRY_TYPES).default('Call'),
  summary: z.string().trim().min(2, 'Summary is required').max(250),
  detailedNotes: optionalString(4000),
  outcome: optionalString(500),
  nextFollowUpDate: optionalString(30),
  followUpStatus: z.enum(FOLLOW_UP_STATUSES).optional().default('Completed'),
  updateClientSalesStatus: z.enum(SALES_STATUSES).optional(),
  updateClientPriority: z.enum(LEAD_PRIORITIES).optional(),
});

export interface ClientContactRecord {
  id: number;
  clientId: number;
  fullName: string;
  designation: string | null;
  mobileNumber: string;
  whatsappNumber: string | null;
  email: string | null;
  isPrimary: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClientFollowUpRecord {
  id: number;
  clientId: number;
  entryType: string;
  summary: string;
  detailedNotes: string | null;
  outcome: string | null;
  nextFollowUpDate: string | null;
  followUpStatus: string;
  createdByName: string;
  createdAt: string;
}

export interface ClientRecord {
  id: number;
  leadCode: string;
  fullName: string;
  hospitalName: string;
  mobileNumber: string;
  whatsappNumber: string | null;
  email: string | null;
  city: string;
  state: string | null;
  completeAddress: string | null;
  clientType: string;
  hospitalType: string;
  numberOfBeds: number | null;
  numberOfDoctors: number | null;
  currentSoftware: string | null;
  hmsRequirements: string | null;
  interestedFeatures: string[];
  budgetRange: string | null;
  discussionNotes: string | null;
  meetingDate: string | null;
  leadSource: string;
  assignedTo: string | null;
  assignedUserId: number | null;
  followUpDate: string | null;
  followUpStatus: string;
  leadPriority: string;
  salesStatus: string;
  additionalRemarks: string | null;
  version: number;
  isDeleted: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  contactCount?: number;
  followUpCount?: number;
}

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  tenantId: string;
  lastLoginAt: string | null;
  authProvider: 'password' | 'google';
}

export interface AuditLogRecord {
  id: number;
  entityType: string;
  entityId: string | null;
  action: string;
  actorEmail: string;
  actorName: string;
  summary: string;
  changes: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}
