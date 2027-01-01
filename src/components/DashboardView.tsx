import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Plus, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  formatDate,
  formatDateTime,
  getPriorityTextClass,
  getSalesStatusTextClass,
} from '../lib/formatters.ts';

interface DashboardData {
  kpis: {
    totalClients: number;
    totalHospitals: number;
    totalDoctors: number;
    highPriorityLeads: number;
    followUpsPending: number;
    demosScheduled: number;
    convertedClients: number;
    notInterestedClients: number;
    totalBedsRepresented: number;
    totalDoctorsRepresented: number;
  };
  salesFunnel: Array<{ name: string; count: number }>;
  priorityDistribution: Array<{ name: string; count: number }>;
  cityDistribution: Array<{ city: string; count: number }>;
  clientTypeDistribution: Array<{ type: string; count: number }>;
  hospitalTypeDistribution: Array<{ type: string; count: number }>;
  upcomingFollowUps: Array<{
    id: number;
    leadCode: string;
    fullName: string;
    hospitalName: string;
    city: string;
    mobileNumber: string;
    followUpDate: string | null;
    followUpStatus: string;
    leadPriority: string;
    salesStatus: string;
    assignedTo: string | null;
  }>;
  recentActivity: Array<{
    id: number;
    entityType: string;
    entityId: string | null;
    action: string;
    actorName: string;
    actorEmail: string;
    summary: string;
    createdAt: string;
  }>;
  serverTimestamp: string;
}

interface DashboardViewProps {
  refreshSignal: number;
  canWrite: boolean;
  onAddClient: () => void;
  onImportExcel: () => void;
  onOpenClient: (id: number) => void;
  onNavigateClients: (filter?: { salesStatus?: string; priority?: string; followUpStatus?: string; city?: string }) => void;
}

const FUNNEL_COLORS = ['#020B2D', '#0F2566', '#007C9C', '#12B6DA', '#067647', '#94A3B8'];

