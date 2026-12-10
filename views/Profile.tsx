import React from 'react';
import { User, UserRole } from '../types';
import { UserCog, Mail, Shield, Building, Lock } from 'lucide-react';

interface Props {
  user: User;
  onUpdate: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.ADMIN]: 'Administrador',
  [UserRole.COORDINATOR]: 'Coordinador',
  [UserRole.ANALYST]: 'Analista',
  [UserRole.GUEST]: 'Visita (Solo Lectura)',
};

const Profile: React.FC<Props> = ({ user }) => {
  return (
    <div className="max-w-2xl mx-auto py-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <UserCog className="text-indigo-600" />
            Mi Perfil Institucional
          </h1>
          <p className="text-slate-500">Información de cuenta verificada bajo dominio institucional.</p>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 bg-slate-50/50 border-b border-slate-100 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-indigo-100 flex items-center justify-center text-2xl font-bold text-indigo-600 border-2 border-white shadow-sm overflow-hidden">
            {user.avatar ? <img src={user.avatar} alt={user.name} className="w-full h-full object-cover" /> : user.name.charAt(0)}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">{user.name}</h2>
            <p className="text-sm text-slate-500 font-mono">@{user.nickname || 'usuario'}</p>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-slate-400 uppercase mb-1 flex items-center gap-1">
                <Building size={12} /> Organización
              </label>
              <input
                type="text"
                value={user.organization}
                disabled
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-400 uppercase mb-1 flex items-center gap-1">
                <Shield size={12} /> Rol de Usuario
              </label>
              <input
                type="text"
                value={ROLE_LABELS[user.role] || user.role}
                disabled
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 cursor-not-allowed"
              />
            </div>
          </div>

          <hr className="border-slate-100" />

          <div>
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1 flex items-center gap-1">
              <Mail size={12} /> Correo Electrónico Institucional
            </label>
            <input
              type="email"
              value={user.email}
              disabled
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 cursor-not-allowed"
            />
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
            <Lock size={18} className="text-indigo-600 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-600 leading-relaxed">
              El acceso al sistema se gestiona mediante autenticación institucional <strong>@ugp-ssmso.cl</strong> y autorización previa del Administrador. Para cambios de rol, permisos o reasignación de correo, contacte al Administrador del SGD.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Profile;
