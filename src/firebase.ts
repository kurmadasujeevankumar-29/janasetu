import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  type APDistrictRecord,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintRecord,
  type ComplaintStage,
  type DepartmentRecord,
  type EvidenceSource,
  type JurisdictionLevel,
  type LanguageCode,
  type NotificationRecord,
  type OfficialContactRecord,
  type PublicTrackingRecord,
  type RoutingLogRecord,
  type SubmissionChannelType,
  type UserProfile,
  type VerificationStatus,
  OperationType,
  type FirestoreErrorInfo,
} from './types';
import { INITIAL_ADMIN_EMAIL, FIELD_LIMITS } from './constants';
import {
  AP_26_DISTRICTS,
  VERIFIED_OFFICIAL_CONTACTS,
  resolveOfficialRoute,
} from './data/apRoutingDatabase';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Required startup connection check (verifies connectivity without blocking UI)
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client appears offline.');
    }
  }
}
void testConnection();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatTimestamp(value: unknown): string {
  if (!value) return 'Just now';
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleString();
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const secs = Number((value as { seconds: number }).seconds);
    return new Date(secs * 1000).toLocaleString();
  }
  return 'Just now';
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  await ensureUserProfile(user);
  return user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (user.emailVerified && user.email?.toLowerCase() === INITIAL_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(user: User, preferredLanguage: LanguageCode = 'en'): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || 'Citizen User').slice(0, FIELD_LIMITS.displayNameMax),
        email: (user.email || '').slice(0, FIELD_LIMITS.emailMax),
        preferredLanguage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserLanguage(uid: string, preferredLanguage: LanguageCode): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as UserProfile;
    await updateDoc(ref, {
      displayName: (data.displayName || 'Citizen User').slice(0, FIELD_LIMITS.displayNameMax),
      preferredLanguage,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createComplaintAtomic(payload: {
  complaintCode: string;
  govRegistrationId?: string;
  citizenName: string;
  category: ComplaintCategory;
  department: string;
  priority: ComplaintPriority;
  confidence: number;
  location: string;
  generalArea: string;
  summary: string;
  rawTranscript: string;
  recommendedAction: string;
  language: LanguageCode;
  aiEngine: string;
  isDemo: boolean;
  districtCode?: string;
  districtName?: string;
  jurisdictionLevel?: JurisdictionLevel;
  mandalOrMunicipality?: string;
  ward?: string;
  responsibleOffice?: string;
  submissionChannel?: SubmissionChannelType;
  portalUrl?: string;
  helpline?: string;
  contactVerificationStatus?: VerificationStatus;
  evidenceSource?: EvidenceSource;
  photoHash?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  fraudRiskScore?: number;
  duplicateOfCode?: string;
}): Promise<ComplaintRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with Google before submitting a complaint.');
  }

  const code = payload.complaintCode.trim().toUpperCase();
  if (!FIELD_LIMITS.codePattern.test(code)) {
    throw new Error('Invalid complaint code format.');
  }

  const complaintRef = doc(db, 'complaints', code);
  const trackingRef = doc(db, 'publicTracking', code);
  const notifId = `notif_${code}_${Date.now()}`;
  const notifRef = doc(db, 'notifications', notifId);

  const initialStatus: ComplaintStage = 'Ready for submission';
  const remarksText = (payload.isDemo
    ? 'Prepared via DEMO simulation. Submit on verified official portal to get a Government Registration ID.'
    : 'Verified & routed by JANASETU AI. Not yet registered on external government portal.'
  ).slice(0, FIELD_LIMITS.remarksMax);

  const complaintDoc = {
    complaintCode: code,
    govRegistrationId: (payload.govRegistrationId || '').slice(0, FIELD_LIMITS.govRegIdMax),
    ownerUid: user.uid,
    citizenName: payload.citizenName.slice(0, FIELD_LIMITS.citizenNameMax) || 'Citizen User',
    category: payload.category,
    department: payload.department.slice(0, 160),
    priority: payload.priority,
    confidence: Math.max(0, Math.min(1, Number(payload.confidence) || 0.85)),
    location: payload.location.slice(0, FIELD_LIMITS.locationMax),
    summary: payload.summary.slice(0, FIELD_LIMITS.summaryMax),
    rawTranscript: payload.rawTranscript.slice(0, FIELD_LIMITS.rawTranscriptMax),
    recommendedAction: payload.recommendedAction.slice(0, FIELD_LIMITS.recommendedActionMax),
    language: payload.language,
    aiEngine: payload.aiEngine.slice(0, FIELD_LIMITS.aiEngineMax),
    status: initialStatus,
    estimatedResolution: '',
    remarks: remarksText,
    isDemo: Boolean(payload.isDemo),
    districtCode: (payload.districtCode || 'STATE').slice(0, 20),
    districtName: (payload.districtName || 'Andhra Pradesh (Statewide)').slice(0, 100),
    jurisdictionLevel: payload.jurisdictionLevel || 'district',
    mandalOrMunicipality: (payload.mandalOrMunicipality || '').slice(0, 160),
    ward: (payload.ward || '').slice(0, 20),
    responsibleOffice: (payload.responsibleOffice || '').slice(0, 200),
    submissionChannel: payload.submissionChannel || 'portal',
    portalUrl: (payload.portalUrl || 'https://meekosam.ap.gov.in/').slice(0, FIELD_LIMITS.portalUrlMax),
    helpline: (payload.helpline || '1100').slice(0, 60),
    contactVerificationStatus: payload.contactVerificationStatus || 'VERIFIED',
    evidenceSource: payload.evidenceSource || 'none',
    photoHash: (payload.photoHash || '').slice(0, FIELD_LIMITS.photoHashMax),
    gpsLat: typeof payload.gpsLat === 'number' ? payload.gpsLat : null,
    gpsLng: typeof payload.gpsLng === 'number' ? payload.gpsLng : null,
    gpsAccuracy: typeof payload.gpsAccuracy === 'number' ? payload.gpsAccuracy : null,
    fraudRiskScore: typeof payload.fraudRiskScore === 'number' ? Math.max(0, Math.min(100, Math.round(payload.fraudRiskScore))) : 50,
    duplicateOfCode: (payload.duplicateOfCode || '').slice(0, 30),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const trackingDoc = {
    complaintCode: code,
    govRegistrationId: complaintDoc.govRegistrationId,
    category: payload.category,
    department: complaintDoc.department,
    priority: payload.priority,
    generalArea: payload.generalArea.slice(0, 120) || payload.location.slice(0, 80),
    districtCode: complaintDoc.districtCode,
    districtName: complaintDoc.districtName,
    jurisdictionLevel: complaintDoc.jurisdictionLevel,
    responsibleOffice: complaintDoc.responsibleOffice,
    portalUrl: complaintDoc.portalUrl,
    helpline: complaintDoc.helpline,
    contactVerificationStatus: complaintDoc.contactVerificationStatus,
    evidenceSource: complaintDoc.evidenceSource,
    gpsVerified: complaintDoc.gpsLat !== null && complaintDoc.gpsLng !== null,
    status: initialStatus,
    estimatedResolution: '',
    remarks: remarksText,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const notifDoc = {
    recipientUid: user.uid,
    complaintCode: code,
    title: `Grievance Prepared (${code})`.slice(0, FIELD_LIMITS.notifTitleMax),
    message: `Routed to ${complaintDoc.department} (${complaintDoc.districtName}). Ready for submission.`.slice(0, FIELD_LIMITS.notifMessageMax),
    read: false,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(complaintRef, complaintDoc);
    batch.set(trackingRef, trackingDoc);
    batch.set(notifRef, notifDoc);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `complaints/${code}`);
  }

  return {
    id: code,
    ...complaintDoc,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function recordGovtRegistrationId(
  code: string,
  govRegistrationId: string,
): Promise<void> {
  const safeId = govRegistrationId.trim().slice(0, FIELD_LIMITS.govRegIdMax);
  if (!safeId) throw new Error('Enter the official acknowledgement ID received from the portal.');
  const batch = writeBatch(db);
  const nextStatus: ComplaintStage = 'Government acknowledgement received';
  const remarks = `Official government acknowledgement ID recorded: ${safeId}`.slice(0, FIELD_LIMITS.remarksMax);
  batch.update(doc(db, 'complaints', code), {
    govRegistrationId: safeId,
    status: nextStatus,
    remarks,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'publicTracking', code), {
    govRegistrationId: safeId,
    status: nextStatus,
    remarks,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `complaints/${code}`);
  }
}

export async function lookupPublicTracking(rawCode: string): Promise<PublicTrackingRecord | null> {
  const code = rawCode.trim().toUpperCase();
  if (!FIELD_LIMITS.codePattern.test(code)) {
    return null;
  }
  const path = `publicTracking/${code}`;
  try {
    const snap = await getDoc(doc(db, 'publicTracking', code));
    if (!snap.exists()) return null;
    return snap.data() as PublicTrackingRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function getEpochMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

export function subscribeUserComplaints(
  uid: string,
  onData: (items: ComplaintRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'complaints';
  const q = query(collection(db, path), where('ownerUid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ComplaintRecord[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ComplaintRecord, 'id'>),
        }))
        .sort((a, b) => getEpochMs(b.createdAt) - getEpochMs(a.createdAt));
      onData(items);
    },
    (error) => {
      console.error('User complaints subscription error:', error);
      onError?.(error);
    },
  );
}

export function subscribeAllComplaintsAdmin(
  onData: (items: ComplaintRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'complaints';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ComplaintRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ComplaintRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      console.error('Admin complaints subscription error:', error);
      onError?.(error);
    },
  );
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: NotificationRecord[]) => void,
): Unsubscribe {
  const path = 'notifications';
  const q = query(collection(db, path), where('recipientUid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationRecord[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationRecord, 'id'>),
        }))
        .sort((a, b) => getEpochMs(b.createdAt) - getEpochMs(a.createdAt));
      onData(items);
    },
    (error) => {
      console.error('Notifications subscription error:', error);
    },
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function markAllNotificationsRead(notifications: NotificationRecord[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function adminUpdateComplaint(params: {
  complaint: ComplaintRecord;
  status: ComplaintStage;
  govRegistrationId?: string;
  department: string;
  priority: ComplaintPriority;
  estimatedResolution: string;
  remarks: string;
}): Promise<void> {
  const { complaint, status, govRegistrationId, department, priority, estimatedResolution, remarks } = params;
  const code = complaint.complaintCode;
  const safeEst = estimatedResolution.trim().slice(0, FIELD_LIMITS.estimatedResolutionMax);
  const safeRemarks = (remarks.trim() || `Status updated to ${status}.`).slice(0, FIELD_LIMITS.remarksMax);
  const safeGovId = (govRegistrationId ?? complaint.govRegistrationId ?? '').trim().slice(0, FIELD_LIMITS.govRegIdMax);

  const complaintRef = doc(db, 'complaints', code);
  const trackingRef = doc(db, 'publicTracking', code);
  const notifId = `notif_${code}_${Date.now()}`;
  const notifRef = doc(db, 'notifications', notifId);

  try {
    const batch = writeBatch(db);
    batch.update(complaintRef, {
      status,
      govRegistrationId: safeGovId,
      department: department.slice(0, 160),
      priority,
      estimatedResolution: safeEst,
      remarks: safeRemarks,
      updatedAt: serverTimestamp(),
    });
    batch.update(trackingRef, {
      status,
      govRegistrationId: safeGovId,
      department: department.slice(0, 160),
      priority,
      estimatedResolution: safeEst,
      remarks: safeRemarks,
      updatedAt: serverTimestamp(),
    });
    batch.set(notifRef, {
      recipientUid: complaint.ownerUid,
      complaintCode: code,
      title: (status === 'Resolved' || status === 'Issue Resolved' ? `Issue Resolved (${code})` : `Status Updated (${code})`).slice(0, FIELD_LIMITS.notifTitleMax),
      message: `${department} marked status as "${status}".`.slice(0, FIELD_LIMITS.notifMessageMax),
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `complaints/${code}`);
  }
}

export async function adminDeleteComplaint(code: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'complaints', code));
    batch.delete(doc(db, 'publicTracking', code));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `complaints/${code}`);
  }
}

