import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  Loader2,
  MapPin,
  Play,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
  Building2,
  ClipboardList,
  ScrollText,
  FlaskConical,
} from 'lucide-react';
import {
  ALL_CATEGORIES,
  ALL_DEPARTMENTS,
  ALL_PRIORITIES,
  AP_STAGES,
} from '../constants';
import {
  type APComplaintCategory,
  type APDistrictRecord,
  type ComplaintPriority,
  type ComplaintRecord,
  type ComplaintStage,
  type DepartmentRecord,
  type JurisdictionLevel,
  type OfficialContactRecord,
  type RoutingLogRecord,
  type RoutingTestResult,
  type SubmissionChannelType,
  type VerificationStatus,
} from '../types';
import {
  AP_26_DISTRICTS,
  CATEGORY_DEFAULT_DEPT,
  LAST_SOURCE_VERIFIED_DATE,
  VERIFIED_OFFICIAL_CONTACTS,
} from '../data/apRoutingDatabase';
import {
  addAdminRole,
  adminDeleteComplaint,
  adminUpdateComplaint,
  deleteOfficialContactAdmin,
  formatTimestamp,
  listAdminOfficialContacts,
  listAdmins,
  listAPDistrictsDb,
  listDepartmentsDb,
  listRoutingLogs,
  removeAdminRole,
  saveAPDistrictAdmin,
  saveDepartmentAdmin,
  saveOfficialContactAdmin,
  seedAP26DistrictsAndContactsAdmin,
  seedSampleCasesAdmin,
} from '../firebase';
import { runRoutingTestSuite } from '../services/api';

type AdminTab = 'complaints' | 'districts' | 'departments' | 'contacts' | 'logs' | 'tests' | 'rbac';

interface AdminDashboardPageProps {
  complaints: ComplaintRecord[];
  onRefreshNotice?: (msg: string) => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({ complaints }) => {
  const [tab, setTab] = useState<AdminTab>('complaints');
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Complaint edit state
  const [editing, setEditing] = useState<ComplaintRecord | null>(null);
  const [editStatus, setEditStatus] = useState<ComplaintStage>('In progress');
  const [editGovId, setEditGovId] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editPriority, setEditPriority] = useState<ComplaintPriority>('Medium');
  const [editEst, setEditEst] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [loadingSamples, setLoadingSamples] = useState(false);

  // AP Districts & Contacts & Departments & Logs
  const [districts, setDistricts] = useState<APDistrictRecord[]>(AP_26_DISTRICTS);
  const [contacts, setContacts] = useState<OfficialContactRecord[]>(VERIFIED_OFFICIAL_CONTACTS);
  const [departments, setDepartments] = useState<DepartmentRecord[]>(() =>
    ALL_CATEGORIES.map((cat, idx) => ({
      id: `dept_${idx + 1}`,
      category: cat,
      departmentName: CATEGORY_DEFAULT_DEPT[cat],
      description: `Official Andhra Pradesh routing wing for ${cat}.`,
      defaultPortalUrl: 'https://meekosam.ap.gov.in/',
      defaultHelpline: cat === 'Electricity and streetlights' ? '1912' : '1100',
      active: true,
    })),
  );
  const [logs, setLogs] = useState<RoutingLogRecord[]>([]);
  const [syncingDb, setSyncingDb] = useState(false);

  // Add/Edit District Form
  const [dCode, setDCode] = useState('');
  const [dName, setDName] = useState('');
  const [dHq, setDHq] = useState('');
  const [dRegion, setDRegion] = useState<APDistrictRecord['region']>('Coastal');
  const [dDiscom, setDDiscom] = useState<APDistrictRecord['discom']>('APCPDCL');
  const [dPortal, setDPortal] = useState('https://');