export function DashboardView({
  refreshSignal,
  canWrite,
  onAddClient,
  onImportExcel,
  onOpenClient,
  onNavigateClients,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<DashboardData>('/api/dashboard/stats')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshSignal]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#DCE6F2] bg-white rounded-xl overflow-hidden">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="p-5 border-b border-r border-[#E8F0F8]">
              <div className="h-3.5 w-28 bg-[#E8F0F8] rounded animate-pulse mb-3" />
              <div className="h-8 w-16 bg-[#DDE7F3] rounded animate-pulse" />
            </div>
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="h-72 bg-white border border-[#DCE6F2] rounded-xl animate-pulse" />
          <div className="h-72 bg-white border border-[#DCE6F2] rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-red-800 text-sm">
        <div className="font-semibold mb-1">Could not load dashboard metrics</div>
        <p>{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const { kpis } = data;
  const kpiItems = [
    {
      label: 'Total Interested Clients',
      value: kpis.totalClients,
      sub: `${kpis.totalBedsRepresented.toLocaleString('en-IN')} total beds`,
      onClick: () => onNavigateClients(),
    },
    {
      label: 'Total Hospitals',
      value: kpis.totalHospitals,
      sub: 'Excluding clinics',
      onClick: () => onNavigateClients(),
    },
    {
      label: 'Total Doctors & Surgeons',
      value: kpis.totalDoctors,
      sub: `${kpis.totalDoctorsRepresented.toLocaleString('en-IN')} across facilities`,
      onClick: () => onNavigateClients(),
    },
    {
      label: 'High Priority Leads',
      value: kpis.highPriorityLeads,
      sub: 'Immediate follow-up focus',
      accent: kpis.highPriorityLeads > 0 ? 'text-[#B42318]' : undefined,
      onClick: () => onNavigateClients({ priority: 'High' }),
    },
    {
      label: 'Follow-ups Pending',
      value: kpis.followUpsPending,
      sub: 'Scheduled or overdue',
      accent: kpis.followUpsPending > 0 ? 'text-[#B54708]' : undefined,
      onClick: () => onNavigateClients({ followUpStatus: 'Pending' }),
    },
    {
      label: 'Demos Scheduled',
      value: kpis.demosScheduled,
      sub: 'Product walkthroughs',
      accent: kpis.demosScheduled > 0 ? 'text-[#007594]' : undefined,
      onClick: () => onNavigateClients({ salesStatus: 'Demo Scheduled' }),
    },
    {
      label: 'Converted Clients',
      value: kpis.convertedClients,
      sub: kpis.totalClients > 0 ? `${Math.round((kpis.convertedClients / kpis.totalClients) * 100)}% conversion` : 'Active pipeline',
      accent: kpis.convertedClients > 0 ? 'text-[#067647]' : undefined,
      onClick: () => onNavigateClients({ salesStatus: 'Converted' }),
    },
    {
      label: 'Not Interested Clients',
      value: kpis.notInterestedClients,
      sub: 'Closed / deferred',
      onClick: () => onNavigateClients({ salesStatus: 'Not Interested' }),
    },
  ];

  const isEmpty = kpis.totalClients === 0;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.02em]">
            I-Hub Lead Overview
          </h1>
          <p className="text-[14px] text-[#52647C] mt-1">
            Centralized pipeline metrics from PostgreSQL across all authorized devices.
          </p>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onImportExcel}
              className="h-9 px-3.5 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Excel</span>
            </button>
            <button
              type="button"
              onClick={onAddClient}
              className="h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 text-[#12D9FF]" />
              <span>Add Client</span>
            </button>
          </div>
        )}
      </div>

      {/* 8-KPI Crisp Hairline Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
        {kpiItems.map((item, idx) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className={`text-left p-5 hover:bg-[#F7FBFF] transition-colors cursor-pointer ${
              idx < 4 ? 'border-b border-[#E6EEF7]' : ''
            } ${idx % 4 !== 3 ? 'lg:border-r lg:border-[#E6EEF7]' : ''} ${
              idx % 2 === 0 ? 'border-r lg:border-r border-[#E6EEF7]' : ''
            }`}
          >
            <div className="text-[12.5px] font-medium text-[#52647C] leading-snug">{item.label}</div>
            <div className={`font-display text-3xl font-bold tabular-nums mt-2 tracking-[-0.02em] ${item.accent || 'text-[#020B2D]'}`}>
              {item.value.toLocaleString('en-IN')}
            </div>
            <div className="text-[12px] text-[#7386A3] mt-1 tabular-nums">{item.sub}</div>
          </button>
        ))}
      </div>

      {/* Empty Database Prompt */}
      {isEmpty ? (
        <div className="bg-white border border-[#DCE6F2] rounded-xl p-10 text-center">
          <div className="max-w-md mx-auto">
            <h2 className="font-display text-lg font-semibold text-[#020B2D]">
              Ready for your I-Hub event leads
            </h2>
            <p className="text-[14px] text-[#52647C] mt-2 leading-relaxed">
              Your centralized PostgreSQL database is live and synchronized. Register your first hospital, doctor, or clinic lead—or bulk import an existing Excel sheet—to populate charts and follow-up schedules.
            </p>
            {canWrite && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onAddClient}
                  className="h-10 px-5 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#12D9FF]" />
                  <span>Register First Client</span>
                </button>
                <button
                  type="button"
                  onClick={onImportExcel}
                  className="h-10 px-5 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Bulk Import Excel / CSV</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Analytics Charts Row */}
          <div className="grid lg:grid-cols-12 gap-5">
            {/* Sales Pipeline Funnel */}
            <div className="lg:col-span-7 bg-white border border-[#DCE6F2] rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                    Sales Pipeline Breakdown
                  </h2>
                  <p className="text-[12.5px] text-[#647690]">Distribution of active leads by sales stage</p>
                </div>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.salesFunnel}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8F0F8" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: '#52647C', fontSize: 12 }} axisLine={{ stroke: '#DCE6F2' }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={112}
                      tick={{ fill: '#1F314F', fontSize: 12 }}
                      axisLine={{ stroke: '#DCE6F2' }}
                    />
                    <Tooltip
                      cursor={{ fill: '#F4F8FC' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #DCE6F2',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        color: '#020B2D',
                      }}
                    />
                    <Bar dataKey="count" name="Leads" radius={[0, 4, 4, 0]} barSize={22}>
                      {data.salesFunnel.map((entry, idx) => (
                        <Cell key={entry.name} fill={FUNNEL_COLORS[idx % FUNNEL_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* City-Wise Distribution */}
            <div className="lg:col-span-5 bg-white border border-[#DCE6F2] rounded-xl p-5">
              <div className="mb-4">
                <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                  City-Wise Client Distribution
                </h2>
                <p className="text-[12.5px] text-[#647690]">Top cities represented from I-Hub outreach</p>
              </div>
              {data.cityDistribution.length === 0 ? (
                <div className="h-[260px] flex items-center justify-center text-[13px] text-[#7386A3]">
                  No city records available yet.
                </div>
              ) : (
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.cityDistribution}
                      margin={{ top: 8, right: 12, left: -12, bottom: 24 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8F0F8" vertical={false} />
                      <XAxis
                        dataKey="city"
                        tick={{ fill: '#1F314F', fontSize: 11 }}
                        angle={-25}
                        textAnchor="end"
                        interval={0}
                        axisLine={{ stroke: '#DCE6F2' }}
                      />
                      <YAxis allowDecimals={false} tick={{ fill: '#52647C', fontSize: 12 }} axisLine={{ stroke: '#DCE6F2' }} />
                      <Tooltip
                        cursor={{ fill: '#F4F8FC' }}
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #DCE6F2',
                          borderRadius: '8px',
                          fontSize: '12.5px',
                        }}
                      />
                      <Bar dataKey="count" name="Clients" fill="#020B2D" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Breakdown Strip */}
          <div className="grid md:grid-cols-3 gap-5">
            <div className="bg-white border border-[#DCE6F2] rounded-xl p-5">
              <h3 className="font-display text-[14px] font-semibold text-[#020B2D] mb-3.5">Lead Priority</h3>
              <div className="space-y-3">
                {data.priorityDistribution.map((p) => {
                  const pct = kpis.totalClients > 0 ? Math.round((p.count / kpis.totalClients) * 100) : 0;
                  const barColor =
                    p.name === 'High' ? 'bg-[#B42318]' : p.name === 'Medium' ? 'bg-[#0095B8]' : 'bg-[#94A3B8]';
                  return (
                    <div key={p.name}>
                      <div className="flex items-center justify-between text-[13px] mb-1">
                        <span className="text-[#1F314F] font-medium">{p.name} Priority</span>
                        <span className="font-mono text-[12px] tabular-nums text-[#52647C]">
                          {p.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#EDF3F9] rounded-full overflow-hidden">
                        <div className={`h-full ${barColor} rounded-full`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white border border-[#DCE6F2] rounded-xl p-5">
              <h3 className="font-display text-[14px] font-semibold text-[#020B2D] mb-3.5">Client Types</h3>
              <div className="space-y-2.5">
                {data.clientTypeDistribution.map((ct) => (
                  <div key={ct.type} className="flex items-center justify-between text-[13px] py-1 border-b border-[#F0F5FA] last:border-0">
                    <span className="text-[#1F314F]">{ct.type}</span>
                    <span className="font-mono text-[12.5px] font-medium tabular-nums text-[#020B2D]">{ct.count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#DCE6F2] rounded-xl p-5">
              <h3 className="font-display text-[14px] font-semibold text-[#020B2D] mb-3.5">Facility Types</h3>
              <div className="space-y-2.5">
                {data.hospitalTypeDistribution.map((ht) => (
                  <div key={ht.type} className="flex items-center justify-between text-[13px] py-1 border-b border-[#F0F5FA] last:border-0">
                    <span className="text-[#1F314F]">{ht.type}</span>
                    <span className="font-mono text-[12.5px] font-medium tabular-nums text-[#020B2D]">{ht.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Upcoming Follow-ups & Recent Activity */}
          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6EEF7] flex items-center justify-between">
                <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                  Upcoming &amp; Pending Follow-ups
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateClients({ followUpStatus: 'Pending' })}
                  className="text-[12.5px] font-medium text-[#007594] hover:text-[#020B2D] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {data.upcomingFollowUps.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-[#7386A3]">
                  No pending follow-ups scheduled right now.
                </div>
              ) : (
                <div className="divide-y divide-[#EEF3F9]">
                  {data.upcomingFollowUps.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onOpenClient(f.id)}
                      className="w-full text-left px-5 py-3.5 hover:bg-[#F7FBFF] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#020B2D] truncate">
                          {f.hospitalName}
                        </div>
                        <div className="text-[12.5px] text-[#52647C] mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{f.fullName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{f.city}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[12px] tabular-nums">{f.mobileNumber}</span>
                        </div>
                      </div>
                      <div className="flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0.5 shrink-0">
                        <span className="font-mono text-[12px] font-medium text-[#020B2D] tabular-nums">
                          {formatDate(f.followUpDate)}
                        </span>
                        <div className="text-[12px] flex items-center gap-1.5">
                          <span className={getPriorityTextClass(f.leadPriority)}>{f.leadPriority}</span>
                          <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                          <span className={getSalesStatusTextClass(f.salesStatus)}>{f.salesStatus}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6EEF7]">
                <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                  Recent Team Activity
                </h2>
              </div>
              {data.recentActivity.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-[#7386A3]">
                  Activity logs will appear here as your team works.
                </div>
              ) : (
                <div className="divide-y divide-[#EEF3F9]">
                  {data.recentActivity.map((act) => (
                    <div key={act.id} className="px-5 py-3.5">
                      <div className="text-[13px] text-[#0F1C36] leading-snug">{act.summary}</div>
                      <div className="text-[11.5px] text-[#7386A3] mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[#52647C]">{act.actorName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatDateTime(act.createdAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