// ---------------------------------------------------------------------------
// AP 26 Districts, Departments, Official Contacts & Audit Logs CRUD
// ---------------------------------------------------------------------------
export async function logRoutingAudit(entry: {
  actionType: RoutingLogRecord['actionType'];
  targetId: string;
  summary: string;
  status: RoutingLogRecord['status'];
}): Promise<void> {
  const actorEmail = auth.currentUser?.email || 'system';
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'routingLogs', id), {
      actionType: entry.actionType,
      targetId: entry.targetId.slice(0, 128),
      summary: entry.summary.slice(0, 500),
      status: entry.status,
      actorEmail: actorEmail.slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not write routing audit log:', err);
  }
}

export async function listRoutingLogs(): Promise<RoutingLogRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'routingLogs'), orderBy('createdAt', 'desc'), limit(80)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RoutingLogRecord, 'id'>),
    }));
  } catch {
    return [];
  }
}

export async function listAdminOfficialContacts(): Promise<OfficialContactRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'officialContacts'), limit(200)));
    return snap.docs.map((d) => d.data() as OfficialContactRecord);
  } catch {
    return [];
  }
}

export async function listVerifiedOfficialContactsPublic(): Promise<OfficialContactRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'officialContacts'),
        where('verificationStatus', '==', 'VERIFIED'),
        where('active', '==', true),
        limit(200),
      ),
    );
    return snap.docs.map((d) => d.data() as OfficialContactRecord);
  } catch {
    return [];
  }
}