  // Add/Edit Contact Form
  const [cId, setCId] = useState('');
  const [cDistrict, setCDistrict] = useState('AP-VSP');
  const [cLevel, setCLevel] = useState<JurisdictionLevel>('district');
  const [cDept, setCDept] = useState(ALL_DEPARTMENTS[0]);
  const [cCategory, setCCategory] = useState<APComplaintCategory>('Drainage and sewage');
  const [cOffice, setCOffice] = useState('');
  const [cDesig, setCDesig] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cHelpline, setCHelpline] = useState('1100');
  const [cPortal, setCPortal] = useState('https://meekosam.ap.gov.in/');
  const [cSource, setCSource] = useState('');
  const [cMethod, setCMethod] = useState<SubmissionChannelType>('portal');
  const [cStatus, setCStatus] = useState<VerificationStatus>('UNVERIFIED');
  const [cActive, setCActive] = useState(false);

  // Department edit
  const [deptEditing, setDeptEditing] = useState<DepartmentRecord | null>(null);

  // Test suite
  const [testRunning, setTestRunning] = useState(false);
  const [testReport, setTestReport] = useState<{
    total: number;
    passed: number;
    failed: number;
    executedAt: string;
    results: RoutingTestResult[];
  } | null>(null);

  // RBAC Admin Role Management
  const [admins, setAdmins] = useState<{ uid: string; email: string; role: string; department: string }[]>([]);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminDept, setNewAdminDept] = useState(ALL_DEPARTMENTS[0]);

  const loadAllAdminData = useCallback(async () => {
    const [adminList, dbDistricts, dbContacts, dbDepts, dbLogs] = await Promise.all([
      listAdmins().catch(() => []),
      listAPDistrictsDb().catch(() => []),
      listAdminOfficialContacts().catch(() => []),
      listDepartmentsDb().catch(() => []),
      listRoutingLogs().catch(() => []),
    ]);
    setAdmins(adminList);
    if (dbDistricts.length > 0) setDistricts(dbDistricts);
    if (dbContacts.length > 0) setContacts(dbContacts);
    if (dbDepts.length > 0) setDepartments(dbDepts);
    setLogs(dbLogs);
  }, []);

  useEffect(() => {
    void loadAllAdminData();
  }, [loadAllAdminData]);

  const openManage = (c: ComplaintRecord) => {
    setEditing(c);
    setEditStatus(c.status);
    setEditGovId(c.govRegistrationId || '');
    setEditDept(c.department);
    setEditPriority(c.priority);
    setEditEst(c.estimatedResolution || '');
    setEditRemarks(c.remarks || '');
  };

  const saveAdminUpdate = async (forceResolve = false) => {
    if (!editing || saving) return;
    setSaving(true);
    setBanner(null);
    try {
      await adminUpdateComplaint({
        complaint: editing,
        status: forceResolve ? 'Resolved' : editStatus,
        govRegistrationId: editGovId,
        department: editDept,
        priority: editPriority,
        estimatedResolution: editEst,
        remarks: editRemarks,
      });
      setBanner(`Updated ${editing.complaintCode} successfully.`);
      setEditing(null);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to update complaint.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteComplaint = async (code: string) => {
    try {
      await adminDeleteComplaint(code);
      setBanner(`Deleted ${code}.`);
      setEditing(null);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to delete complaint.');
    }
  };

  const handleSeedSamples = async () => {
    setLoadingSamples(true);
    setBanner(null);
    try {
      const count = await seedSampleCasesAdmin();
      setBanner(count > 0 ? `Loaded ${count} AP 6-city DEMO test complaint(s).` : 'Sample AP 6-city DEMO cases already exist.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to load sample cases.');
    } finally {
      setLoadingSamples(false);
    }
  };

  const handleSyncApDatabase = async () => {
    setSyncingDb(true);
    setBanner(null);
    try {
      const res = await seedAP26DistrictsAndContactsAdmin();
      setBanner(`Synced ${res.districts} AP districts and ${res.contacts} verified official contacts to Firestore.`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to sync AP database to Firestore.');
    } finally {
      setSyncingDb(false);
    }
  };

  const handleSaveDistrict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dCode.trim() || !dName.trim()) return;
    try {
      const record: APDistrictRecord = {
        districtCode: dCode.trim().toUpperCase(),
        name: dName.trim(),
        headquarters: dHq.trim() || dName.trim(),
        region: dRegion,
        discom: dDiscom,
        officialPortalUrl: dPortal.trim() || 'https://meekosam.ap.gov.in/',
        aliases: [dName.trim().toLowerCase(), (dHq || '').trim().toLowerCase()].filter(Boolean),
        mandals: [],
        centroid: { lat: 16.5, lng: 80.6 },
        lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
        verificationStatus: dPortal.startsWith('https://') ? 'VERIFIED' : 'UNVERIFIED',
      };
      await saveAPDistrictAdmin(record);
      setDCode('');
      setDName('');
      setDHq('');
      setBanner(`Saved district ${record.name} (${record.districtCode}).`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to save district.');
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cOffice.trim()) return;
    const dist = districts.find((d) => d.districtCode === cDistrict);
    const id = cId.trim() || `cnt_${cDistrict.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now()}`;
    const record: OfficialContactRecord = {
      id,
      districtCode: cDistrict,
      districtName: cDistrict === 'STATE' ? 'All 26 AP Districts' : dist?.name || cDistrict,
      jurisdictionLevel: cLevel,
      mandalOrMunicipality: dist?.majorUrbanBody || dist?.headquarters || '',
      ward: '',
      department: cDept,
      categories: [cCategory],
      officeName: cOffice.trim(),
      officerDesignation: cDesig.trim() || 'Official Grievance Desk',
      officialEmail: cEmail.trim(),
      officialPhone: cPhone.trim(),
      helpline: cHelpline.trim(),
      grievancePortalUrl: cPortal.trim() || 'https://meekosam.ap.gov.in/',
      submissionMethod: cMethod,
      sourceUrl: cSource.trim(),
      lastVerifiedDate: cStatus === 'VERIFIED' ? new Date().toISOString().slice(0, 10) : '',
      verificationStatus: cStatus,
      active: cActive,
    };
    try {
      await saveOfficialContactAdmin(record);
      setCId('');
      setCOffice('');
      setCDesig('');
      setCEmail('');
      setCPhone('');
      setCSource('');
      setBanner(`Saved contact ${record.officeName} (${record.verificationStatus}, active=${record.active}).`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to save contact.');
    }
  };

  const handleToggleContactVerification = async (c: OfficialContactRecord) => {
    const nextStatus: VerificationStatus = c.verificationStatus === 'VERIFIED' ? 'UNVERIFIED' : 'VERIFIED';
    const next: OfficialContactRecord = {
      ...c,
      verificationStatus: nextStatus,
      active: nextStatus === 'VERIFIED' ? c.active : false,
      lastVerifiedDate: nextStatus === 'VERIFIED' ? new Date().toISOString().slice(0, 10) : c.lastVerifiedDate,
    };
    try {
      await saveOfficialContactAdmin(next);
      setBanner(`Marked ${c.officeName} as ${nextStatus}.`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not update verification status.');
    }
  };

  const handleToggleContactActive = async (c: OfficialContactRecord) => {
    if (!c.active && c.verificationStatus !== 'VERIFIED') {
      setBanner('Cannot activate an UNVERIFIED contact. Verify it against an official source URL first.');
      return;
    }
    try {
      await saveOfficialContactAdmin({ ...c, active: !c.active });
      setBanner(`${!c.active ? 'Activated' : 'Deactivated'} ${c.officeName}.`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not toggle contact state.');
    }
  };

  const handleDeleteContact = async (id: string) => {
    try {
      await deleteOfficialContactAdmin(id);
      setBanner(`Deleted contact ${id}.`);
      await loadAllAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not delete contact.');
    }
  };

  const handleRunTestSuite = async () => {
    setTestRunning(true);
    try {
      const report = await runRoutingTestSuite();
      setTestReport(report);
      setBanner(`Self-test completed: ${report.passed}/${report.total} checks passed.`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not execute routing test suite.');
    } finally {
      setTestRunning(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminUid.trim() || !newAdminEmail.trim()) return;
    try {
      await addAdminRole(newAdminUid, newAdminEmail, newAdminDept);
      setNewAdminUid('');
      setNewAdminEmail('');
      await loadAllAdminData();
      setBanner('Admin role granted.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not add admin.');
    }
  };

  const handleRemoveAdmin = async (uid: string) => {
    try {
      await removeAdminRole(uid);
      await loadAllAdminData();
      setBanner('Admin role removed.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Could not remove admin.');
    }
  };

  const kpis = useMemo(() => {
    const ready = complaints.filter((c) => ['Draft', 'Ready for submission', 'Complaint Submitted', 'AI Verified', 'Forwarded to Department'].includes(c.status)).length;
    const inProgress = complaints.filter((c) => ['Submitted', 'Government acknowledgement received', 'Assigned to department', 'In progress', 'Department Reviewing', 'Work in Progress'].includes(c.status)).length;
    const resolved = complaints.filter((c) => c.status === 'Resolved' || c.status === 'Issue Resolved').length;
    const dupes = complaints.filter((c) => Boolean(c.duplicateOfCode)).length;
    return [
      ['Total', complaints.length],
      ['Ready / Draft', ready],
      ['In Progress', inProgress],
      ['Resolved', resolved],
      ['Duplicates Flagged', dupes],
    ] as [string, number][];
  }, [complaints]);

  const directVerifiedDistrictCodes = useMemo(() => {
    return new Set(
      contacts
        .filter((c) => c.districtCode !== 'STATE' && c.verificationStatus === 'VERIFIED' && c.active)
        .map((c) => c.districtCode),
    );
  }, [contacts]);

  const tabs: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'complaints', label: 'Complaints', icon: ClipboardList },
    { id: 'districts', label: 'AP 26 Districts', icon: MapPin },
    { id: 'departments', label: 'Departments', icon: Building2 },
    { id: 'contacts', label: 'Official Contacts', icon: ShieldCheck },
    { id: 'logs', label: 'Audit Logs', icon: ScrollText },
    { id: 'tests', label: 'Routing Tests', icon: FlaskConical },
    { id: 'rbac', label: 'Admin Roles', icon: UserPlus },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">JANASETU Admin Console</h1>
          <p className="text-xs text-slate-400">
            Manage complaints, 26 AP districts, verified contacts, audit logs & automated routing verification.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void handleSyncApDatabase()}
            disabled={syncingDb}
            className="px-3.5 py-2 rounded-xl border border-cyan-400/40 bg-cyan-500/10 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {syncingDb ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
            Sync 26 AP Districts to Firestore
          </button>
          <button
            onClick={() => void handleSeedSamples()}
            disabled={loadingSamples}
            className="px-3.5 py-2 rounded-xl border border-amber-400/40 bg-amber-500/10 text-xs font-semibold text-amber-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {loadingSamples ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
            Seed 6-City AP Samples
          </button>
        </div>
      </div>

      {banner && (
        <div className="glass rounded-xl px-4 py-3 text-xs text-cyan-200 flex justify-between items-center border-cyan-400/40">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 glass rounded-2xl p-1.5">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              tab === id ? 'glow-btn text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* TAB 1: COMPLAINTS & ROUTING */}
      {tab === 'complaints' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            {kpis.map(([lbl, val]) => (
              <div key={lbl} className="glass rounded-2xl p-4 sm:p-5">
                <div className="text-xs text-slate-400">{lbl}</div>
                <div className="text-2xl sm:text-3xl font-extrabold mt-1.5 text-white">{val}</div>
              </div>
            ))}
          </div>

          <div className="glass rounded-2xl p-5 overflow-x-auto">
            {complaints.length === 0 ? (
              <p className="text-center text-sm text-slate-400 py-8">
                No complaints yet. Click "Seed 6-City AP Samples" above or submit from Report Complaint.
              </p>
            ) : (
              <table className="w-full text-left text-xs min-w-[760px]">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 uppercase">
                    <th className="py-3 pr-3">JANASETU ID / Govt ID</th>
                    <th className="py-3 pr-3">Category</th>
                    <th className="py-3 pr-3">AP District</th>
                    <th className="py-3 pr-3">Department</th>
                    <th className="py-3 pr-3">Proof / Risk</th>
                    <th className="py-3 pr-3">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {complaints.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 pr-3 font-mono">
                        <div className="text-cyan-300 font-bold">
                          {c.complaintCode}
                          {c.isDemo && (
                            <span className="ml-1.5 px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px]">DEMO</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Govt: {c.govRegistrationId || 'Not registered'}
                        </div>
                        {c.duplicateOfCode && (
                          <div className="text-[10px] text-amber-300">Dup of {c.duplicateOfCode}</div>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-slate-200">{c.category}</td>
                      <td className="py-3 pr-3 text-slate-300">{c.districtName || '—'}</td>
                      <td className="py-3 pr-3 text-slate-300 max-w-[180px] truncate">{c.department}</td>
                      <td className="py-3 pr-3">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                          {c.evidenceSource || 'none'} • risk {c.fraudRiskScore ?? '—'}
                        </span>
                      </td>
                      <td className="py-3 pr-3 font-semibold text-cyan-200">{c.status}</td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => openManage(c)}
                          className="px-3 py-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-cyan-200 font-semibold cursor-pointer"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AP 26 DISTRICTS */}
      {tab === 'districts' && (
        <div className="space-y-5">
          <div className="glass rounded-2xl p-5 flex flex-wrap justify-between items-center gap-3 text-xs">
            <div>
              <div className="text-sm font-bold text-white">District Coverage Summary</div>
              <div className="text-slate-400 mt-0.5">
                {districts.length} districts registered •{' '}
                <span className="text-emerald-300 font-semibold">{directVerifiedDistrictCodes.size} with direct verified municipal/ULB contacts</span> •{' '}
                <span className="text-amber-200 font-semibold">{districts.length - directVerifiedDistrictCodes.size} using verified state/DISCOM fallback (missing direct officer contacts)</span>
              </div>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveDistrict(e)} className="glass rounded-2xl p-5 grid sm:grid-cols-6 gap-2.5 text-xs">
            <input value={dCode} onChange={(e) => setDCode(e.target.value)} placeholder="Code (e.g. AP-VSP)" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={dName} onChange={(e) => setDName(e.target.value)} placeholder="District Name" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={dHq} onChange={(e) => setDHq(e.target.value)} placeholder="Headquarters" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <select value={dRegion} onChange={(e) => setDRegion(e.target.value as APDistrictRecord['region'])} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="North Coastal">North Coastal</option>
              <option value="Coastal">Coastal</option>
              <option value="Rayalaseema">Rayalaseema</option>
            </select>
            <select value={dDiscom} onChange={(e) => setDDiscom(e.target.value as APDistrictRecord['discom'])} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="APEPDCL">APEPDCL</option>
              <option value="APCPDCL">APCPDCL</option>
              <option value="APSPDCL">APSPDCL</option>
            </select>
            <button type="submit" className="glow-btn rounded-xl py-2 px-3 font-semibold text-white cursor-pointer">
              Add / Update District
            </button>
            <input value={dPortal} onChange={(e) => setDPortal(e.target.value)} placeholder="Official Portal URL (https://...ap.gov.in/)" className="sm:col-span-6 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
          </form>

          <div className="glass rounded-2xl p-5 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">District</th>
                  <th className="py-2 pr-3">HQ</th>
                  <th className="py-2 pr-3">DISCOM</th>
                  <th className="py-2 pr-3">Direct Local Contact</th>
                  <th className="py-2 pr-3">Official Portal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {districts.map((d) => {
                  const hasDirect = directVerifiedDistrictCodes.has(d.districtCode);
                  return (
                    <tr key={d.districtCode}>
                      <td className="py-2.5 pr-3 font-mono text-cyan-300">{d.districtCode}</td>
                      <td className="py-2.5 pr-3 font-semibold text-white">{d.name}</td>
                      <td className="py-2.5 pr-3 text-slate-300">{d.headquarters}</td>
                      <td className="py-2.5 pr-3 text-slate-300">{d.discom}</td>
                      <td className="py-2.5 pr-3">
                        {hasDirect ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                            Verified Local ULB
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30">
                            Missing Direct Officer (State Fallback Active)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <a href={d.officialPortalUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                          Portal <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DEPARTMENTS */}
      {tab === 'departments' && (
        <div className="glass rounded-2xl p-5 space-y-3">
          <div className="text-sm font-bold text-white">10 Official Complaint Categories & Department Mappings</div>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            {departments.map((d) => (
              <div key={d.id} className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-white">{d.category}</span>
                  <button onClick={() => setDeptEditing(d)} className="text-cyan-300 hover:underline cursor-pointer">
                    Edit
                  </button>
                </div>
                <div className="text-cyan-200">{d.departmentName}</div>
                <div className="text-slate-400">Helpline: {d.defaultHelpline} • Portal: {d.defaultPortalUrl}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: OFFICIAL CONTACTS */}
      {tab === 'contacts' && (
        <div className="space-y-5">
          <div className="p-3.5 rounded-2xl bg-amber-950/30 border border-amber-400/30 text-xs text-amber-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <span>
              <strong>Strict Safety Rule:</strong> Never invent officer names, emails, or phone numbers. Only contacts marked <strong>VERIFIED</strong> and <strong>ACTIVE</strong> with a valid source URL are eligible for automatic routing or email forwarding.
            </span>
          </div>

          <form onSubmit={(e) => void handleSaveContact(e)} className="glass rounded-2xl p-5 grid sm:grid-cols-4 gap-2.5 text-xs">
            <select value={cDistrict} onChange={(e) => setCDistrict(e.target.value)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="STATE">STATE (All 26 Districts)</option>
              {districts.map((d) => (
                <option key={d.districtCode} value={d.districtCode}>{d.name} ({d.districtCode})</option>
              ))}
            </select>
            <select value={cLevel} onChange={(e) => setCLevel(e.target.value as JurisdictionLevel)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="district">District Level</option>
              <option value="municipal">Municipal Level</option>
              <option value="mandal">Mandal Level</option>
              <option value="village">Village Level</option>
            </select>
            <select value={cCategory} onChange={(e) => setCCategory(e.target.value as APComplaintCategory)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              {ALL_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
            </select>
            <select value={cMethod} onChange={(e) => setCMethod(e.target.value as SubmissionChannelType)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="portal">Official Portal</option>
              <option value="email">Verified Email</option>
              <option value="manual">Manual Packet</option>
            </select>
            <input value={cOffice} onChange={(e) => setCOffice(e.target.value)} placeholder="Office Name (required)" className="sm:col-span-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cDept} onChange={(e) => setCDept(e.target.value)} placeholder="Department" className="sm:col-span-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cDesig} onChange={(e) => setCDesig(e.target.value)} placeholder="Officer Designation (No fake names)" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="Verified Email (leave blank if unverified)" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="Official Phone" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cHelpline} onChange={(e) => setCHelpline(e.target.value)} placeholder="Helpline (e.g. 1100 / 1912)" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cPortal} onChange={(e) => setCPortal(e.target.value)} placeholder="Official Grievance Portal URL" className="sm:col-span-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <input value={cSource} onChange={(e) => setCSource(e.target.value)} placeholder="Verification Source URL" className="sm:col-span-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            <select value={cStatus} onChange={(e) => setCStatus(e.target.value as VerificationStatus)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-white">
              <option value="UNVERIFIED">UNVERIFIED (Blocked)</option>
              <option value="VERIFIED">VERIFIED</option>
            </select>
            <label className="flex items-center gap-2 px-3 py-2 text-slate-300">
              <input type="checkbox" checked={cActive} onChange={(e) => setCActive(e.target.checked)} />
              Active for routing
            </label>
            <button type="submit" className="sm:col-span-2 glow-btn py-2 px-4 rounded-xl font-semibold text-white cursor-pointer">
              Save Official Contact
            </button>
          </form>

          <div className="glass rounded-2xl p-5 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase">
                  <th className="py-2 pr-3">Office / District</th>
                  <th className="py-2 pr-3">Channel & Contact</th>
                  <th className="py-2 pr-3">Verified Status</th>
                  <th className="py-2 pr-3">Last Verified</th>
                  <th className="py-2 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {contacts.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-white">{c.officeName}</div>
                      <div className="text-[11px] text-slate-400">{c.districtCode} • {c.jurisdictionLevel}</div>
                    </td>
                    <td className="py-3 pr-3 text-slate-300">
                      <div>Helpline: {c.helpline || '—'}</div>
                      <div className="text-[11px] text-slate-400">{c.officialEmail || 'Portal only'}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${c.verificationStatus === 'VERIFIED' ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' : 'border-amber-400/40 bg-amber-500/15 text-amber-200'}`}>
                        {c.verificationStatus} {c.active ? '• ACTIVE' : '• INACTIVE'}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-slate-400">{c.lastVerifiedDate || 'Unverified'}</td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button onClick={() => void handleToggleContactVerification(c)} className="px-2.5 py-1 rounded-lg border border-cyan-400/40 text-[11px] text-cyan-200 cursor-pointer">
                        {c.verificationStatus === 'VERIFIED' ? 'Unverify' : 'Verify'}
                      </button>
                      <button onClick={() => void handleToggleContactActive(c)} className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] text-slate-200 cursor-pointer">
                        {c.active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => void handleDeleteContact(c.id)} className="px-2 py-1 rounded-lg border border-rose-500/40 text-rose-300 cursor-pointer">
                        <Trash2 className="w-3 h-3 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT & VERIFICATION LOGS */}
      {tab === 'logs' && (
        <div className="glass rounded-2xl p-5 space-y-3">
          <h3 className="font-bold text-sm text-white">Verification & Submission Audit Logs (Immutable)</h3>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No audit logs recorded yet. Verify a contact or attempt forwarding to generate entries.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {logs.map((l) => (
                <div key={l.id} className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-mono text-cyan-300 mr-2">{l.actionType}</span>
                    <span className="text-white">{l.summary}</span>
                    <div className="text-[10px] text-slate-500 mt-0.5">Actor: {l.actorEmail} • Target: {l.targetId}</div>
                  </div>
                  <div className="text-right">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${l.status === 'SUCCESS' ? 'bg-emerald-500/20 text-emerald-300' : l.status === 'NOT_CONFIGURED' ? 'bg-amber-500/20 text-amber-200' : 'bg-rose-500/20 text-rose-300'}`}>
                      {l.status}
                    </span>
                    <div className="text-[10px] text-slate-500 mt-1">{formatTimestamp(l.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: ROUTING SELF-TEST SUITE */}
      {tab === 'tests' && (
        <div className="glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="font-bold text-base text-white">Automated AP Routing Verification Suite</h3>
              <p className="text-xs text-slate-400">
                Tests Visakhapatnam, Vijayawada, Guntur, Tirupati, Kakinada & Anantapur across drainage, electricity, water & roads, and asserts UNVERIFIED contacts are strictly blocked.
              </p>
            </div>
            <button
              onClick={() => void handleRunTestSuite()}
              disabled={testRunning}
              className="glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run 6-City Routing Tests
            </button>
          </div>

          {testReport && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  {testReport.passed}/{testReport.total} tests passed at {new Date(testReport.executedAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[760px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase">
                      <th className="py-2 pr-2">ID</th>
                      <th className="py-2 pr-2">City</th>
                      <th className="py-2 pr-2">Category</th>
                      <th className="py-2 pr-2">District Match</th>
                      <th className="py-2 pr-2">Verified Office</th>
                      <th className="py-2 pr-2">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {testReport.results.map((r) => (
                      <tr key={r.testId}>
                        <td className="py-2 pr-2 font-mono text-cyan-300">{r.testId}</td>
                        <td className="py-2 pr-2 font-semibold text-white">{r.city}</td>
                        <td className="py-2 pr-2 text-slate-300">{r.category}</td>
                        <td className="py-2 pr-2 font-mono text-slate-300">{r.actualDistrictCode}</td>
                        <td className="py-2 pr-2 text-slate-300">{r.responsibleOffice}</td>
                        <td className="py-2 pr-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.passed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                            {r.passed ? 'PASS' : 'FAIL'}
                          </span>
                          <div className="text-[10px] text-slate-500">{r.notes}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 7: RBAC ADMIN ROLES */}
      {tab === 'rbac' && (
        <div className="glass rounded-2xl p-5 sm:p-6 space-y-4">
          <h3 className="font-bold text-base text-white flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-cyan-300" /> Admin Role Registry (RBAC)
          </h3>
          <form onSubmit={(e) => void handleAddAdmin(e)} className="grid sm:grid-cols-4 gap-2.5">
            <input value={newAdminUid} onChange={(e) => setNewAdminUid(e.target.value)} placeholder="User Firebase UID" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white" />
            <input value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} placeholder="Admin Email" className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white" />
            <select value={newAdminDept} onChange={(e) => setNewAdminDept(e.target.value)} className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white">
              {ALL_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <button type="submit" className="glow-btn py-2 px-4 rounded-xl text-xs font-semibold text-white cursor-pointer">
              Grant Admin Role
            </button>
          </form>
          {admins.length > 0 && (
            <div className="space-y-2 pt-2">
              {admins.map((a) => (
                <div key={a.uid} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs">
                  <div>
                    <span className="font-semibold text-white">{a.email}</span>
                    <span className="text-slate-400 ml-2">{a.department}</span>
                    <div className="font-mono text-[10px] text-slate-500">{a.uid}</div>
                  </div>
                  <button onClick={() => void handleRemoveAdmin(a.uid)} className="text-rose-300 hover:text-rose-200 cursor-pointer">
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manage Complaint Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="glass rounded-3xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3.5">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-lg text-white">Manage {editing.complaintCode}</h3>
              <button onClick={() => setEditing(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="text-xs text-slate-300 bg-slate-950/70 p-3 rounded-xl border border-slate-800 space-y-1">
              <div><strong>District / Jurisdiction:</strong> {editing.districtName || 'Statewide'} ({editing.jurisdictionLevel || 'district'})</div>
              <div><strong>Transcript:</strong> {editing.rawTranscript}</div>
              <div><strong>AI Engine:</strong> {editing.aiEngine} ({Math.round((editing.confidence || 0) * 100)}%)</div>
              <div><strong>Evidence:</strong> {editing.evidenceSource || 'none'} • Fraud Risk {editing.fraudRiskScore ?? '—'}/100</div>
            </div>
            <input value={editGovId} onChange={(e) => setEditGovId(e.target.value)} placeholder="Official Government Registration ID (e.g. MeeKosam/CPGRAMS ID)" className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white" />
            <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as ComplaintStage)} className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white">
              {AP_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input value={editDept} onChange={(e) => setEditDept(e.target.value)} placeholder="Assigned Department" className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white" />
            <select value={editPriority} onChange={(e) => setEditPriority(e.target.value as ComplaintPriority)} className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white">
              {ALL_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <input value={editEst} onChange={(e) => setEditEst(e.target.value)} placeholder="Estimated Resolution" className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white" />
            <textarea rows={3} value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} placeholder="Remarks..." className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-sm text-white" />
            <div className="flex flex-wrap gap-2.5">
              <button onClick={() => void saveAdminUpdate(false)} disabled={saving} className="glow-btn flex-1 py-2.5 rounded-xl font-semibold text-sm text-white cursor-pointer disabled:opacity-50">Save Update</button>
              <button onClick={() => void saveAdminUpdate(true)} disabled={saving} className="px-4 py-2.5 rounded-xl border border-emerald-400/50 bg-emerald-500/20 text-emerald-200 text-sm font-semibold cursor-pointer disabled:opacity-50">Mark Resolved</button>
              <button onClick={() => void handleDeleteComplaint(editing.complaintCode)} className="px-3 py-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Department Modal */}
      {deptEditing && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="glass rounded-3xl p-6 w-full max-w-md space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white text-sm">Edit Department Mapping</h3>
              <button onClick={() => setDeptEditing(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="text-xs text-slate-400">{deptEditing.category}</div>
            <input value={deptEditing.departmentName} onChange={(e) => setDeptEditing({ ...deptEditing, departmentName: e.target.value })} className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-xs text-white" />
            <input value={deptEditing.defaultHelpline} onChange={(e) => setDeptEditing({ ...deptEditing, defaultHelpline: e.target.value })} placeholder="Helpline" className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-xs text-white" />
            <input value={deptEditing.defaultPortalUrl} onChange={(e) => setDeptEditing({ ...deptEditing, defaultPortalUrl: e.target.value })} placeholder="Portal URL" className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-xs text-white" />
            <button
              onClick={async () => {
                await saveDepartmentAdmin(deptEditing);
                setDeptEditing(null);
                setBanner(`Updated department for ${deptEditing.category}.`);
                await loadAllAdminData();
              }}
              className="glow-btn w-full py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              Save Department
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
