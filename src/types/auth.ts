export type CompanyId = 'apex_precision' | 'nimsme_clusters';

export interface CompanyInfo {
  id: CompanyId;
  name: string;
  tagline: string;
  badge: string;
}

export interface DemoUser {
  id: string;
  companyId: CompanyId;
  name: string;
  title: string;
  role: string;
  outletId: string;
  outletName: string;
  description: string;
  canConfigureSystem: boolean;
  badgeColor: string;
}

export const COMPANIES: CompanyInfo[] = [
  {
    id: 'apex_precision',
    name: 'Apex Precision Fasteners',
    tagline: 'CNC Manufacturing, POs, Assets & Multi-Outlet Sales',
    badge: 'MFG',
  },
  {
    id: 'nimsme_clusters',
    name: 'ni-msme Artisan Clusters',
    tagline: 'Mothkur Handloom & Pembarthy Metalware Regional Ops',
    badge: 'CLU',
  },
];

export const DEMO_USERS: DemoUser[] = [
  // 1. Apex Precision Fasteners
  {
    id: 'usr_admin',
    companyId: 'apex_precision',
    name: 'Aarav Mehta',
    title: 'Plant Operations Admin',
    role: 'admin',
    outletId: 'HQ',
    outletName: 'Apex HQ (All Outlets)',
    description:
      'Full Control Tower access, .omd Studio, Visual DB Flow, PO & Asset oversight, and cross-outlet rollups.',
    canConfigureSystem: true,
    badgeColor: 'bg-indigo-600',
  },
  {
    id: 'usr_owner',
    companyId: 'apex_precision',
    name: 'Vikram Patel',
    title: 'Owner / Finance & CA',
    role: 'owner',
    outletId: 'OUTLET-A',
    outletName: 'Plant A — Pune Chakan',
    description:
      'Unmasked costs/PII, approves static price/supplier changes, tracks POs & payments, and exports Tally XML.',
    canConfigureSystem: false,
    badgeColor: 'bg-emerald-600',
  },
  {
    id: 'usr_sup_a',
    companyId: 'apex_precision',
    name: 'Ramesh Nair',
    title: 'Floor Supervisor (Plant A)',
    role: 'floor_supervisor',
    outletId: 'OUTLET-A',
    outletName: 'Plant A — Pune Chakan',
    description:
      'Operates 2D Control Tower, logs batches via quick tap/shorthand & updates machine status. Restricted to Plant A.',
    canConfigureSystem: false,
    badgeColor: 'bg-amber-600',
  },
  {
    id: 'usr_mgr_b',
    companyId: 'apex_precision',
    name: 'Priya Deshmukh',
    title: 'Outlet B Manager / Sales',
    role: 'outlet_manager',
    outletId: 'OUTLET-B',
    outletName: 'Outlet B — Nashik Depot',
    description:
      'Strict tenant wall: sees and updates ONLY Outlet B sales & expenses. Factory modules hidden.',
    canConfigureSystem: false,
    badgeColor: 'bg-sky-600',
  },

  // 2. ni-msme Artisan Clusters (Mothkur Handloom + Pembarthy Metalware)
  {
    id: 'cl_regional_mgr',
    companyId: 'nimsme_clusters',
    name: 'Srinivas Rao',
    title: 'ni-msme Regional Cluster Manager',
    role: 'admin',
    outletId: 'HQ',
    outletName: 'ni-msme Region (Mothkur + Pembarthy)',
    description:
      'Audits & enters paper-note data for BOTH Mothkur Handloom & Pembarthy Metalware via visual Control Tower & Notebook Register.',
    canConfigureSystem: true,
    badgeColor: 'bg-indigo-600',
  },
  {
    id: 'cl_mothkur',
    companyId: 'nimsme_clusters',
    name: 'Lakshmi Devi',
    title: 'Mothkur Handloom Lead',
    role: 'cluster_lead',
    outletId: 'MOTHKUR_HANDLOOM',
    outletName: 'Mothkur Handloom Cluster (22 Weavers)',
    description:
      'Strict cluster wall: manages ONLY Mothkur pit looms, threads/dyes, handloom sarees & outlet sales. Never sees Pembarthy.',
    canConfigureSystem: false,
    badgeColor: 'bg-teal-600',
  },
  {
    id: 'cl_pembarthy',
    companyId: 'nimsme_clusters',
    name: 'Narasimha Chary',
    title: 'Pembarthy Metalware Lead',
    role: 'cluster_lead',
    outletId: 'PEMBARTHY_METALWARE',
    outletName: 'Pembarthy Metalware Cluster (24 Artisans)',
    description:
      'Strict cluster wall: manages ONLY Pembarthy brass/copper sheets, lathes/buffers, handicrafts & bulk orders. Never sees Mothkur.',
    canConfigureSystem: false,
    badgeColor: 'bg-amber-600',
  },
];
