import { auth } from './firebaseConfig';
import {
    signInWithEmailAndPassword,
    signOut,
    User as FirebaseUser,
} from 'firebase/auth';

export const ALLOWED_INSTITUTIONAL_DOMAIN = '@ugp-ssmso.cl';

export const isInstitutionalEmail = (email?: string | null): boolean => {
    if (!email) return false;
    return email.trim().toLowerCase().endsWith(ALLOWED_INSTITUTIONAL_DOMAIN);
};

export const loginUser = async (email: string, password: string): Promise<FirebaseUser> => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!isInstitutionalEmail(normalizedEmail)) {
        throw new Error(`Acceso restringido exclusivamente a cuentas institucionales ${ALLOWED_INSTITUTIONAL_DOMAIN}.`);
    }
    const userCredential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    return userCredential.user;
};

export const logoutUser = async (): Promise<void> => {
    localStorage.removeItem('sgd_user_cache');
    sessionStorage.removeItem('sgd_auth_sync_done');
    await signOut(auth);
};