export async function saveOfficialContactAdmin(contact: OfficialContactRecord): Promise<void> {
  const safeId = contact.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  if (!safeId) throw new Error('Invalid contact ID.');
  try {
    await setDoc(doc(db, 'officialContacts', safeId), {
      ...contact,
      id: safeId,
    });
    await logRoutingAudit({
      actionType: contact.verificationStatus === 'VERIFIED' ? 'contact_verified' : 'contact_updated',
      targetId: safeId,
      summary: `${contact.officeName} (${contact.districtCode}) saved as ${contact.verificationStatus}, active=${contact.active}.`,
      status: 'SUCCESS',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `officialContacts/${safeId}`);
  }
}

export async function deleteOfficialContactAdmin(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'officialContacts', id));
    await logRoutingAudit({
      actionType: 'contact_deactivated',
      targetId: id,
      summary: `Removed official contact record ${id}.`,
      status: 'SUCCESS',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `officialContacts/${id}`);
  }
}

export async function listAPDistrictsDb(): Promise<APDistrictRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'apDistricts'), limit(60)));
    return snap.docs.map((d) => d.data() as APDistrictRecord);
  } catch {
    return [];
  }
}

export async function saveAPDistrictAdmin(district: APDistrictRecord): Promise<void> {
  const safeCode = district.districtCode.replace(/[^A-Z0-9\-]/g, '').slice(0, 20);
  try {
    await setDoc(doc(db, 'apDistricts', safeCode), {
      ...district,
      districtCode: safeCode,
    });
    await logRoutingAudit({
      actionType: 'district_updated',
      targetId: safeCode,
      summary: `District ${district.name} (${safeCode}) updated — DISCOM ${district.discom}.`,
      status: 'SUCCESS',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `apDistricts/${safeCode}`);
  }
}

export async function seedAP26DistrictsAndContactsAdmin(): Promise<{ districts: number; contacts: number }> {
  let dCount = 0;
  let cCount = 0;
  const batch = writeBatch(db);
  for (const d of AP_26_DISTRICTS) {
    batch.set(doc(db, 'apDistricts', d.districtCode), d);
    dCount += 1;
  }
  for (const c of VERIFIED_OFFICIAL_CONTACTS) {
    batch.set(doc(db, 'officialContacts', c.id), c);
    cCount += 1;
  }
  await batch.commit();
  await logRoutingAudit({
    actionType: 'district_updated',
    targetId: 'AP_26_DISTRICTS',
    summary: `Synced ${dCount} AP districts and ${cCount} verified official portals/contacts to Firestore.`,
    status: 'SUCCESS',
  });
  return { districts: dCount, contacts: cCount };
}

export async function listDepartmentsDb(): Promise<DepartmentRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'departments'), limit(50)));
    return snap.docs.map((d) => d.data() as DepartmentRecord);
  } catch {
    return [];
  }
}

