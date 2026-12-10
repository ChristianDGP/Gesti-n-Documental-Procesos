import { useState, useEffect } from 'react';
import { auth, db } from '../services/firebaseConfig';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, deleteDoc, query, collection, where, getDocs } from 'firebase/firestore';
import { User, UserRole } from '../types';
import { UserService } from '../services/firebaseBackend';
import { ALLOWED_INSTITUTIONAL_DOMAIN, isInstitutionalEmail } from '../services/firebaseAuthService';

const AUTH_ERROR_KEY = 'sgd_auth_error';

const rejectSession = async (message: string) => {
    sessionStorage.setItem(AUTH_ERROR_KEY, message);
    localStorage.removeItem('sgd_user_cache');
    try {
        await signOut(auth);
    } catch (e) {
        console.error('Error al cerrar sesión rechazada:', e);
    }
};

export const useAuthStatus = () => {
    const [user, setUser] = useState<User | null>(null);
    const [cargando, setCargando] = useState(true);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            if (!firebaseUser) {
                localStorage.removeItem('sgd_user_cache');
                setUser(null);
                setCargando(false);
                return;
            }

            const rawEmail = firebaseUser.email || '';
            const normalizedEmail = rawEmail.trim().toLowerCase();

            // 1. Validación estricta de dominio institucional @ugp-ssmso.cl
            if (!isInstitutionalEmail(normalizedEmail)) {
                await rejectSession(
                    `Acceso denegado (${rawEmail || 'sin correo'}). Solo se permiten cuentas institucionales ${ALLOWED_INSTITUTIONAL_DOMAIN}.`
                );
                setUser(null);
                setCargando(false);
                return;
            }

            try {
                const userRef = doc(db, "users", firebaseUser.uid);
                const userSnap = await getDoc(userRef);

                if (userSnap.exists()) {
                    const { password: _ignored, ...rawUserData } = userSnap.data() as any;
                    const userData: User = { ...rawUserData, id: userSnap.id };

                    if (userData.active === false) {
                        await rejectSession("Su cuenta institucional se encuentra desactivada. Contacte al Administrador.");
                        setUser(null);
                        setCargando(false);
                        return;
                    }

                    // Sincronizar índice de correos autorizados en segundo plano para administradores
                    if (userData.role === UserRole.ADMIN && !sessionStorage.getItem('sgd_auth_sync_done')) {
                        sessionStorage.setItem('sgd_auth_sync_done', '1');
                        UserService.syncAllAuthorizedEmails();
                    }

                    setUser(userData);
                    localStorage.setItem('sgd_user_cache', JSON.stringify(userData));
                    setCargando(false);
                    return;
                }

                // 2. Primer inicio de sesión de un usuario previamente autorizado por el Administrador
                let existingProfile: User | null = null;
                let oldDocRef = null;

                const authEmailSnap = await getDoc(doc(db, "authorized_emails", normalizedEmail));
                if (authEmailSnap.exists()) {
                    const authMeta = authEmailSnap.data();
                    if (authMeta.active === false) {
                        await rejectSession("Su cuenta institucional se encuentra inactiva. Contacte al Administrador.");
                        setUser(null);
                        setCargando(false);
                        return;
                    }
                    if (authMeta.userId) {
                        const candidateRef = doc(db, "users", authMeta.userId);
                        const candidateSnap = await getDoc(candidateRef);
                        if (candidateSnap.exists()) {
                            existingProfile = { ...(candidateSnap.data() as any), id: candidateSnap.id };
                            oldDocRef = candidateRef;
                        }
                    }
                }

                if (!existingProfile) {
                    const qLower = query(collection(db, "users"), where("email", "==", normalizedEmail));
                    let querySnapshot = await getDocs(qLower);
                    if (querySnapshot.empty && rawEmail && rawEmail !== normalizedEmail) {
                        const qRaw = query(collection(db, "users"), where("email", "==", rawEmail));
                        querySnapshot = await getDocs(qRaw);
                    }
                    if (!querySnapshot.empty) {
                        const docFound = querySnapshot.docs[0];
                        existingProfile = { ...(docFound.data() as any), id: docFound.id };
                        oldDocRef = docFound.ref;
                    }
                }

                if (!existingProfile) {
                    await rejectSession(
                        `Su cuenta (${normalizedEmail}) no está autorizada para acceder al sistema. Solicite el alta previa al Administrador del SGD.`
                    );
                    setUser(null);
                    setCargando(false);
                    return;
                }

                if (existingProfile.active === false) {
                    await rejectSession("Su cuenta institucional se encuentra desactivada. Contacte al Administrador.");
                    setUser(null);
                    setCargando(false);
                    return;
                }

                const { password: _ignored, ...cleanExisting } = existingProfile as any;
                const migratedUser: User = {
                    ...cleanExisting,
                    id: firebaseUser.uid,
                    email: normalizedEmail,
                    avatar: firebaseUser.photoURL || cleanExisting.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanExisting.name || 'Usuario')}`,
                    active: true
                };

                const safeUser = JSON.parse(JSON.stringify(migratedUser));
                await setDoc(userRef, safeUser);
                await UserService.migrateLegacyReferences(existingProfile.id, firebaseUser.uid);

                if (oldDocRef && oldDocRef.id !== firebaseUser.uid) {
                    try {
                        await deleteDoc(oldDocRef);
                    } catch (e) {
                        console.warn("No se pudo eliminar perfil temporal previo:", e);
                    }
                }

                setUser(migratedUser);
                localStorage.setItem('sgd_user_cache', JSON.stringify(migratedUser));
            } catch (error) {
                console.error("Error verificando autorización del usuario:", error);
                await rejectSession("No fue posible validar su autorización de acceso. Contacte al Administrador.");
                setUser(null);
            } finally {
                setCargando(false);
            }
        });

        return () => unsubscribe();
    }, []);

    return { user, cargando };
};