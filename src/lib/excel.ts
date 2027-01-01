import ExcelJS from 'exceljs';
import type { ClientContactRecord, ClientRecord } from '../shared/crm-constants.ts';
import { sanitizeCsvCell } from './security.ts';

export const EXCEL_COLUMNS = [
  { header: 'Lead Code', key: 'leadCode', width: 15 },
  { header: 'Client Full Name', key: 'fullName', width: 24 },
  { header: 'Hospital / Clinic Name', key: 'hospitalName', width: 28 },
  { header: 'Mobile Number', key: 'mobileNumber', width: 16 },
  { header: 'WhatsApp Number', key: 'whatsappNumber', width: 16 },
  { header: 'Email Address', key: 'email', width: 26 },
  { header: 'City', key: 'city', width: 16 },
  { header: 'State', key: 'state', width: 16 },
  { header: 'Complete Address', key: 'completeAddress', width: 32 },
  { header: 'Client Type', key: 'clientType', width: 16 },
  { header: 'Hospital Type', key: 'hospitalType', width: 18 },
  { header: 'Number of Beds', key: 'numberOfBeds', width: 14 },
  { header: 'Number of Doctors', key: 'numberOfDoctors', width: 16 },
  { header: 'Current Software', key: 'currentSoftware', width: 22 },
  { header: 'HMS Requirements', key: 'hmsRequirements', width: 30 },
  { header: 'Interested Features', key: 'interestedFeatures', width: 32 },
  { header: 'Budget Range', key: 'budgetRange', width: 20 },
  { header: 'Discussion Notes', key: 'discussionNotes', width: 32 },
  { header: 'Meeting Date', key: 'meetingDate', width: 14 },
  { header: 'Lead Source', key: 'leadSource', width: 16 },
  { header: 'Assigned Team Member', key: 'assignedTo', width: 20 },
  { header: 'Follow-up Date', key: 'followUpDate', width: 14 },
  { header: 'Follow-up Status', key: 'followUpStatus', width: 16 },
  { header: 'Lead Priority', key: 'leadPriority', width: 13 },
  { header: 'Sales Status', key: 'salesStatus', width: 16 },
  { header: 'Additional Remarks', key: 'additionalRemarks', width: 28 },
  { header: 'Last Updated', key: 'updatedAt', width: 22 },
] as const;

export const IMPORT_TEMPLATE_COLUMNS = [
  'Client Full Name',
  'Hospital / Clinic Name',
  'Mobile Number',
  'WhatsApp Number',
  'Email Address',
  'City',
  'State',
  'Complete Address',
  'Client Type',
  'Hospital Type',
  'Number of Beds',
  'Number of Doctors',
  'Current Software',
  'HMS Requirements',
  'Interested Features',
  'Budget Range',
  'Discussion Notes',
  'Meeting Date',
  'Lead Source',
  'Assigned Team Member',
  'Follow-up Date',
  'Follow-up Status',
  'Lead Priority',
  'Sales Status',
  'Additional Remarks',
] as const;

