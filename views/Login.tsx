import React, { useState, useEffect } from 'react';
import { isInstitutionalEmail, ALLOWED_INSTITUTIONAL_DOMAIN } from '../services/firebaseAuthService';
import { AlertCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../services/firebaseConfig';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';

const AUTH_ERROR_KEY = 'sgd_auth_error';

const Login: React.FC = () => {
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        const storedError = sessionStorage.getItem(AUTH_ERROR_KEY);
        if (storedError) {
            setError(storedError);
            sessionStorage.removeItem(AUTH_ERROR_KEY);
        }
    }, []);

    const handleGoogleSignIn = async () => {
        setLoading(true);
        setError('');
        sessionStorage.removeItem(AUTH_ERROR_KEY);
        try {
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters({
                hd: 'ugp-ssmso.cl',
                prompt: 'select_account'
            });
            const credential = await signInWithPopup(auth, provider);
            const signedEmail = (credential.user?.email || '').trim().toLowerCase();
            if (!isInstitutionalEmail(signedEmail)) {
                await signOut(auth);
                setError(`Acceso denegado: solo se permiten cuentas institucionales ${ALLOWED_INSTITUTIONAL_DOMAIN} autorizadas.`);
                setLoading(false);
                return;
            }
            navigate('/');
        } catch (err: any) {
            if (err?.code === 'auth/popup-closed-by-user') {
                setLoading(false);
                return;
            }
            setError('No fue posible iniciar sesión con Google institucional.');
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-[#f1f5f9] p-4">
            <div className="bg-white p-10 rounded-[32px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.08)] w-full max-w-sm border border-slate-100 flex flex-col items-center">
                
                {/* Header Section */}
                <div className="text-center mb-10">
                    <h1 className="text-[44px] font-black text-[#1e293b] leading-tight mb-0">SGD</h1>
                    <p className="text-slate-500 text-base font-medium tracking-tight">Gestión Documental</p>
                </div>

                {error && (
                    <div className="w-full mb-5 animate-fadeIn p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-2.5">
                        <AlertCircle size={17} className="text-red-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-red-700 font-medium leading-snug">{error}</p>
                    </div>
                )}

                <div className="w-full">
                    {/* Primary Option: Google Institutional */}
                    <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={loading}
                        className="w-full bg-white border border-slate-200 py-4 px-4 rounded-2xl shadow-sm font-bold flex items-center justify-center gap-3 hover:bg-slate-50 hover:border-slate-300 transition-all active:scale-[0.97] disabled:opacity-50"
                    >
                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                        </svg>
                        <span className="text-sm text-[#334155] font-semibold">Ingresar con @ugp-ssmso.cl</span>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Login;
