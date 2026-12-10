import { 
  collection, getDocs, doc, getDoc, setDoc, updateDoc, addDoc, 
  query, where, orderBy, deleteDoc, Timestamp, writeBatch, onSnapshot 
} from "firebase/firestore";
import { 
  signInWithPopup, signOut, onAuthStateChanged 
} from "firebase/auth";
import { 
  ref, uploadBytes, getDownloadURL, deleteObject 
} from "firebase/storage";
import { db, auth, googleProvider, storage } from "./firebaseConfig";
import { 
  User, Document, DocState, DocHistory, UserRole, DocFile, 
  DocType, FullHierarchy, Notification, UserHierarchy, ProcessNode, Referent, GlobalReportVisibility 
} from "../types";
import { 
  STATE_CONFIG, INITIAL_DATA_LOAD, NAME_TO_ID_MAP, REQUIRED_DOCS_MATRIX 
} from "../constants";

// Helper to infer state and progress from version string (The Source of Truth)
export const determineStateFromVersion = (version: string): { state: DocState, progress: number } => {
    const v = (version || '').trim().toUpperCase();
    if (!v || v === '-' || v === '0') return { state: DocState.NOT_STARTED, progress: 0 };
    
    if (v.endsWith('ACG') || v === 'PR') return { state: DocState.APPROVED, progress: 100 };
    
    if (v.endsWith('AR')) {
        if (/^V\d+\.\d+\.\d+AR$/.test(v)) {
            const parts = v.split('.');
            const i = parseInt(parts[2].replace('AR', ''));
            // Los rechazos (i par) ahora mantienen el estado de revisión y el progreso
            return { state: DocState.CONTROL_REVIEW, progress: 90 };
        }
        return { state: DocState.SENT_TO_CONTROL, progress: 90 };
    }
    
    if (v.startsWith('V')) {
        const parts = v.split('.');
        if (parts.length === 3) {
            const iStr = parts[2].replace('AR', '');
            const i = parseInt(iStr);
            // Los rechazos mantienen el estado correspondiente y su progreso
            return { 
                state: v.endsWith('AR') ? DocState.CONTROL_REVIEW : DocState.REFERENT_REVIEW, 
                progress: v.endsWith('AR') ? 90 : 80 
            };
        }
        if (parts.length === 2) {
            const major = parseInt(parts[0].substring(1));
            const n = parseInt(parts[1]);
            if (major === 0) {
                const n = parseInt(parts[1]);
                // Los rechazos mantienen el estado de revisión interna y su progreso
                return { state: DocState.INTERNAL_REVIEW, progress: 60 };
            }
            return { state: DocState.SENT_TO_REFERENT, progress: 80 };
        }
    }
    
    if (v === '0.0') return { state: DocState.INITIATED, progress: 10 };
    
    if (/^0\.\d+$/.test(v)) return { state: DocState.IN_PROCESS, progress: 30 };
    
    return { state: DocState.IN_PROCESS, progress: 30 };
};

export const getInconsistencyHash = (doc: Document): string => {
    const typeMap: Record<string, string> = { 'AS IS': 'ASIS', 'TO BE': 'TOBE', 'FCE': 'FCE', 'PM': 'PM' };
    const typeCode = typeMap[doc.docType || ''] || doc.docType || '';
    const fullNomenclature = `${doc.project} - ${doc.microprocess} - ${typeCode} - ${doc.version}`;
    const isTooLong = fullNomenclature.length > 60;
    return `${doc.version || ''}|${doc.state || ''}${isTooLong ? '|TOOLONG' : ''}`;
};

// UI helper
export const formatVersionForDisplay = (v: string): string => {
    if (!v) return '-';
    if (v.startsWith('V') || v.startsWith('v')) {
        return 'v' + v.substring(1);
    }
    return v;
};

export const isEvenVersion = (version: string): boolean => {
    const v = (version || '').trim().toUpperCase();
    if (!v || v === '-' || v === '0') return false;
    const parts = v.split('.');
    if (parts.length === 3) {
        const i = parseInt(parts[2].replace('AR', ''));
        return !isNaN(i) && i % 2 === 0;
    }
    if (parts.length === 2) {
        const n = parseInt(parts[1]);
        return !isNaN(n) && n % 2 === 0;
    }
    return false;
};

export const normalizeHeader = (header: string): string => {
    if (!header) return '';
    return header.trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^"|"$/g, ''); 
};

// Utility to parse DD-MM-YYYY dates from CSV
const parseSpanishDate = (dateStr: string): string => {
    if (!dateStr || dateStr.trim() === '' || dateStr === '-') return new Date().toISOString();
    const parts = dateStr.split(/[-/]/);
    if (parts.length === 3) {
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const year = parseInt(parts[2], 10);
        const date = new Date(year, month, day);
        return !isNaN(date.getTime()) ? date.toISOString() : new Date().toISOString();
    }
    return new Date(dateStr).toISOString();
};

export const generateMatrixId = (project: string, micro: string, macro?: string, process?: string): string => {
    const p = normalizeHeader(project).replace(/[^A-Z0-9]/g, '').substring(0, 10);
    const m = normalizeHeader(micro).replace(/[^A-Z0-9]+/g, '_').substring(0, 60); 
    if (macro && process) {
        const ma = normalizeHeader(macro).replace(/[^A-Z0-9]/g, '').substring(0, 15);
        const pr = normalizeHeader(process).replace(/[^A-Z0-9]/g, '').substring(0, 15);
        return `MTX_${p}_${ma}_${pr}_${m}`;
    }
    return `MTX_${p}_${m}`;
};

const deleteCollectionInBatches = async (collectionName: string) => {
    const q = query(collection(db, collectionName));
    const snapshot = await getDocs(q);
    let batch = writeBatch(db);
    let count = 0;
    for (const docSnap of snapshot.docs) {
        batch.delete(docSnap.ref);
        count++;
        if (count >= 400) {
            await batch.commit();
            batch = writeBatch(db);
            count = 0;
        }
    }
    if (count > 0) await batch.commit();
};

export const DEFAULT_EXECUTIVE_DEADLINE = '2026-06-30T23:59:59Z';

export const getStatusInfo = (doc: Document) => {
    const now = new Date();
    const deadline = doc.expectedEndDate ? new Date(doc.expectedEndDate) : new Date(DEFAULT_EXECUTIVE_DEADLINE);
    
    if (doc.state === DocState.APPROVED) return { status: 'DONE' as const, color: 'bg-emerald-500', label: 'Terminado' };
    if (doc.state === DocState.NOT_STARTED) return { status: 'PENDING' as const, color: 'bg-slate-300', label: 'No Iniciado' };
    
    if (now > deadline) return { status: 'OVERDUE' as const, color: 'bg-rose-500', label: 'Atrasado' };

    const created = new Date(doc.createdAt);
    const totalDuration = deadline.getTime() - created.getTime();
    const elapsed = now.getTime() - created.getTime();
    const ratio = elapsed / totalDuration;
    
    if (ratio > 0.8 && doc.progress < 80) return { status: 'RISK' as const, color: 'bg-amber-500', label: 'En Riesgo' };
    return { status: 'ON_TRACK' as const, color: 'bg-indigo-500', label: 'En Plazo' };
};

export const ReferentService = {
  getAll: async (): Promise<Referent[]> => {
    const q = query(collection(db, "referents"), orderBy("name"));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Referent));
  },
  create: async (data: Omit<Referent, 'id'>): Promise<Referent> => {
    const q = query(collection(db, "referents"), where("email", "==", data.email));
    const querySnapshot = await getDocs(q);
    if (!querySnapshot.empty) {
        throw new Error("REFERENT_ALREADY_EXISTS");
    }
    const docRef = await addDoc(collection(db, "referents"), data);
    return { ...data, id: docRef.id } as Referent;
  },
  update: async (id: string, data: Partial<Referent>): Promise<void> => {
    if (data.email) {
        const q = query(collection(db, "referents"), where("email", "==", data.email));
        const querySnapshot = await getDocs(q);
        const duplicate = querySnapshot.docs.find(d => d.id !== id);
        if (duplicate) {
            throw new Error("REFERENT_ALREADY_EXISTS");
        }
    }
    const ref = doc(db, "referents", id);
    await updateDoc(ref, data);
  },
  delete: async (id: string): Promise<void> => {
    await deleteDoc(doc(db, "referents", id));
  }
};