export async function generateClientsWorkbook(
  clients: ClientRecord[],
  contacts: (ClientContactRecord & { hospitalName?: string; leadCode?: string })[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TAQVION HMS — I-Hub CRM';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 20 },
  ];
  summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF020B2D' } };

  const countBy = (fn: (c: ClientRecord) => boolean) => clients.filter(fn).length;
  summarySheet.addRows([
    { metric: 'Export Generated At (UTC)', value: new Date().toISOString() },
    { metric: 'Total Interested Clients', value: clients.length },
    { metric: 'High Priority Leads', value: countBy((c) => c.leadPriority === 'High') },
    { metric: 'Follow-ups Pending', value: countBy((c) => c.followUpStatus === 'Pending' || c.followUpStatus === 'Overdue') },
    { metric: 'Demos Scheduled', value: countBy((c) => c.salesStatus === 'Demo Scheduled') },
    { metric: 'Converted Clients', value: countBy((c) => c.salesStatus === 'Converted') },
    { metric: 'Not Interested Clients', value: countBy((c) => c.salesStatus === 'Not Interested') },
    { metric: 'Total Additional Contacts', value: contacts.length },
  ]);

  const sheet = workbook.addWorksheet('I-Hub Clients');
  sheet.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: EXCEL_COLUMNS.length },
  };

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF020B2D' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  for (const c of clients) {
    sheet.addRow({
      leadCode: c.leadCode,
      fullName: c.fullName,
      hospitalName: c.hospitalName,
      mobileNumber: c.mobileNumber,
      whatsappNumber: c.whatsappNumber ?? '',
      email: c.email ?? '',
      city: c.city,
      state: c.state ?? '',
      completeAddress: c.completeAddress ?? '',
      clientType: c.clientType,
      hospitalType: c.hospitalType,
      numberOfBeds: c.numberOfBeds ?? '',
      numberOfDoctors: c.numberOfDoctors ?? '',
      currentSoftware: c.currentSoftware ?? '',
      hmsRequirements: c.hmsRequirements ?? '',
      interestedFeatures: Array.isArray(c.interestedFeatures) ? c.interestedFeatures.join(', ') : '',
      budgetRange: c.budgetRange ?? '',
      discussionNotes: c.discussionNotes ?? '',
      meetingDate: c.meetingDate ?? '',
      leadSource: c.leadSource,
      assignedTo: c.assignedTo ?? '',
      followUpDate: c.followUpDate ?? '',
      followUpStatus: c.followUpStatus,
      leadPriority: c.leadPriority,
      salesStatus: c.salesStatus,
      additionalRemarks: c.additionalRemarks ?? '',
      updatedAt: c.updatedAt,
    });
  }

  const contactSheet = workbook.addWorksheet('Hospital Contacts');
  contactSheet.columns = [
    { header: 'Lead Code', key: 'leadCode', width: 15 },
    { header: 'Hospital Name', key: 'hospitalName', width: 28 },
    { header: 'Contact Name', key: 'fullName', width: 24 },
    { header: 'Designation', key: 'designation', width: 20 },
    { header: 'Mobile Number', key: 'mobileNumber', width: 16 },
    { header: 'WhatsApp Number', key: 'whatsappNumber', width: 16 },
    { header: 'Email Address', key: 'email', width: 26 },
    { header: 'Primary', key: 'isPrimary', width: 10 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];
  contactSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  contactSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF020B2D' } };

  for (const ct of contacts) {
    contactSheet.addRow({
      leadCode: ct.leadCode ?? '',
      hospitalName: ct.hospitalName ?? '',
      fullName: ct.fullName,
      designation: ct.designation ?? '',
      mobileNumber: ct.mobileNumber,
      whatsappNumber: ct.whatsappNumber ?? '',
      email: ct.email ?? '',
      isPrimary: ct.isPrimary ? 'Yes' : 'No',
      notes: ct.notes ?? '',
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function generateImportTemplateWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('I-Hub Leads Template');
  sheet.columns = IMPORT_TEMPLATE_COLUMNS.map((header) => ({
    header,
    key: header,
    width: Math.max(18, header.length + 4),
  }));
  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF020B2D' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const notesSheet = workbook.addWorksheet('Allowed Values');
  notesSheet.columns = [
    { header: 'Field', key: 'field', width: 24 },
    { header: 'Allowed Values / Format', key: 'values', width: 80 },
  ];
  notesSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  notesSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF020B2D' } };
  notesSheet.addRows([
    { field: 'Client Full Name', values: 'Required' },
    { field: 'Hospital / Clinic Name', values: 'Required' },
    { field: 'Mobile Number', values: 'Required (used for duplicate detection)' },
    { field: 'City', values: 'Required' },
    { field: 'Client Type', values: 'Hospital Owner, Doctor, Surgeon, Administrator, Clinic Owner, Other' },
    { field: 'Hospital Type', values: 'Multi-specialty, General, Private, Government, Clinic, Other' },
    { field: 'Interested Features', values: 'Comma-separated list of HMS modules' },
    { field: 'Meeting Date / Follow-up Date', values: 'YYYY-MM-DD' },
    { field: 'Follow-up Status', values: 'Pending, Completed, Rescheduled, Overdue, Not Required' },
    { field: 'Lead Priority', values: 'High, Medium, Low' },
    { field: 'Sales Status', values: 'New, Interested, Demo Scheduled, Negotiation, Converted, Not Interested' },
  ]);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function generateClientsCsv(clients: ClientRecord[]): string {
  const headerLine = EXCEL_COLUMNS.map((c) => sanitizeCsvCell(c.header)).join(',');
  const rows = clients.map((c) =>
    [
      c.leadCode,
      c.fullName,
      c.hospitalName,
      c.mobileNumber,
      c.whatsappNumber ?? '',
      c.email ?? '',
      c.city,
      c.state ?? '',
      c.completeAddress ?? '',
      c.clientType,
      c.hospitalType,
      c.numberOfBeds ?? '',
      c.numberOfDoctors ?? '',
      c.currentSoftware ?? '',
      c.hmsRequirements ?? '',
      Array.isArray(c.interestedFeatures) ? c.interestedFeatures.join('; ') : '',
      c.budgetRange ?? '',
      c.discussionNotes ?? '',
      c.meetingDate ?? '',
      c.leadSource,
      c.assignedTo ?? '',
      c.followUpDate ?? '',
      c.followUpStatus,
      c.leadPriority,
      c.salesStatus,
      c.additionalRemarks ?? '',
      c.updatedAt,
    ]
      .map(sanitizeCsvCell)
      .join(','),
  );
  return '\uFEFF' + [headerLine, ...rows].join('\r\n');
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const HEADER_ALIAS_MAP: Record<string, string> = {
  clientfullname: 'fullName',
  fullname: 'fullName',
  name: 'fullName',
  clientname: 'fullName',
  hospitalclinicname: 'hospitalName',
  hospitalname: 'hospitalName',
  hospital: 'hospitalName',
  clinicname: 'hospitalName',
  mobilenumber: 'mobileNumber',
  mobile: 'mobileNumber',
  phone: 'mobileNumber',
  phonenumber: 'mobileNumber',
  whatsappnumber: 'whatsappNumber',
  whatsapp: 'whatsappNumber',
  emailaddress: 'email',
  email: 'email',
  city: 'city',
  state: 'state',
  completeaddress: 'completeAddress',
  address: 'completeAddress',
  clienttype: 'clientType',
  hospitaltype: 'hospitalType',
  numberofbeds: 'numberOfBeds',
  beds: 'numberOfBeds',
  numberofdoctors: 'numberOfDoctors',
  doctors: 'numberOfDoctors',
  currenthospitalmanagementsoftware: 'currentSoftware',
  currentsoftware: 'currentSoftware',
  hmsrequirements: 'hmsRequirements',
  requirements: 'hmsRequirements',
  interestedfeatures: 'interestedFeatures',
  features: 'interestedFeatures',
  budgetrange: 'budgetRange',
  budget: 'budgetRange',
  clientrequirementsdiscussionnotes: 'discussionNotes',
  discussionnotes: 'discussionNotes',
  notes: 'discussionNotes',
  meetingdate: 'meetingDate',
  leadsource: 'leadSource',
  assignedteammember: 'assignedTo',
  assignedto: 'assignedTo',
  followupdate: 'followUpDate',
  followupstatus: 'followUpStatus',
  leadpriority: 'leadPriority',
  priority: 'leadPriority',
  salesstatus: 'salesStatus',
  status: 'salesStatus',
  additionalremarks: 'additionalRemarks',
  remarks: 'additionalRemarks',
};

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('text' in obj && typeof obj.text === 'string') return obj.text.trim();
    if ('result' in obj && obj.result !== undefined) return String(obj.result).trim();
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((r: { text?: string }) => r.text || '').join('').trim();
    }
    return '';
  }
  return String(val).trim();
}

export async function parseImportBuffer(
  buffer: Buffer,
  fileName: string,
): Promise<Array<{ rowNumber: number; data: Record<string, string> }>> {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.csv')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => HEADER_ALIAS_MAP[normalizeHeaderKey(h)] || '');
    const results: Array<{ rowNumber: number; data: Record<string, string> }> = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i]);
      const data: Record<string, string> = {};
      let hasAny = false;
      headers.forEach((fieldKey, idx) => {
        if (!fieldKey) return;
        const val = cells[idx] ?? '';
        if (val) hasAny = true;
        data[fieldKey] = val;
      });
      if (hasAny) {
        results.push({ rowNumber: i + 1, data });
      }
    }
    return results;
  }

  const workbook = new ExcelJS.Workbook();
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(ab);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const headerMap = new Map<number, string>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const normalized = normalizeHeaderKey(cellToString(cell.value));
    const mapped = HEADER_ALIAS_MAP[normalized];
    if (mapped) {
      headerMap.set(colNumber, mapped);
    }
  });

  const results: Array<{ rowNumber: number; data: Record<string, string> }> = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const data: Record<string, string> = {};
    let hasAny = false;
    headerMap.forEach((fieldKey, colNumber) => {
      const rawVal = cellToString(row.getCell(colNumber).value);
      if (rawVal) hasAny = true;
      data[fieldKey] = rawVal;
    });
    if (hasAny) {
      results.push({ rowNumber, data });
    }
  });

  return results;
}
