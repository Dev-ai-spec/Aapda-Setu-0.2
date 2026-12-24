import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { DisasterType, IncidentStatus, Severity } from '../types.ts';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export type SavedLocationCategory =
  | 'Staging Base'
  | 'Hospital'
  | 'Relief Shelter'
  | 'Hazard Point'
  | 'Depot';

export interface SavedLocationRecord {
  id: string;
  ownerId: string;
  placeId: string;
  label: string;
  category: SavedLocationCategory;
  notes: string;
}

export interface CloudReportRecord {
  id: string;
  ownerId: string;
  title: string;
  disasterType: DisasterType;
  severity: Severity;
  status: IncidentStatus | 'Archived';
  district: string;
  stateName: string;
  lat: number;
  lon: number;
  affectedCount: number;
  summary: string;
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 100);
    const email = (user.email || '').slice(0, 200);
    const photoURL = (user.photoURL || '').slice(0, 500);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listSavedLocations(uid: string): Promise<SavedLocationRecord[]> {
  const path = 'saved_locations';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        placeId: String(data.placeId ?? ''),
        label: String(data.label ?? ''),
        category: (data.category as SavedLocationCategory) || 'Staging Base',
        notes: String(data.notes ?? ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveLocationToCloud(
  uid: string,
  input: { placeId: string; label: string; category: SavedLocationCategory; notes: string }
): Promise<SavedLocationRecord> {
  const safeId = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `saved_locations/${safeId}`;
  const clean = {
    ownerId: uid,
    placeId: input.placeId.slice(0, 256),
    label: input.label.trim().slice(0, 160),
    category: input.category,
    notes: input.notes.trim().slice(0, 500),
  };
  try {
    await setDoc(doc(db, 'saved_locations', safeId), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: safeId, ...clean };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSavedLocation(id: string): Promise<void> {
  const path = `saved_locations/${id}`;
  try {
    await deleteDoc(doc(db, 'saved_locations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listCloudReports(uid: string): Promise<CloudReportRecord[]> {
  const path = 'cloud_reports';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? ''),
        disasterType: (data.disasterType as DisasterType) || 'Flood',
        severity: (data.severity as Severity) || 'Moderate',
        status: (data.status as IncidentStatus | 'Archived') || 'Active',
        district: String(data.district ?? ''),
        stateName: String(data.stateName ?? ''),
        lat: Number(data.lat ?? 22.5),
        lon: Number(data.lon ?? 80.5),
        affectedCount: Number(data.affectedCount ?? 0),
        summary: String(data.summary ?? ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudReport(
  uid: string,
  input: Omit<CloudReportRecord, 'id' | 'ownerId'>
): Promise<CloudReportRecord> {
  const safeId = `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `cloud_reports/${safeId}`;
  const clean = {
    ownerId: uid,
    title: input.title.trim().slice(0, 160),
    disasterType: input.disasterType,
    severity: input.severity,
    status: input.status === 'Archived' ? 'Resolved' : input.status,
    district: input.district.trim().slice(0, 120),
    stateName: input.stateName.trim().slice(0, 100),
    lat: Math.min(38, Math.max(5, Number(input.lat))),
    lon: Math.min(98, Math.max(67, Number(input.lon))),
    affectedCount: Math.max(0, Math.min(100000000, Number(input.affectedCount) || 0)),
    summary: input.summary.trim().slice(0, 1000),
  };
  try {
    await setDoc(doc(db, 'cloud_reports', safeId), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: safeId, ...clean };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudReport(id: string): Promise<void> {
  const path = `cloud_reports/${id}`;
  try {
    await deleteDoc(doc(db, 'cloud_reports', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