export const NotificationService = {
    create: async (userId: string, docId: string, type: Notification['type'], title: string, message: string, actorName: string) => {
        if (!userId || String(userId).trim() === '') return;
        
        const userExists = await UserService.exists(String(userId).trim());
        if (!userExists) {
            console.warn(`Intento de crear notificación para usuario inválido: ${userId}. Notificación ignorada.`);
            return;
        }

        try {
            const notif: Omit<Notification, 'id'> = {
                userId: String(userId).trim(), 
                documentId: docId, 
                type, 
                title, 
                message, 
                isRead: false,
                timestamp: new Date().toISOString(), 
                actorName: actorName || 'Sistema'
            };
            await addDoc(collection(db, "notifications"), notif);
        } catch (e) { 
            console.error("Error creating notification record", e); 
        }
    },
    subscribeToNotifications: (userId: string, callback: (notifications: Notification[]) => void) => {
        if (!userId) return () => {};
        const q = query(collection(db, "notifications"), where("userId", "==", userId));
        return onSnapshot(q, (snapshot) => {
            const data = snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Notification));
            callback(data.sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
        });
    },
    subscribeToUnreadCount: (userId: string, callback: (count: number) => void) => {
        if (!userId) return () => {};
        const q = query(collection(db, "notifications"), where("userId", "==", userId), where("isRead", "==", false));
        return onSnapshot(q, (snapshot) => {
            callback(snapshot.docs.length);
        });
    },
    subscribeToUnreadNotifications: (userId: string, callback: (notifications: Notification[]) => void) => {
        if (!userId) return () => {};
        const q = query(collection(db, "notifications"), where("userId", "==", userId), where("isRead", "==", false));
        return onSnapshot(q, (snapshot) => {
            const data = snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Notification));
            callback(data);
        });
    },
    markAsRead: async (notifId: string) => {
        await updateDoc(doc(db, "notifications", notifId), { isRead: true });
    },
    delete: async (notifId: string) => {
        await deleteDoc(doc(db, "notifications", notifId));
    },
    update: async (notifId: string, updates: Partial<Notification>) => {
        await updateDoc(doc(db, "notifications", notifId), updates);
    },
    updateMultipleReadStatus: async (notifIds: string[], isRead: boolean) => {
        if (notifIds.length === 0) return;
        const batch = writeBatch(db);
        notifIds.forEach(id => {
            batch.update(doc(db, "notifications", id), { isRead });
        });
        await batch.commit();
    },
    markAllAsRead: async (userId: string) => {
        const q = query(collection(db, "notifications"), where("userId", "==", userId), where("isRead", "==", false));
        const snapshot = await getDocs(q);
        const batch = writeBatch(db);
        snapshot.docs.forEach(d => batch.update(d.ref, { isRead: true }));
        await batch.commit();
    },
    markDocumentNotificationsAsRead: async (docId: string) => {
        const q = query(collection(db, "notifications"), where("documentId", "==", docId), where("isRead", "==", false));
        const snapshot = await getDocs(q);
        const batch = writeBatch(db);
        snapshot.docs.forEach(d => batch.update(d.ref, { isRead: true }));
        await batch.commit();
    },
    markDocumentNotificationsAsReadForUser: async (docId: string, userId: string) => {
        const q = query(collection(db, "notifications"), 
            where("documentId", "==", docId), 
            where("userId", "==", userId), 
            where("isRead", "==", false)
        );
        const snapshot = await getDocs(q);
        const batch = writeBatch(db);
        snapshot.docs.forEach(d => batch.update(d.ref, { isRead: true }));
        await batch.commit();
    },
    getByUserId: async (userId: string): Promise<Notification[]> => {
        const q = query(collection(db, "notifications"), where("userId", "==", userId));
        const snapshot = await getDocs(q);
        return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Notification)).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    },
    getAll: async (): Promise<Notification[]> => {
        const q = query(collection(db, "notifications"));
        const snapshot = await getDocs(q);
        return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Notification)).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    }
};

export const UserService = {
  getAll: async (): Promise<User[]> => {
    try {
        const q = query(collection(db, "users"));
        const querySnapshot = await getDocs(q);
        return querySnapshot.docs.map(d => {
            const { password: _ignored, ...rest } = d.data() as any;
            return { ...rest, id: d.id } as User;
        });
    } catch (e) {
        return [];
    }
  },
  syncAllAuthorizedEmails: async (): Promise<void> => {
    try {
        const usersSnap = await getDocs(collection(db, "users"));
        const authSnap = await getDocs(collection(db, "authorized_emails"));
        const existingAuthMap = new Map<string, any>();
        authSnap.docs.forEach(d => existingAuthMap.set(d.id, d.data()));

        const batch = writeBatch(db);
        let ops = 0;

        usersSnap.docs.forEach(d => {
            const data = d.data() as User;
            const emailLower = (data.email || '').trim().toLowerCase();
            if (!emailLower || !emailLower.endsWith('@ugp-ssmso.cl')) return;

            const currentAuth = existingAuthMap.get(emailLower);
            const active = data.active !== false;
            if (!currentAuth || currentAuth.userId !== d.id || currentAuth.role !== data.role || currentAuth.active !== active) {
                batch.set(doc(db, "authorized_emails", emailLower), {
                    userId: d.id,
                    email: emailLower,
                    role: data.role,
                    active,
                    updatedAt: new Date().toISOString()
                });
                ops++;
            }
        });

        if (ops > 0) {
            await batch.commit();
        }
    } catch (e) {
        console.warn("No se pudo sincronizar índice authorized_emails:", e);
    }
  },
  update: async (id: string, userData: Partial<User>): Promise<User> => {
    const userRef = doc(db, "users", id);
    const prevSnap = await getDoc(userRef);
    const prevData = prevSnap.exists() ? (prevSnap.data() as User) : null;

    const { password: _ignored, ...cleanData } = userData as any;
    if (cleanData.email) {
        cleanData.email = String(cleanData.email).trim().toLowerCase();
    }

    await updateDoc(userRef, cleanData);
    const updatedSnap = await getDoc(userRef);
    const updatedUser = { ...updatedSnap.data(), id: updatedSnap.id } as User;

    const prevEmail = (prevData?.email || '').trim().toLowerCase();
    const nextEmail = (updatedUser.email || '').trim().toLowerCase();
    if (prevEmail && nextEmail && prevEmail !== nextEmail) {
        try {
            await deleteDoc(doc(db, "authorized_emails", prevEmail));
        } catch (e) {}
    }
    if (nextEmail && nextEmail.endsWith('@ugp-ssmso.cl')) {
        try {
            await setDoc(doc(db, "authorized_emails", nextEmail), {
                userId: updatedUser.id,
                email: nextEmail,
                role: updatedUser.role,
                active: updatedUser.active !== false,
                updatedAt: new Date().toISOString()
            });
        } catch (e) {}
    }

    return updatedUser;
  },
  toggleActiveStatus: async (id: string, currentStatus: boolean): Promise<void> => {
    const userRef = doc(db, "users", id);
    const snap = await getDoc(userRef);
    const nextActive = !currentStatus;
    await updateDoc(userRef, { active: nextActive });
    if (snap.exists()) {
        const data = snap.data() as User;
        const emailLower = (data.email || '').trim().toLowerCase();
        if (emailLower && emailLower.endsWith('@ugp-ssmso.cl')) {
            try {
                await setDoc(doc(db, "authorized_emails", emailLower), {
                    userId: id,
                    email: emailLower,
                    role: data.role,
                    active: nextActive,
                    updatedAt: new Date().toISOString()
                }, { merge: true });
            } catch (e) {}
        }
    }
  },
  create: async (userData: User): Promise<User> => {
      const { password: _ignored, ...cleanUser } = userData as any;
      const emailLower = (cleanUser.email || '').trim().toLowerCase();
      const payload: User = {
          ...cleanUser,
          email: emailLower,
          active: cleanUser.active ?? true
      };
      await setDoc(doc(db, "users", payload.id), payload);
      if (emailLower && emailLower.endsWith('@ugp-ssmso.cl')) {
          await setDoc(doc(db, "authorized_emails", emailLower), {
              userId: payload.id,
              email: emailLower,
              role: payload.role,
              active: payload.active !== false,
              updatedAt: new Date().toISOString()
          });
      }
      return payload;
  },
  delete: async (id: string) => {
      const userRef = doc(db, "users", id);
      const snap = await getDoc(userRef);
      await deleteDoc(userRef);
      if (snap.exists()) {
          const emailLower = ((snap.data() as User).email || '').trim().toLowerCase();
          if (emailLower) {
              try {
                  await deleteDoc(doc(db, "authorized_emails", emailLower));
              } catch (e) {}
          }
      }
  },
  exists: async (id: string): Promise<boolean> => {
      const docRef = doc(db, "users", id);
      const snapshot = await getDoc(docRef);
      return snapshot.exists();
  },
  migrateLegacyReferences: async (oldId: string, newId: string) => {
      const qMatrix = query(collection(db, "process_matrix"), where("assignees", "array-contains", oldId));
      const snapMatrixDocs = await getDocs(qMatrix);
      const batch = writeBatch(db);
      snapMatrixDocs.docs.forEach(d => {
          const newAssignees = (d.data().assignees || []).map((id: string) => id === oldId ? newId : id);
          batch.update(d.ref, { assignees: newAssignees });
      });
      await batch.commit();
  }
};

