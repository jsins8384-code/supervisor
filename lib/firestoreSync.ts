'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type { PromptPreset } from './presets';

export interface SavedSessionRecord {
  id: string;
  objective: string;
  presetName: string;
  status: 'completed' | 'stopped' | 'killed' | 'max_actions';
  actionCount: number;
  summary: string;
  createdAt: string;
}

function timestampToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export async function loadCloudPresets(uid: string): Promise<PromptPreset[]> {
  const path = `users/${uid}/presets`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? 'Preset').slice(0, 80),
        prompt: String(data.prompt ?? '').slice(0, 8000),
        builtIn: false,
        updatedAt: timestampToIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudPreset(uid: string, preset: PromptPreset): Promise<void> {
  const path = `users/${uid}/presets/${preset.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'presets', preset.id), {
      ownerId: uid,
      name: preset.name.trim().slice(0, 80),
      prompt: preset.prompt.slice(0, 8000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudPreset(uid: string, preset: PromptPreset): Promise<void> {
  const path = `users/${uid}/presets/${preset.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'presets', preset.id), {
      name: preset.name.trim().slice(0, 80),
      prompt: preset.prompt.slice(0, 8000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudPreset(uid: string, presetId: string): Promise<void> {
  const path = `users/${uid}/presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadCloudSessions(uid: string): Promise<SavedSessionRecord[]> {
  const path = `users/${uid}/sessions`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const status = data.status;
        const normalizedStatus: SavedSessionRecord['status'] =
          status === 'completed' || status === 'stopped' || status === 'killed' || status === 'max_actions'
            ? status
            : 'stopped';
        return {
          id: d.id,
          objective: String(data.objective ?? '').slice(0, 1000),
          presetName: String(data.presetName ?? 'CLI supervisor').slice(0, 80),
          status: normalizedStatus,
          actionCount: Math.max(0, Math.min(500, Math.round(Number(data.actionCount ?? 0)))),
          summary: String(data.summary ?? '').slice(0, 2000),
          createdAt: timestampToIso(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudSession(
  uid: string,
  record: Omit<SavedSessionRecord, 'id' | 'createdAt'>
): Promise<string> {
  const id = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/sessions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'sessions', id), {
      ownerId: uid,
      objective: (record.objective.trim() || 'Untitled objective').slice(0, 1000),
      presetName: (record.presetName.trim() || 'CLI supervisor').slice(0, 80),
      status: record.status,
      actionCount: Math.max(0, Math.min(500, Math.round(record.actionCount))),
      summary: record.summary.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSession(uid: string, sessionId: string): Promise<void> {
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