export async function saveDepartmentAdmin(dept: DepartmentRecord): Promise<void> {
  const safeId = dept.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
  try {
    await setDoc(doc(db, 'departments', safeId), {
      ...dept,
      id: safeId,
      updatedAt: serverTimestamp(),
    });
    await logRoutingAudit({
      actionType: 'department_updated',
      targetId: safeId,
      summary: `Department mapping updated for ${dept.category} → ${dept.departmentName}.`,
      status: 'SUCCESS',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `departments/${safeId}`);
  }
}

export async function listAdmins(): Promise<{ uid: string; email: string; role: string; department: string }[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => ({
      uid: d.id,
      ...(d.data() as { email: string; role: string; department: string }),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function addAdminRole(uid: string, email: string, department: string): Promise<void> {
  const cleanUid = uid.trim();
  if (!FIELD_LIMITS.idPattern.test(cleanUid)) {
    throw new Error('Invalid Firebase UID format.');
  }
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: email.trim().slice(0, FIELD_LIMITS.emailMax),
      role: 'admin',
      department: department.trim().slice(0, 160) || 'Municipal Administration',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${cleanUid}`);
  }
}

export async function removeAdminRole(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${uid}`);
  }
}

export async function seedSampleCasesAdmin(): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required.');

  const samples: {
    complaintCode: string;
    category: ComplaintCategory;
    priority: ComplaintPriority;
    location: string;
    summary: string;
    rawTranscript: string;
  }[] = [
    {
      complaintCode: 'JSA-2026-VSP1',
      category: 'Drainage and sewage',
      priority: 'High',
      location: 'MVP Colony, Ward 18, Visakhapatnam',
      summary: 'DEMO: Overflowing sewage drainage near MVP Colony Sector 5.',
      rawTranscript: 'Heavy sewage water overflowing near MVP Colony main road drainage.',
    },
    {
      complaintCode: 'JSA-2026-NTR1',
      category: 'Drinking water supply',
      priority: 'High',
      location: 'Benz Circle, Vijayawada, NTR',
      summary: 'DEMO: Drinking water pipeline leakage causing wastage near Benz Circle.',
      rawTranscript: 'Major drinking water pipe leaking since morning at Benz Circle, Vijayawada.',
    },
    {
      complaintCode: 'JSA-2026-GNT1',
      category: 'Electricity and streetlights',
      priority: 'Critical',
      location: 'Brodipet 4th Lane, Guntur',
      summary: 'DEMO: Sparking transformer feeder line and power outage.',
      rawTranscript: 'Transformer sparking on Brodipet 4th lane Guntur with frequent power cuts.',
    },
    {
      complaintCode: 'JSA-2026-TPT1',
      category: 'Road damage and potholes',
      priority: 'High',
      location: 'Renigunta Road, Tirupati',
      summary: 'DEMO: Deep water-logged potholes obstructing ambulance & traffic movement.',
      rawTranscript: 'Large dangerous potholes near Renigunta Road junction in Tirupati.',
    },
    {
      complaintCode: 'JSA-2026-KKD1',
      category: 'Road damage and potholes',
      priority: 'Medium',
      location: 'Bhanugudi Junction, Kakinada',
      summary: 'DEMO: Damaged road surface after rainfall at Bhanugudi Junction.',
      rawTranscript: 'Road completely damaged near Bhanugudi Junction Kakinada.',
    },
    {
      complaintCode: 'JSA-2026-ATP1',
      category: 'Drainage and sewage',
      priority: 'High',
      location: 'Clock Tower Road, Anantapur',
      summary: 'DEMO: Blocked roadside storm drain causing water stagnation.',
      rawTranscript: 'Storm water drain clogged and smelling badly near Clock Tower Anantapur.',
    },
  ];

  let added = 0;
  for (const s of samples) {
    const existingSnap = await getDoc(doc(db, 'complaints', s.complaintCode));
    if (existingSnap.exists()) continue;

    const routing = resolveOfficialRoute({ category: s.category, locationText: s.location });
    const batch = writeBatch(db);
    batch.set(doc(db, 'complaints', s.complaintCode), {
      complaintCode: s.complaintCode,
      govRegistrationId: '',
      ownerUid: user.uid,
      citizenName: 'AP Sample Citizen (DEMO)',
      category: s.category,
      department: routing.department,
      priority: s.priority,
      confidence: 0.94,
      location: s.location,
      summary: s.summary,
      rawTranscript: s.rawTranscript,
      recommendedAction: 'Routed to verified official channel for field inspection.',
      language: 'en',
      aiEngine: 'DEMO AP Routing Test',
      status: 'Ready for submission',
      estimatedResolution: '',
      remarks: 'Sample AP 6-city routing test complaint loaded by admin.',
      isDemo: true,
      districtCode: routing.districtCode,
      districtName: routing.districtName,
      jurisdictionLevel: routing.jurisdictionLevel,
      mandalOrMunicipality: routing.mandalOrMunicipality,
      ward: routing.ward,
      responsibleOffice: routing.responsibleOffice,
      submissionChannel: routing.submissionChannel,
      portalUrl: routing.portalUrl,
      helpline: routing.helpline,
      contactVerificationStatus: routing.verificationStatus,
      evidenceSource: 'none',
      photoHash: '',
      gpsLat: null,
      gpsLng: null,
      gpsAccuracy: null,
      fraudRiskScore: 50,
      duplicateOfCode: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'publicTracking', s.complaintCode), {
      complaintCode: s.complaintCode,
      govRegistrationId: '',
      category: s.category,
      department: routing.department,
      priority: s.priority,
      generalArea: `${routing.mandalOrMunicipality}, ${routing.districtName}`.slice(0, 120),
      districtCode: routing.districtCode,
      districtName: routing.districtName,
      jurisdictionLevel: routing.jurisdictionLevel,
      responsibleOffice: routing.responsibleOffice,
      portalUrl: routing.portalUrl,
      helpline: routing.helpline,
      contactVerificationStatus: routing.verificationStatus,
      evidenceSource: 'none',
      gpsVerified: false,
      status: 'Ready for submission',
      estimatedResolution: '',
      remarks: 'Sample AP 6-city routing test complaint loaded by admin.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    added += 1;
  }
  return added;
}