export const AdminConfigService = {
  getHiddenAlerts: async (): Promise<Set<string>> => {
      try {
          const docRef = doc(db, "settings", "admin_alerts");
          const snap = await getDoc(docRef);
          if (snap.exists() && snap.data().hiddenIds) {
              return new Set(snap.data().hiddenIds);
          }
          return new Set();
      } catch (e) {
          return new Set();
      }
  },
  toggleHiddenAlert: async (id: string, isHidden: boolean): Promise<void> => {
      const docRef = doc(db, "settings", "admin_alerts");
      const snap = await getDoc(docRef);
      let hiddenIds: string[] = [];
      if (snap.exists() && snap.data().hiddenIds) {
          hiddenIds = snap.data().hiddenIds;
      }
      
      const set = new Set(hiddenIds);
      if (isHidden) set.add(id);
      else set.delete(id);
      
      await setDoc(docRef, { hiddenIds: Array.from(set) }, { merge: true });
  }
};

export const HistoryService = {
  getHistory: async (docIds: string | string[]): Promise<DocHistory[]> => {
    const ids = Array.isArray(docIds) ? docIds : [docIds];
    if (ids.length === 0) return [];
    const q = query(collection(db, "history"), where("documentId", "in", ids.slice(0, 10)));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as DocHistory)).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  },
  getAll: async (): Promise<DocHistory[]> => {
    const q = query(collection(db, "history"), orderBy("timestamp", "desc"));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as DocHistory));
  },
  delete: async (ids: string[]): Promise<void> => {
      const batch = writeBatch(db);
      ids.forEach(id => {
          batch.delete(doc(db, "history", id));
      });
      await batch.commit();
  },
  log: async (docId: string, user: User, action: string, prev: DocState, next: DocState, comment: string, version?: string, customTimestamp?: string) => {
    const entryId = `hist-${docId}-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    const newEntry: DocHistory = { 
        id: entryId, documentId: docId, userId: user.id, userName: user.name, 
        action, previousState: prev, newState: next, version: version || '-',
        comment, timestamp: customTimestamp || new Date().toISOString() 
    };
    await addDoc(collection(db, "history"), newEntry);
  }
};

export const DocumentService = {
  getAll: async (): Promise<Document[]> => {
    const q = query(collection(db, "documents"), orderBy("updatedAt", "desc"));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Document));
  },
  getById: async (id: string): Promise<Document | null> => {
    const docRef = doc(db, "documents", id);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? ({ ...docSnap.data(), id: docSnap.id } as Document) : null;
  },
  getRelatedDocIds: async (project: string, micro: string, type: string): Promise<string[]> => {
      const q = query(
          collection(db, "documents"), 
          where("project", "==", project),
          where("docType", "==", type)
      );
      const snap = await getDocs(q);
      const normalizedMicro = normalizeHeader(micro);
      return snap.docs
          .filter(d => normalizeHeader(d.data().microprocess || d.data().title.split(' - ')[0]) === normalizedMicro)
          .map(d => d.id);
  },
  updateDeadline: async (docId: string, expectedEndDate: string, virtualDocData?: Document) => {
    if (docId.startsWith('virtual-') && virtualDocData) {
        const { id, ...data } = virtualDocData;
        // Al crear un documento desde uno virtual, le asignamos la fecha meta y tiempos reales
        await addDoc(collection(db, "documents"), {
            ...data,
            expectedEndDate,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        });
    } else {
        const docRef = doc(db, "documents", docId);
        await updateDoc(docRef, { expectedEndDate });
    }
  },
  ignoreInconsistency: async (docId: string, version: string, state: string) => {
      const docRef = doc(db, "documents", docId);
      await updateDoc(docRef, { ignoredInconsistency: `${version}|${state}` });
  },
  recalibrateAllUpdatedAt: async (): Promise<number> => {
      const docsSnap = await getDocs(collection(db, "documents"));
      const histSnap = await getDocs(collection(db, "history"));
      
      const historyByDocId: Record<string, DocHistory[]> = {};
      histSnap.forEach(d => {
          const hist = d.data() as DocHistory;
          if (!historyByDocId[hist.documentId]) historyByDocId[hist.documentId] = [];
          historyByDocId[hist.documentId].push(hist);
      });

      const batch = writeBatch(db);
      let updatedCount = 0;

      for (const d of docsSnap.docs) {
          const docData = d.data() as Document;
          const docHist = historyByDocId[d.id] || [];
          
          docHist.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          
          const structuralLog = docHist.find(h => 
              h.action !== 'Observación' && 
              h.action !== 'Comentario' &&
              h.action !== 'Reasignación Automática' &&
              !(h.action === 'Sincronización Sistema' && h.previousState === h.newState)
          );

          if (structuralLog) {
              if (docData.updatedAt !== structuralLog.timestamp) {
                  batch.update(d.ref, { updatedAt: structuralLog.timestamp });
                  updatedCount++;
              }
          } else if (docHist.length > 0) {
              // Si no hay log estructural pero hay logs (raro), tomamos el más antiguo (asumiendo que fue la creación)
              const firstLog = docHist[docHist.length - 1];
              if (docData.updatedAt !== firstLog.timestamp) {
                  batch.update(d.ref, { updatedAt: firstLog.timestamp });
                  updatedCount++;
              }
          }
      }

      if (updatedCount > 0) {
          await batch.commit();
      }
      return updatedCount;
  },
  create: async (title: string, description: string, author: User, initialState?: DocState, initialVersion?: string, initialProgress?: number, file?: File, hierarchy?: any, existingId?: string): Promise<Document> => {
    const state = initialState || DocState.INITIATED;
    const isSubmission = [DocState.INTERNAL_REVIEW, DocState.REFERENT_REVIEW, DocState.CONTROL_REVIEW].includes(state);
    const version = initialVersion || '0.0';
    const info = determineStateFromVersion(version);
    const progress = initialProgress !== undefined ? initialProgress : info.progress;

    let finalDocId: string;
    let finalDocData: Document;

    if (existingId) {
        finalDocId = existingId;
        // Al cargar una nueva versión, las notificaciones anteriores de este documento se consideran "atendidas"
        await NotificationService.markDocumentNotificationsAsRead(existingId);
        
        const docRef = doc(db, "documents", existingId);
        const oldSnap = await getDoc(docRef);
        const oldData = oldSnap.data() as Document;
        const mergedAssignees = Array.from(new Set([...(oldData.assignees || []), ...(hierarchy?.assignees || []), author.id]));
        const updateData: Partial<Document> = { state, version, progress, description, hasPendingRequest: isSubmission, updatedAt: new Date().toISOString(), ignoredInconsistency: null as any, assignees: mergedAssignees };
        await updateDoc(docRef, updateData);
        await HistoryService.log(existingId, author, 'Nueva Versión (Carga)', oldData.state, state, `Carga de archivo versión ${version}`, version);
        finalDocData = { ...oldData, ...updateData, id: existingId } as Document;
    } else {
        const mergedAssignees = Array.from(new Set([...(hierarchy?.assignees || []), author.id]));
        const newDocData: Omit<Document, 'id'> = {
          title, description, authorId: author.id, authorName: author.name, assignedTo: author.id, assignees: mergedAssignees, state, version, progress, hasPendingRequest: isSubmission, files: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), project: hierarchy?.project, macroprocess: hierarchy?.macro, process: hierarchy?.process, microprocess: hierarchy?.micro, docType: hierarchy?.docType
        };
        const docRef = await addDoc(collection(db, "documents"), newDocData);
        finalDocId = docRef.id;
        await HistoryService.log(docRef.id, author, 'Creación', DocState.NOT_STARTED, state, `Iniciado Versión ${version}`, version);
        finalDocData = { ...newDocData, id: docRef.id } as Document;
    }

    // Si es una carga de revisión (como v0.1), notificar a supervisores
    if (isSubmission) {
        const allUsers = await UserService.getAll();
        const supervisors = allUsers.filter(u => {
            const role = String(u.role || '').toUpperCase();
            return (role === 'ADMIN' || role === 'COORDINATOR' || role === 'COORDINADOR') && u.id !== author.id;
        });

        const projectName = hierarchy?.project || '';
        const docType = hierarchy?.docType || '';
        const microName = hierarchy?.micro || title.split(' - ')[0];
        const notifTitle = `Nueva Carga: ${projectName ? projectName + ' - ' : ''}${microName}${docType ? ' - ' : ''}${docType}`;
        const displayVersion = formatVersionForDisplay(version);
        const notifMsg = `${author.name} ha cargado la versión ${displayVersion} para revisión.`;
        
        const notificationPromises = supervisors.map(s => 
            NotificationService.create(s.id, finalDocId, 'UPLOAD', notifTitle, notifMsg, author.name)
        );
        await Promise.all(notificationPromises);
    }

    return finalDocData;
  },
  delete: async (id: string) => { await deleteDoc(doc(db, "documents", id)); },
  
  revertLastTransition: async (docId: string): Promise<boolean> => {
      const histQ = query(collection(db, "history"), where("documentId", "==", docId));
      const histSnap = await getDocs(histQ);
      if (histSnap.empty) return true;
      const sortedHistory = histSnap.docs.map(d => ({ ...d.data(), _id: d.id, _ref: d.ref } as any)).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      if (sortedHistory.length <= 1) {
          await deleteDoc(doc(db, "documents", docId));
          const batch = writeBatch(db);
          histSnap.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
          return true;
      }
      const lastAction = sortedHistory[0]; 
      const previousAction = sortedHistory[1]; 
      const docRef = doc(db, "documents", docId);
      const restoredVersion = previousAction.version || '0.0';
      const info = determineStateFromVersion(restoredVersion);
      await updateDoc(docRef, { state: previousAction.newState, version: restoredVersion, progress: info.progress, updatedAt: previousAction.timestamp, hasPendingRequest: [DocState.INTERNAL_REVIEW].includes(previousAction.newState), ignoredInconsistency: null as any });
      await deleteDoc(lastAction._ref);
      return false;
  },

  syncMetadata: async (docId: string, user: User, forcedState?: DocState): Promise<void> => {
      const docRef = doc(db, "documents", docId);
      const docSnap = await getDoc(docRef);
      if(!docSnap.exists()) return;
      const data = docSnap.data() as Document;
      
      const currentHash = getInconsistencyHash(data);
      if (!forcedState && data.ignoredInconsistency === currentHash) {
          // Si el hash coincidece, significa que el administrador marcó esta inconsistencia como válida/ignorada
          return;
      }

      let state: DocState;
      let progress: number;

      if (forcedState) {
          state = forcedState;
          progress = STATE_CONFIG[forcedState].progress;
      } else {
          const autoInfo = determineStateFromVersion(data.version);
          state = autoInfo.state;
          progress = autoInfo.progress;
      }
      
      // La alerta es manual, EXCEPTO en versiones pares (rechazo) donde DEBE estar apagada.
      const isEvenAndPending = isEvenVersion(data.version) && data.hasPendingRequest;
      const shouldHavePending = isEvenAndPending ? false : data.hasPendingRequest;

      const needsUpdate = data.state !== state || 
                          data.progress !== progress || 
                          data.hasPendingRequest !== shouldHavePending ||
                          isEvenAndPending;

      if (needsUpdate) {
          const syncUpdates: any = { 
              state, 
              progress, 
              hasPendingRequest: shouldHavePending,
              ignoredInconsistency: null as any
          };
          if (data.state !== state) syncUpdates.updatedAt = new Date().toISOString();
          
          await updateDoc(docRef, syncUpdates);
          
          if (forcedState) {
            await HistoryService.log(docId, user, 'Sincronización Sistema', data.state, state, `Corrección manual: ${state} / ${progress}% / Alerta: ${shouldHavePending}`, data.version);
          }

          // Notificar si el estado cambió o si se activó una alerta
          if (state !== data.state || (shouldHavePending && !data.hasPendingRequest)) {
              const allUsers = await UserService.getAll();
              const supervisors = allUsers.filter(u => {
                  const role = String(u.role || '').toUpperCase();
                  return (role === 'ADMIN' || role === 'COORDINATOR' || role === 'COORDINADOR') && u.id !== user.id;
              });

              const microName = data.microprocess || data.title.split(' - ')[0];
              const displayVersion = formatVersionForDisplay(data.version);
              const notifTitle = `Sincronización Metadatos: ${data.project} - ${microName}`;
              const notifMsg = `Se ha sincronizado el documento a estado ${STATE_CONFIG[state].label} (${displayVersion}). Alerta: ${shouldHavePending ? 'ACTIVA' : 'INACTIVA'}.`;
              
              await Promise.all(supervisors.map(s => 
                  NotificationService.create(s.id, docId, 'COMMENT', notifTitle, notifMsg, user.name)
              ));
          }
      }
  },

  masterUpdate: async (docId: string, user: User, updates: { state?: DocState, version?: string, progress?: number, hasPendingRequest?: boolean, updatedAt?: string, assignedTo?: string, assignees?: string[], comment: string }): Promise<void> => {
      const docRef = doc(db, "documents", docId);
      const docSnap = await getDoc(docRef);
      if(!docSnap.exists()) throw new Error("Documento no encontrado");
      const currentData = docSnap.data() as Document;

      const finalState = updates.state !== undefined ? updates.state : currentData.state;
      const finalVersion = updates.version !== undefined ? updates.version : currentData.version;
      
      const inconsistencyHash = getInconsistencyHash({ ...currentData, state: finalState, version: finalVersion } as Document);

      const isStructuralChange = updates.state !== undefined || updates.version !== undefined;
      const finalUpdates: any = {
          ignoredInconsistency: inconsistencyHash
      };

      if (updates.updatedAt) {
          finalUpdates.updatedAt = updates.updatedAt;
      } else if (isStructuralChange) {
          finalUpdates.updatedAt = new Date().toISOString();
      }

      if (updates.state !== undefined) finalUpdates.state = updates.state;
      if (updates.version !== undefined) finalUpdates.version = updates.version;
      if (updates.progress !== undefined) finalUpdates.progress = updates.progress;
      if (updates.hasPendingRequest !== undefined) finalUpdates.hasPendingRequest = updates.hasPendingRequest;
      if (updates.assignedTo !== undefined) finalUpdates.assignedTo = updates.assignedTo;
      if (updates.assignees !== undefined) finalUpdates.assignees = updates.assignees;

      await updateDoc(docRef, finalUpdates);
      await HistoryService.log(
          docId, 
          user, 
          'Edición Maestra', 
          currentData.state, 
          updates.state || currentData.state, 
          updates.comment || 'Edición manual de metadatos por administrador.', 
          updates.version || currentData.version
      );
  },

  transitionState: async (docId: string, user: User, action: any, comment: string, file?: File, customVersion?: string): Promise<void> => {
      // Al realizar una transición, las notificaciones anteriores de este documento se consideran "atendidas"
      await NotificationService.markDocumentNotificationsAsRead(docId);

      const docRef = doc(db, "documents", docId);
      const docSnap = await getDoc(docRef);
      if(!docSnap.exists()) throw new Error("Documento no encontrado");
      const currentDoc = docSnap.data() as Document;
      
      let newState = currentDoc.state;
      let newVersion = currentDoc.version;
      let hasPending = currentDoc.hasPendingRequest;
      
      const actionLabels: Record<string, string> = { 
          'APPROVE': 'Aprobación', 'REJECT': 'Rechazo', 'COMMENT': 'Observación', 
          'ADVANCE': 'Avance de Flujo' 
      };
      const displayAction = actionLabels[action] || action;
      
    if (customVersion) {
        newVersion = customVersion;
        const info = determineStateFromVersion(customVersion);
        newState = info.state;
        hasPending = [
            DocState.INTERNAL_REVIEW, 
            DocState.REFERENT_REVIEW, 
            DocState.CONTROL_REVIEW
        ].includes(newState);
    }
    
    if (action === 'APPROVE' || action === 'REJECT') hasPending = false;
      
      const { progress: newProgress } = determineStateFromVersion(newVersion);
      const isStructuralChange = newState !== currentDoc.state || newVersion !== currentDoc.version;
      const updatesToApply: any = { 
          state: newState, 
          version: newVersion, 
          progress: newProgress, 
          hasPendingRequest: hasPending, 
          ignoredInconsistency: null as any 
      };
      // Solo actualizar updatedAt si hubo cambio real del proceso (estado o versión)
      if (isStructuralChange) {
          updatesToApply.updatedAt = new Date().toISOString();
      }
      
      await updateDoc(docRef, updatesToApply);
      await HistoryService.log(docId, user, displayAction, currentDoc.state, newState, comment, newVersion);

      // --- LÓGICA DE NOTIFICACIÓN PARA TRANSICIONES ---
      const allUsers = await UserService.getAll();
      const finalRecipientIds = new Set<string>();
      
      // 1. Notificar a Supervisores (Admin y Coordinador)
      allUsers.forEach(u => {
          const role = String(u.role || '').toUpperCase();
          if (role === 'ADMIN' || role === 'COORDINATOR' || role === 'COORDINADOR') {
              finalRecipientIds.add(u.id);
          }
      });
      
      // 2. Notificar al Autor
      if (currentDoc.authorId) {
          finalRecipientIds.add(currentDoc.authorId);
      }

      // 3. Notificar a Analistas Asignados del Documento
      if (currentDoc.assignees) {
          currentDoc.assignees.forEach(uid => finalRecipientIds.add(uid));
      }

      // 3b. Notificar a los Analistas Asignados actuales de la Matriz de Procesos (por si hubo reasignaciones posteriores)
      if (currentDoc.project && currentDoc.microprocess) {
          try {
              const matrixId = generateMatrixId(currentDoc.project, currentDoc.microprocess, currentDoc.macroprocess, currentDoc.process);
              const mSnap = await getDoc(doc(db, "process_matrix", matrixId));
              if (mSnap.exists()) {
                  const mData = mSnap.data();
                  if (mData && Array.isArray(mData.assignees)) {
                      mData.assignees.forEach(uid => {
                          if (uid && uid.trim() !== '') {
                              finalRecipientIds.add(uid.trim());
                          }
                      });
                  }
              }
          } catch (e) {
              console.error("Error al recuperar asignatarios dinamicos de la matriz de procesos para notificaciones:", e);
          }
      }

      // 4. Notificar al Analista Responsable (assignedTo)
      if (currentDoc.assignedTo) {
          finalRecipientIds.add(currentDoc.assignedTo);
      }
      
      // No notificarse a sí mismo
      finalRecipientIds.delete(user.id);
      
      const typeMapping: Record<string, Notification['type']> = {
          'APPROVE': 'APPROVAL', 'REJECT': 'REJECTION', 
          'COMMENT': 'COMMENT'
      };
      const type = typeMapping[action] || 'COMMENT';
      const displayVersion = formatVersionForDisplay(newVersion);
      const title = `${displayAction}: ${currentDoc.project ? currentDoc.project + ' - ' : ''}${currentDoc.microprocess}${currentDoc.docType ? ' - ' : ''}${currentDoc.docType}`;
      const msg = `${user.name} ha realizado una ${displayAction.toLowerCase()} en "${currentDoc.title}" (${displayVersion}).`;
      
      const notificationPromises = Array.from(finalRecipientIds)
          .filter(uid => uid && uid.trim() !== '')
          .map(uid => NotificationService.create(uid, docId, type, title, msg, user.name));
          
      await Promise.all(notificationPromises);
  }
};

export const HierarchyService = {
  getFullHierarchy: async (): Promise<FullHierarchy> => {
    const q = query(collection(db, "process_matrix"));
    const snapshot = await getDocs(q);
    const hierarchy: FullHierarchy = {};
    snapshot.docs.forEach(doc => {
      const data = doc.data();
      const node: ProcessNode = { 
        name: data.name, 
        docId: doc.id, 
        assignees: data.assignees || [], 
        referentIds: data.referentIds || [], 
        requiredTypes: data.requiredTypes || [], 
        reusableLinks: data.reusableLinks || [],
        active: data.active !== false,
        hasStartOrder: data.hasStartOrder !== false,
        startOrderDate: data.startOrderDate || undefined,
        startOrderByName: data.startOrderByName || undefined,
        startOrderById: data.startOrderById || undefined
      };
      if (!hierarchy[data.project]) hierarchy[data.project] = {};
      if (!hierarchy[data.project][data.macroprocess || 'Sin Macro']) hierarchy[data.project][data.macroprocess || 'Sin Macro'] = {};
      if (!hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process]) hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process] = [];
      hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process].push(node);
    });
    return hierarchy;
  },
  getUserHierarchy: async (userId: string): Promise<UserHierarchy> => {
      const q = query(collection(db, "process_matrix"), where("assignees", "array-contains", userId));
      const snapshot = await getDocs(q);
      const hierarchy: UserHierarchy = {};
      snapshot.docs.forEach(doc => {
          const data = doc.data();
          if (data.active === false) return;
          if (data.hasStartOrder === false) return;
          if (!hierarchy[data.project]) hierarchy[data.project] = {};
          if (!hierarchy[data.project][data.macroprocess || 'Sin Macro']) hierarchy[data.project][data.macroprocess || 'Sin Macro'] = {};
          if (!hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process]) hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process] = [];
          hierarchy[data.project][data.macroprocess || 'Sin Macro'][data.process].push(data.name);
      });
      return hierarchy;
  },
  updateMatrixAssignment: async (docId: string, assignees: string[]) => {
      const processRef = doc(db, "process_matrix", docId);
      const processSnap = await getDoc(processRef);
      if (processSnap.exists()) {
          const processData = processSnap.data();
          const project = processData.project;
          const microprocess = processData.name;
          
          const batch = writeBatch(db);
          batch.update(processRef, { assignees });
          
          if (project && microprocess) {
              const qDocs = query(
                  collection(db, "documents"), 
                  where("project", "==", project), 
                  where("microprocess", "==", microprocess)
              );
              const docSnaps = await getDocs(qDocs);
              docSnaps.docs.forEach(d => {
                  batch.update(d.ref, { assignees });
              });
          }
          await batch.commit();
      } else {
          await updateDoc(processRef, { assignees });
      }
  },
  updateStartOrder: async (docId: string, hasStartOrder: boolean, user: { id: string; name: string }) => {
      const processRef = doc(db, "process_matrix", docId);
      const processSnap = await getDoc(processRef);
      const updatePayload = {
          hasStartOrder,
          startOrderDate: hasStartOrder ? new Date().toISOString() : null,
          startOrderByName: hasStartOrder ? user.name : null,
          startOrderById: hasStartOrder ? user.id : null
      };
      if (processSnap.exists()) {
          const processData = processSnap.data();
          const project = processData.project;
          const microprocess = processData.name;

          const batch = writeBatch(db);
          batch.update(processRef, updatePayload);

          if (project && microprocess) {
              const qDocs = query(
                  collection(db, "documents"), 
                  where("project", "==", project), 
                  where("microprocess", "==", microprocess)
              );
              const docSnaps = await getDocs(qDocs);
              docSnaps.docs.forEach(d => {
                  batch.update(d.ref, updatePayload);
              });
          }
          await batch.commit();
      } else {
          await updateDoc(processRef, updatePayload);
      }
  },
  bulkUpdateStartOrder: async (docIds: string[], hasStartOrder: boolean, user: { id: string; name: string }) => {
      for (const id of docIds) {
          await HierarchyService.updateStartOrder(id, hasStartOrder, user);
      }
  },
  regularizeStockStartOrder: async (user: { id: string; name: string }): Promise<number> => {
      const q = query(collection(db, "process_matrix"));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      let count = 0;
      const now = new Date().toISOString();
      snapshot.docs.forEach(d => {
          const data = d.data();
          if (data.hasStartOrder !== false && data.hasStartOrder !== true) {
              batch.update(d.ref, {
                  hasStartOrder: true,
                  startOrderDate: now,
                  startOrderByName: user.name || 'Regularización de Stock',
                  startOrderById: user.id || 'system'
              });
              count++;
          }
      });
      if (count > 0) {
          await batch.commit();
      }
      return count;
  },
  updateReferentLinks: async (referentId: string, selectedDocIds: string[]) => {
      const q = query(collection(db, "process_matrix"));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach(d => {
          let referents = d.data().referentIds || [];
          const isSelected = selectedDocIds.includes(d.id);
          if (isSelected && !referents.includes(referentId)) batch.update(d.ref, { referentIds: [...referents, referentId] });
          else if (!isSelected && referents.includes(referentId)) batch.update(d.ref, { referentIds: referents.filter((id:string) => id !== referentId) });
      });
      await batch.commit();
  },
  toggleRequiredType: async (docId: string, type: DocType) => {
      const ref = doc(db, "process_matrix", docId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
          const current = new Set(snap.data().requiredTypes || []);
          if (current.has(type)) current.delete(type); else current.add(type);
          await updateDoc(ref, { requiredTypes: Array.from(current) });
      }
  },
  addMicroprocess: async (project: string, macro: string, process: string, name: string, assignees: string[], requiredTypes: string[]) => {
      const id = generateMatrixId(project, name, macro, process);
      await setDoc(doc(db, "process_matrix", id), { project, macroprocess: macro, process, name, assignees, referentIds: [], requiredTypes, active: true });
  },
  getMacroClassifications: async (): Promise<Record<string, 'ESTRATEGICO' | 'OPERATIVO' | 'SOPORTE'>> => {
      try {
          const snap = await getDoc(doc(db, "settings", "macro_classifications"));
          if (snap.exists()) {
              return snap.data() as Record<string, 'ESTRATEGICO' | 'OPERATIVO' | 'SOPORTE'>;
          }
      } catch (e) {
          console.error("Error reading macro classifications Settings", e);
      }
      return {};
  },
  saveMacroClassification: async (macro: string, type: 'ESTRATEGICO' | 'OPERATIVO' | 'SOPORTE') => {
      const ref = doc(db, "settings", "macro_classifications");
      const snap = await getDoc(ref);
      if (snap.exists()) {
          await updateDoc(ref, { [macro]: type });
      } else {
          await setDoc(ref, { [macro]: type });
      }
  },
  deleteMicroprocess: async (docId: string) => { await deleteDoc(doc(db, "process_matrix", docId)); },
  updateMicroprocessReferents: async (docId: string, referentIds: string[]) => {
      await updateDoc(doc(db, "process_matrix", docId), { referentIds });
  },
  updateReusableLinks: async (docId: string, reusableLinks: string[]) => {
      await updateDoc(doc(db, "process_matrix", docId), { reusableLinks });
  },
  getMatrixNodeById: async (docId: string): Promise<ProcessNode | null> => {
      const snap = await getDoc(doc(db, "process_matrix", docId));
      if (!snap.exists()) return null;
      const data = snap.data();
      return {
          name: data.name,
          docId: snap.id,
          assignees: data.assignees || [],
          referentIds: data.referentIds || [],
          requiredTypes: data.requiredTypes || [],
          reusableLinks: data.reusableLinks || [],
          active: data.active !== false,
          project: data.project,
          macroprocess: data.macroprocess,
          process: data.process
      } as any;
  },
  getRequiredTypesMap: async (): Promise<Record<string, DocType[]>> => {
      const q = query(collection(db, "process_matrix"));
      const snapshot = await getDocs(q);
      const map: Record<string, DocType[]> = {};
      snapshot.docs.forEach(d => {
          const key = `${normalizeHeader(d.data().project)}|${normalizeHeader(d.data().name)}`;
          map[key] = d.data().requiredTypes || [];
      });
      return map;
  },
  toggleProcessStatus: async (docId: string, currentStatus: boolean) => { await updateDoc(doc(db, "process_matrix", docId), { active: !currentStatus }); },
  deleteHierarchyNode: async (level: 'PROJECT' | 'MACRO' | 'PROCESS', name: string, context: { project?: string, macro?: string }) => {
      let q;
      if (level === 'PROJECT') q = query(collection(db, "process_matrix"), where("project", "==", name));
      else if (level === 'MACRO') q = query(collection(db, "process_matrix"), where("project", "==", context.project), where("macroprocess", "==", name));
      else q = query(collection(db, "process_matrix"), where("project", "==", context.project), where("macroprocess", "==", context.macro), where("process", "==", name));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
  },
  updateHierarchyNode: async (level: 'PROJECT' | 'MACRO' | 'PROCESS' | 'MICRO', oldName: string, newName: string, context: { project?: string, macro?: string, process?: string, docId?: string }) => {
      const batch = writeBatch(db);
      
      if (level === 'MICRO' && context.docId) {
          const matrixRef = doc(db, "process_matrix", context.docId);
          batch.update(matrixRef, { name: newName });
          
          const docsQ = query(collection(db, "documents"), where("project", "==", context.project));
          const docsSnap = await getDocs(docsQ);
          docsSnap.forEach(d => {
              const currentMicro = d.data().microprocess || '';
              if (normalizeHeader(currentMicro) === normalizeHeader(oldName)) {
                  batch.update(d.ref, { 
                      microprocess: newName, 
                      title: d.data().title.split(' - ').map((part: string) => normalizeHeader(part) === normalizeHeader(currentMicro) ? newName : part).join(' - ')
                  });
              }
          });
      } else {
          let q;
          if (level === 'PROJECT') q = query(collection(db, "process_matrix"), where("project", "==", oldName));
          else if (level === 'MACRO') q = query(collection(db, "process_matrix"), where("project", "==", context.project), where("macroprocess", "==", oldName));
          else q = query(collection(db, "process_matrix"), where("project", "==", context.project), where("macroprocess", "==", context.macro), where("process", "==", oldName));
          
          const snapshot = await getDocs(q);
          snapshot.docs.forEach(d => {
              const update: any = {};
              if (level === 'PROJECT') update.project = newName;
              else if (level === 'MACRO') update.macroprocess = newName;
              else if (level === 'PROCESS') update.process = newName;
              batch.update(d.ref, update);
          });
      }
      
      await batch.commit();
  },
  moveMicroprocess: async (docId: string, targetProject: string, targetMacro: string, targetProcess: string) => {
      await updateDoc(doc(db, "process_matrix", docId), { project: targetProject, macroprocess: targetMacro, process: targetProcess });
  },
  seedDefaults: async () => {
      const batch = writeBatch(db);
      for (const row of REQUIRED_DOCS_MATRIX) {
           const [project, micro, asis, fce, pm, tobe] = row;
           const requiredTypes: string[] = [];
           if (asis) requiredTypes.push('AS IS'); if (fce) requiredTypes.push('FCE'); if (pm) requiredTypes.push('PM'); if (tobe) requiredTypes.push('TO BE');
           batch.set(doc(db, "process_matrix", generateMatrixId(project, micro, 'Macroproceso General', 'Proceso General')), { project, macroprocess: 'Macroproceso General', process: 'Proceso General', name: micro, assignees: [], referentIds: [], requiredTypes, active: true });
      }
      await batch.commit();
  }
};

export const IntegrityService = {
    subscribeToInconsistencies: (callback: (data: { count: number, inconsistentDocs: Document[] }) => void) => {
        let docs: Document[] = [];
        let matrix: any[] = [];

        const updateData = () => {
            let count = 0;
            const inconsistentDocs: Document[] = [];

            matrix.forEach(node => {
                if (node.name && node.name.length > 35) count++;
            });

            docs.forEach(doc => {
                const expectedInfo = determineStateFromVersion(doc.version);
                const expectedState = expectedInfo.state;
                
                // La alerta es manual. Solo es inconsistente si es versión PAR y tiene alerta ACTIVA.
                const expectedPending = isEvenVersion(doc.version) ? false : doc.hasPendingRequest;

                const isEvenAndPending = isEvenVersion(doc.version) && doc.hasPendingRequest;
                const isInconsistent = doc.state !== expectedState || doc.hasPendingRequest !== expectedPending;
                
                const typeMap: Record<string, string> = { 'AS IS': 'ASIS', 'TO BE': 'TOBE', 'FCE': 'FCE', 'PM': 'PM' };
                const typeCode = typeMap[doc.docType || ''] || doc.docType || '';
                const fullNomenclature = `${doc.project} - ${doc.microprocess} - ${typeCode} - ${doc.version}`;
                const isTooLong = fullNomenclature.length > 60;

                if (isInconsistent || isTooLong) {
                    const currentHash = getInconsistencyHash(doc);
                    if (doc.ignoredInconsistency !== currentHash) {
                        count++;
                        inconsistentDocs.push(doc);
                    }
                }
            });
            callback({ count, inconsistentDocs });
        };

        const unsubDocs = onSnapshot(collection(db, "documents"), (snap) => {
            docs = snap.docs.map(d => ({ ...d.data(), id: d.id } as Document));
            updateData();
        });

        const unsubMatrix = onSnapshot(collection(db, "process_matrix"), (snap) => {
            matrix = snap.docs.map(d => ({ ...d.data(), id: d.id }));
            updateData();
        });

        return () => {
            unsubDocs();
            unsubMatrix();
        };
    },

    repairRejectionNotifications: async (onProgress: (p: number, s: string) => void): Promise<{ repaired: number }> => {
        onProgress(10, "Buscando documentos rechazados...");
        const snap = await getDocs(collection(db, "documents"));
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as Document));
        
        // Filtrar documentos en versión par (rechazado)
        const rejectedDocs = docs.filter(doc => isEvenVersion(doc.version) && (doc.assignedTo || (doc.assignees && doc.assignees.length > 0)));
        
        let repairedCount = 0;
        const total = rejectedDocs.length;
        
        for (let i = 0; i < total; i++) {
            const docObj = rejectedDocs[i];
            const progress = 10 + (i / total) * 80;
            onProgress(progress, `Analizando: ${docObj.project} - ${docObj.title}...`);

            const recipients = new Set<string>();
            if (docObj.assignedTo && docObj.assignedTo !== 'system') recipients.add(docObj.assignedTo);
            if (docObj.assignees) docObj.assignees.forEach(uid => recipients.add(uid));

            for (const uid of recipients) {
                // Verificar si el usuario ya tiene una notificación para este documento en este estado
                const notifsSnap = await getDocs(query(
                    collection(db, "notifications"),
                    where("documentId", "==", docObj.id),
                    where("userId", "==", uid)
                ));
                
                const alreadyNotified = notifsSnap.docs.some(n => {
                    const d = n.data();
                    return d.title.includes("Rechazo") && d.title.includes(formatVersionForDisplay(docObj.version));
                });

                if (!alreadyNotified) {
                    const microName = docObj.microprocess || docObj.title.split(' - ')[0];
                    const displayVersion = formatVersionForDisplay(docObj.version);
                    const notifTitle = `Notificación Pendiente: Rechazo ${docObj.project} - ${microName}`;
                    const notifMsg = `Su documento ha sido rechazado (${displayVersion}). Por favor revise las observaciones en el historial. (Corrección automática de stock)`;
                    
                    await NotificationService.create(uid, docObj.id, 'COMMENT', notifTitle, notifMsg, 'Sistema (Reparación)');
                    repairedCount++;
                }
            }
        }
        
        onProgress(100, `Finalizado. Se crearon ${repairedCount} notificaciones recuperadas.`);
        return { repaired: repairedCount };
    }
};

export const DatabaseService = {
  exportData: async (): Promise<string> => {
    const collections = ["users", "documents", "history", "process_matrix", "notifications", "referents"];
    const exportObj: any = {};
    for (const colName of collections) {
      const snap = await getDocs(collection(db, colName));
      exportObj[colName] = snap.docs.map(d => {
        const data = d.data() as any;
        if (colName === 'users' && 'password' in data) {
          const { password: _ignored, ...rest } = data;
          return { ...rest, _id: d.id };
        }
        return { ...data, _id: d.id };
      });
    }
    return JSON.stringify(exportObj, null, 2);
  },

  importData: async (jsonContent: string): Promise<void> => {
    const data = JSON.parse(jsonContent);
    const collections = ["users", "documents", "history", "process_matrix", "notifications", "referents"];
    for (const colName of collections) {
      await deleteCollectionInBatches(colName);
      if (colName === 'users') {
        await deleteCollectionInBatches('authorized_emails');
      }
      if (data[colName]) {
        for (const item of data[colName]) {
          const { _id, password: _ignored, ...rest } = item;
          const docId = _id ? String(_id) : undefined;
          if (colName === 'users') {
            const emailLower = (rest.email || '').trim().toLowerCase();
            const cleanUser = { ...rest, email: emailLower };
            const finalId = docId || (await addDoc(collection(db, colName), cleanUser)).id;
            if (docId) {
              await setDoc(doc(db, colName, docId), cleanUser);
            }
            if (emailLower && emailLower.endsWith('@ugp-ssmso.cl')) {
              await setDoc(doc(db, 'authorized_emails', emailLower), {
                userId: finalId,
                email: emailLower,
                role: cleanUser.role,
                active: cleanUser.active !== false,
                updatedAt: new Date().toISOString()
              });
            }
          } else if (docId) {
            await setDoc(doc(db, colName, docId), rest);
          } else {
            await addDoc(collection(db, colName), rest);
          }
        }
      }
    }
  },

  clearAutomaticHistoryLogs: async (): Promise<number> => {
    const historyRef = collection(db, 'history');
    const q = query(historyRef, where('action', '==', 'Sincronización Sistema'));
    const snapshot = await getDocs(q);
    
    let deletedCount = 0;
    const batch = writeBatch(db);
    
    snapshot.docs.forEach((d) => {
      const data = d.data();
      if (data.comment && data.comment.includes('automática')) {
        batch.delete(d.ref);
        deletedCount++;
      }
    });
    
    if (deletedCount > 0) {
      await batch.commit();
    }
    return deletedCount;
  },

  alignMicroprocessNames: async (): Promise<{ updated: number }> => {
    // 1. Fetch all documents
    const docSnap = await getDocs(collection(db, "documents"));
    // 2. Fetch all process matrix entries
    const matrixSnap = await getDocs(collection(db, "process_matrix"));
    
    // Build a map of matrixId to process_matrix document name
    const matrixMap: Record<string, string> = {};
    matrixSnap.docs.forEach(doc => {
        matrixMap[doc.id] = doc.data().name;
    });

    let updatedCount = 0;
    const batch = writeBatch(db);

    docSnap.docs.forEach((d) => {
        const data = d.data();
        const project = data.project || '';
        const currentMicro = data.microprocess || '';
        if (!project || !currentMicro) return;

        // The original matrixId can be computed using current project and current doc microprocess
        const matrixId = generateMatrixId(project, currentMicro, data.macroprocess, data.process);
        const matrixName = matrixMap[matrixId];

        // If the process matrix contains this ID but its stored name is different,
        // it means there is a mismatch (caused by a rename)!
        if (matrixName && matrixName !== currentMicro) {
            const updatedTitle = data.title.split(' - ').map((part: string) => {
                if (normalizeHeader(part) === normalizeHeader(currentMicro)) {
                    return matrixName;
                }
                return part;
            }).join(' - ');

            batch.update(d.ref, {
                microprocess: matrixName,
                title: updatedTitle
            });
            updatedCount++;
        }
    });

    if (updatedCount > 0) {
        await batch.commit();
    }

    return { updated: updatedCount };
  },

  fullSystemResetAndImport: async (
    rulesCsv: string, 
    historyCsv: string, 
    onProgress: (percent: number, status: string) => void
  ): Promise<{ created: number, historyMatched: number }> => {
    onProgress(5, "Iniciando limpieza de base de datos...");
    await deleteCollectionInBatches("documents");
    await deleteCollectionInBatches("history");
    await deleteCollectionInBatches("process_matrix");
    await deleteCollectionInBatches("notifications");

    onProgress(20, "Procesando matriz de procesos...");
    const rulesRows = rulesCsv.split(/\r?\n/).filter(line => line.trim().length > 0);
    const dataRows = rulesRows.slice(1);
    
    let createdCount = 0;
    let historyMatchedCount = 0;

    for (const row of dataRows) {
        const parts = row.split(';').map(p => p.trim());
        if (parts.length < 5) continue;
        
        const [macro, proc, micro, analystsStr, project, asis, fce, pm, tobe] = parts;
        const requiredTypes: DocType[] = [];
        if (asis === '1') requiredTypes.push('AS IS');
        if (fce === '1') requiredTypes.push('FCE');
        if (pm === '1') requiredTypes.push('PM');
        if (tobe === '1') requiredTypes.push('TO BE');

        const analysts = analystsStr ? analystsStr.split(',').map(a => a.trim()).filter(a => a.length > 0) : [];
        const matrixId = generateMatrixId(project, micro, macro, proc);
        
        const nodeData = {
            project,
            macroprocess: macro,
            process: proc,
            name: micro,
            assignees: analysts,
            referentIds: [],
            requiredTypes,
            active: true
        };

        await setDoc(doc(db, "process_matrix", matrixId), nodeData);
        createdCount++;
    }

    onProgress(60, "Vinculando historial de documentos...");
    if (historyCsv && historyCsv.trim().length > 0) {
        const historyRows = historyCsv.split(/\r?\n/).filter(line => line.trim().length > 0).slice(1);
        const systemUser: User = { 
            id: 'system', 
            name: 'Sistema (Carga Inicial)', 
            role: UserRole.ADMIN, 
            email: 'sistema@ugp-ssmso.cl', 
            avatar: '', 
            organization: 'Soporte',
            active: true
        };

        for (const row of historyRows) {
            const parts = row.split(';').map(p => p.trim());
            if (parts.length < 5) continue;
            
            const [project, macro, proc, micro] = parts;
            const types: DocType[] = ['AS IS', 'FCE', 'PM', 'TO BE'];
            
            for (let i = 0; i < types.length; i++) {
                const vIdx = 4 + (i * 2);
                const fIdx = 5 + (i * 2);
                const version = parts[vIdx];
                const dateStr = parts[fIdx];
                
                if (version && version !== '-' && version !== '0') {
                    const { state, progress } = determineStateFromVersion(version);
                    const timestamp = parseSpanishDate(dateStr);
                    
                    const newDoc: Omit<Document, 'id'> = {
                        title: `${micro} - ${types[i]}`,
                        description: 'Carga histórica inicial',
                        authorId: 'system',
                        authorName: 'Sistema',
                        assignedTo: 'system',
                        assignees: [], 
                        state,
                        version,
                        progress,
                        hasPendingRequest: false,
                        files: [],
                        createdAt: timestamp,
                        updatedAt: timestamp,
                        project,
                        macroprocess: macro,
                        process: proc,
                        microprocess: micro,
                        docType: types[i]
                    };

                    const docRef = await addDoc(collection(db, "documents"), newDoc);
                    await HistoryService.log(
                        docRef.id, 
                        systemUser, 
                        'Migración Histórica', 
                        DocState.NOT_STARTED, 
                        state, 
                        'Carga inicial desde archivo histórico', 
                        version, 
                        timestamp
                    );
                    historyMatchedCount++;
                }
            }
        }
    }

    onProgress(100, "Finalizado.");
    return { created: createdCount, historyMatched: historyMatchedCount };
  }
};

export const SystemConfigService = {
  getMaintenanceMode: async (): Promise<boolean> => {
    try {
      const snap = await getDoc(doc(db, "config", "system"));
      if (!snap.exists()) return false;
      return !!snap.data().maintenanceMode;
    } catch {
      return false;
    }
  },
  setMaintenanceMode: async (enabled: boolean): Promise<void> => {
    await setDoc(doc(db, "config", "system"), { maintenanceMode: enabled }, { merge: true });
  },
  subscribeToMaintenanceMode: (callback: (enabled: boolean) => void) => {
    return onSnapshot(doc(db, "config", "system"), (snap) => {
      if (!snap.exists()) {
        callback(false);
      } else {
        callback(!!snap.data().maintenanceMode);
      }
    }, (error) => {
      console.error("Maintenance subscription error:", error);
    });
  },
  getReportVisibility: async (): Promise<GlobalReportVisibility> => {
    try {
      const snap = await getDoc(doc(db, "config", "system"));
      if (!snap.exists() || !snap.data().reportVisibility) {
        return { ...DEFAULT_GLOBAL_REPORT_VISIBILITY };
      }
      return { ...DEFAULT_GLOBAL_REPORT_VISIBILITY, ...snap.data().reportVisibility };
    } catch {
      return { ...DEFAULT_GLOBAL_REPORT_VISIBILITY };
    }
  },
  setReportVisibility: async (visibility: GlobalReportVisibility): Promise<void> => {
    await setDoc(doc(db, "config", "system"), { reportVisibility: visibility }, { merge: true });
  },
  subscribeToReportVisibility: (callback: (visibility: GlobalReportVisibility) => void) => {
    return onSnapshot(doc(db, "config", "system"), (snap) => {
      if (!snap.exists() || !snap.data().reportVisibility) {
        callback({ ...DEFAULT_GLOBAL_REPORT_VISIBILITY });
      } else {
        callback({ ...DEFAULT_GLOBAL_REPORT_VISIBILITY, ...snap.data().reportVisibility });
      }
    }, (error) => {
      console.error("Report visibility subscription error:", error);
    });
  }
};

export const DEFAULT_GLOBAL_REPORT_VISIBILITY: GlobalReportVisibility = {
  tabGestion: true,
  tabContinuity: true,
  tabMonthly: true,
  tabCoverage: true,
  tabDocProgress: true,
  tabBI: true,
  docProgressKpis: true,
  docProgressCharts: true,
  docProgressMacroBreakdown: true,
  docProgressTerminated: true,
  docProgressPercent: true,
  docProgressPhases: true
};