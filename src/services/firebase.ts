import { initializeApp } from 'firebase/app';
import {
  FacebookAuthProvider,
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { APP_CONFIG } from '../config/env';
import type { BackupSnapshot, Room } from '../types/cpm';

const app = initializeApp(APP_CONFIG.firebase);
export const db = getFirestore(app, APP_CONFIG.firebase.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const facebookProvider = new FacebookAuthProvider();
facebookProvider.addScope('email');

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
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
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

let connectionTested = false;

export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
      return false;
    }
    // Permission denied or not-found still confirms live server reachability
    return true;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithFacebook() {
  return signInWithPopup(auth, facebookProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

export async function upsertUserProfile(uid: string, displayName: string, buildingName: string) {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        uid,
        displayName: displayName.slice(0, 120) || 'Quản trị viên CPM',
        buildingName: buildingName.slice(0, 120) || 'CPM Residence Tower',
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncRoomSnapshotToCloud(uid: string, room: Room) {
  const safeId = room.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${uid}/rooms/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'rooms', safeId), {
      id: safeId,
      ownerId: uid,
      floor: room.floor,
      roomNumber: room.roomNumber.slice(0, 32),
      name: room.name.slice(0, 100),
      type: room.type,
      area: room.area,
      monthlyRent: room.monthlyRent,
      status: room.status,
      pinX: Number(room.pin3D.position.x.toFixed(3)),
      pinY: Number(room.pin3D.position.y.toFixed(3)),
      pinZ: Number(room.pin3D.position.z.toFixed(3)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushCloudBackupSnapshot(uid: string, snapshot: BackupSnapshot) {
  const safeId = snapshot.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${uid}/backups/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'backups', safeId), {
      id: safeId,
      ownerId: uid,
      label: snapshot.label.slice(0, 140),
      trigger: snapshot.trigger,
      roomCount: snapshot.roomCount,
      tenantCount: snapshot.tenantCount,
      invoiceCount: snapshot.invoiceCount,
      ticketCount: snapshot.ticketCount,
      checksum: snapshot.checksum.slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCloudBackupSnapshots(uid: string): Promise<BackupSnapshot[]> {
  const path = `users/${uid}/backups`;
  try {
    const q = query(
      collection(db, 'users', uid, 'backups'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdIso =
        data.createdAt && typeof data.createdAt.toDate === 'function'
          ? data.createdAt.toDate().toISOString()
          : new Date().toISOString();
      return {
        id: String(data.id),
        label: String(data.label),
        trigger: (data.trigger as BackupSnapshot['trigger']) || 'realtime',
        roomCount: Number(data.roomCount ?? 0),
        tenantCount: Number(data.tenantCount ?? 0),
        invoiceCount: Number(data.invoiceCount ?? 0),
        ticketCount: Number(data.ticketCount ?? 0),
        checksum: String(data.checksum ?? ''),
        cloudSynced: true,
        createdAt: createdIso,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
