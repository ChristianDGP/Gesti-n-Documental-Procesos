import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { DatabaseService, SystemConfigService, DocumentService, DEFAULT_GLOBAL_REPORT_VISIBILITY } from '../services/firebaseBackend';
import { GlobalReportVisibility } from '../types';
import { Download, Upload, Database, AlertTriangle, Save, FileSpreadsheet, RefreshCw, CheckSquare, Clock, Search, Hammer, Power, BellRing, Eye, EyeOff, PieChart, RotateCcw } from 'lucide-react';

const AdminDatabase: React.FC = () => {
  const navigate = useNavigate();
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isMaintenanceActive, setIsMaintenanceActive] = useState(false);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  const [reportVisibility, setReportVisibility] = useState<GlobalReportVisibility>({ ...DEFAULT_GLOBAL_REPORT_VISIBILITY });
  const [savingReportKey, setSavingReportKey] = useState<string | null>(null);
  
  // RESET & INIT STATE
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    const unsub = SystemConfigService.subscribeToMaintenanceMode(setIsMaintenanceActive);
    const unsubReports = SystemConfigService.subscribeToReportVisibility(setReportVisibility);
    return () => {
      unsub();
      unsubReports();
    };
  }, []);

  const handleToggleReportVisibility = async (key: keyof GlobalReportVisibility) => {
    if (savingReportKey) return;
    const nextState: GlobalReportVisibility = {
      ...reportVisibility,
      [key]: !reportVisibility[key]
    };
    setReportVisibility(nextState);
    setSavingReportKey(key);
    try {
      await SystemConfigService.setReportVisibility(nextState);
    } catch (e) {
      console.error(e);
      alert('Error al actualizar la visibilidad global de reportes');
    } finally {
      setSavingReportKey(null);
    }
  };

  const handleRestoreAllReports = async () => {
    if (savingReportKey) return;
    setSavingReportKey('ALL');
    const nextState: GlobalReportVisibility = { ...DEFAULT_GLOBAL_REPORT_VISIBILITY };
    setReportVisibility(nextState);
    try {
      await SystemConfigService.setReportVisibility(nextState);
    } catch (e) {
      console.error(e);
      alert('Error al restaurar la visibilidad de los reportes');
    } finally {
      setSavingReportKey(null);
    }
  };

  const handleToggleMaintenance = async () => {
    if (togglingMaintenance) return;
    const nextState = !isMaintenanceActive;
    if (nextState && !window.confirm('¿Activar modo mantenimiento? Todos los usuarios (excepto Admin) serán bloqueados de inmediato.')) return;
    if (!nextState && !window.confirm('¿Desactivar modo mantenimiento? Los usuarios podrán volver a ingresar.')) return;

    setTogglingMaintenance(true);
    try {
        await SystemConfigService.setMaintenanceMode(nextState);
    } catch (e) {
        alert("Error al cambiar estado de mantenimiento");
    } finally {
        setTogglingMaintenance(false);
    }
  };
  const [resetProgress, setResetProgress] = useState(0);
  const [resetStatus, setResetStatus] = useState<string>('Esperando inicio...');
  const [userConfirmed, setUserConfirmed] = useState(false); 
  
  const [isRepairingNotifs, setIsRepairingNotifs] = useState(false);
  const [repairProgress, setRepairProgress] = useState(0);
  const [repairStatus, setRepairStatus] = useState('');

  const handleRepairNotifs = async () => {
    if (!window.confirm('¿Desea crear retroactivamente las notificaciones de rechazo faltantes para los analistas asignados?')) return;
    
    setIsRepairingNotifs(true);
    try {
        const result = await (DocumentService as any).repairRejectionNotifications((p: number, s: string) => {
            setRepairProgress(p);
            setRepairStatus(s);
        });
        alert(`Operación exitosa: Se recuperaron ${result.repaired} notificaciones.`);
    } catch (e: any) {
        alert("Error: " + e.message);
    } finally {
        setIsRepairingNotifs(false);
        setRepairProgress(0);
        setRepairStatus('');
    }
  };

  const [isAligningMicros, setIsAligningMicros] = useState(false);

  const handleAlignMicroprocesses = async () => {
    if (!window.confirm('¿Desea alinear retroactivamente los nombres de microprocesos de los documentos existentes con los de la estructura de procesos actual?')) return;
    
    setIsAligningMicros(true);
    try {
        const result = await (DatabaseService as any).alignMicroprocessNames();
        alert(`Operación exitosa: Se alinearon ${result.updated} documentos con los nuevos nombres de microproceso.`);
    } catch (e: any) {
        alert("Error: " + e.message);
    } finally {
        setIsAligningMicros(false);
    }
  };

  const [rulesFile, setRulesFile] = useState<File | null>(null);
  const [historyFile, setHistoryFile] = useState<File | null>(null);
  
  const rulesInputRef = useRef<HTMLInputElement>(null);
  const historyInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const jsonString = await DatabaseService.exportData();
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const date = new Date().toISOString().split('T')[0];
      a.download = `sgd_backup_${date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      alert('Error al generar el respaldo.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];

    if (!window.confirm(`¿Restaurar desde "${file.name}"? Se perderán los datos actuales.`)) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
    }

    setIsImporting(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        await DatabaseService.importData(content);
        alert('Base de datos restaurada exitosamente.');
        navigate('/'); 
      } catch (error: any) {
        alert('Error al restaurar: ' + error.message);
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIsImporting(false);
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteReset = async () => {
      if (!rulesFile) {
          alert("El archivo de Reglas/Estructura es obligatorio.");
          return;
      }
      // History file is optional but recommended
      
      if (!userConfirmed) {
          alert("Debe confirmar que entiende que se eliminarán los datos.");
          return;
      }

      setIsResetting(true);
      setResetProgress(1); 
      setResetStatus('Leyendo archivos locales...');

      setTimeout(async () => {
          try {
              // Read Rules
              const rulesContent = await readFileContent(rulesFile, 'ISO-8859-1');
              
              // Read History if available
              let historyContent = '';
              if (historyFile) {
                  historyContent = await readFileContent(historyFile, 'ISO-8859-1');
              }

              setResetStatus('Conectando con base de datos...');
              console.log("Iniciando carga híbrida...");
              
              const result = await DatabaseService.fullSystemResetAndImport(
                  rulesContent,
                  historyContent,
                  (percent, status) => {
                      console.log(`Progreso: ${percent}% - ${status}`);
                      setResetProgress(percent);
                      if (status) setResetStatus(status);
                  }
              );

              setResetStatus('¡Éxito! Redirigiendo...');
              setResetProgress(100);
              
              setTimeout(() => {
                  alert(`CARGA EXITOSA.\n\nMicroprocesos: ${result.created}\nDocumentos Históricos Vinculados: ${result.historyMatched}`);
                  navigate('/'); 
              }, 500);

          } catch (error: any) {
              console.error(error);
              setResetStatus('Error Crítico: ' + error.message);
              setIsResetting(false); 
              alert("Error durante la carga: " + error.message);
          }
      }, 200);
  };

  const readFileContent = (file: File, encoding: string = 'UTF-8'): Promise<string> => {
      return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.onerror = (e) => reject(e);
          reader.readAsText(file, encoding);
      });
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Database className="text-indigo-600" />
            Base de Datos
          </h1>
          <p className="text-slate-500">Gestión de respaldos, recuperación y migración de datos.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Card 0: Maintenance Mode */}
        <div className={`p-6 rounded-xl shadow-sm border transition-all duration-300 ${isMaintenanceActive ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
            <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-4 ${isMaintenanceActive ? 'bg-amber-500 text-white animate-pulse' : 'bg-slate-100 text-slate-500'}`}>
                <Hammer size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-1">Modo Mantenimiento</h2>
            <div className="flex items-center gap-2 mb-4">
                <span className={`text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-widest ${isMaintenanceActive ? 'bg-amber-200 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>
                    {isMaintenanceActive ? 'SITIO CERRADO' : 'SITIO OPERATIVO'}
                </span>
            </div>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
                Bloquea el acceso a todos los usuarios (Analistas, Coordinadores y Visitas). 
                Úselo durante actualizaciones críticas o cierres administrativos.
            </p>
            <button 
                onClick={handleToggleMaintenance}
                disabled={togglingMaintenance}
                className={`w-full flex items-center justify-center px-4 py-3 rounded-lg transition-all font-black text-xs uppercase tracking-widest shadow-sm disabled:opacity-70
                    ${isMaintenanceActive 
                        ? 'bg-amber-600 hover:bg-amber-700 text-white' 
                        : 'bg-slate-800 hover:bg-slate-900 text-white'}`}
            >
                {togglingMaintenance ? <RefreshCw size={18} className="animate-spin" /> : (
                    <>
                        <Power size={18} className="mr-2" />
                        {isMaintenanceActive ? 'Abrir Sitio' : 'Activar Mantenimiento'}
                    </>
                )}
            </button>
        </div>

        {/* Card 1: Backup */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
            <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mb-4 text-green-600">
                <Download size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Generar Respaldo</h2>
            <p className="text-sm text-slate-500 mb-6">
                Descarga una copia completa de la base de datos actual (JSON).
            </p>
            <button 
                onClick={handleExport}
                disabled={isExporting}
                className="w-full flex items-center justify-center px-4 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors font-medium shadow-sm disabled:opacity-70"
            >
                {isExporting ? 'Generando...' : (
                    <>
                        <Save size={18} className="mr-2" />
                        Descargar JSON
                    </>
                )}
            </button>
        </div>

        {/* Card: Global Report Visibility Manager */}
        {(() => {
          const tabItems: { key: keyof GlobalReportVisibility; label: string; desc: string }[] = [
            { key: 'tabGestion', label: 'Reportes de Gestión', desc: 'KPIs ejecutivos, flujos y desempeño general' },
            { key: 'tabContinuity', label: 'Monitor de Continuidad', desc: 'Cuellos de botella y antigüedad de documentos' },
            { key: 'tabMonthly', label: 'Cierre Mensual', desc: 'Consolidado histórico de cierre por mes' },
            { key: 'tabCoverage', label: 'Gestión por Procesos', desc: 'Mapa jerárquico de cobertura documental' },
            { key: 'tabDocProgress', label: 'Avance por Documento', desc: 'Pestaña completa de avance y matrices por documento' },
            { key: 'tabBI', label: 'Constructor de Consultas (BI)', desc: 'Tablas dinámicas y cruces personalizados' },
          ];
          const docProgressItems: { key: keyof GlobalReportVisibility; label: string; desc: string }[] = [
            { key: 'docProgressKpis', label: 'Tarjetas KPI (Avance General)', desc: 'Resumen porcentual general y por tipo de documento' },
            { key: 'docProgressCharts', label: 'Gráficos de Avance y Composición', desc: 'Gráfico de barras y tortas de estado documental' },
            { key: 'docProgressMacroBreakdown', label: 'Desglose de Reportería por Macroproceso', desc: 'Tabla drill-down por estados y avance' },
            { key: 'docProgressTerminated', label: 'Cantidades Terminados y No Terminados', desc: 'Tabla de conteo terminado vs pendiente' },
            { key: 'docProgressPercent', label: 'Porcentaje de Avance por Documento', desc: 'Tabla porcentual por AS IS, FCE, PM y TO BE' },
            { key: 'docProgressPhases', label: 'Cantidades por Fase de Gestión Documental', desc: 'Tabla de flujo DGP, Referente, C.G. y Terminado' },
          ];
          const hiddenCount = (Object.keys(DEFAULT_GLOBAL_REPORT_VISIBILITY) as (keyof GlobalReportVisibility)[])
            .filter(k => reportVisibility[k] === false).length;

          const renderToggleRow = (item: { key: keyof GlobalReportVisibility; label: string; desc: string }, parentDisabled?: boolean) => {
            const isVisible = reportVisibility[item.key] !== false;
            const isSaving = savingReportKey === item.key || savingReportKey === 'ALL';
            return (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-3 p-3 rounded-lg border transition-all ${
                  !isVisible
                    ? 'bg-rose-50/60 border-rose-200/80'
                    : parentDisabled
                      ? 'bg-slate-50/70 border-slate-200/60 opacity-60'
                      : 'bg-slate-50/60 border-slate-200/80 hover:border-indigo-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {isVisible ? (
                      <Eye size={14} className="text-emerald-600 shrink-0" />
                    ) : (
                      <EyeOff size={14} className="text-rose-600 shrink-0" />
                    )}
                    <span className={`text-xs font-bold truncate ${isVisible ? 'text-slate-800' : 'text-rose-800 line-through decoration-rose-400'}`}>
                      {item.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 pl-5 truncate">{item.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleReportVisibility(item.key)}
                  disabled={!!savingReportKey}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    isVisible ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-slate-300 hover:bg-slate-400'
                  }`}
                  title={isVisible ? 'Ocultar globalmente' : 'Mostrar globalmente'}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                      isVisible ? 'translate-x-5' : 'translate-x-0'
                    } ${isSaving ? 'animate-pulse' : ''}`}
                  />
                </button>
              </div>
            );
          };

          return (
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 md:col-span-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-5 border-b border-slate-100">
                <div className="flex items-start gap-4">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${hiddenCount > 0 ? 'bg-indigo-100 text-indigo-600' : 'bg-slate-100 text-slate-600'}`}>
                    <PieChart size={24} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-lg font-bold text-slate-800">Visibilidad Global de Reportes</h2>
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border ${
                        hiddenCount > 0
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {hiddenCount > 0 ? `${hiddenCount} oculto${hiddenCount === 1 ? '' : 's'} globalmente` : 'Todos visibles'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 mt-1">
                      Oculta o habilita pestañas de <b>Reportes</b> y secciones internas de <b>Avance por Documento</b> de forma global para todos los usuarios por igual.
                    </p>
                  </div>
                </div>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreAllReports}
                    disabled={!!savingReportKey}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-colors shrink-0 self-start sm:self-center disabled:opacity-60"
                  >
                    <RotateCcw size={14} />
                    Mostrar Todos
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2.5">
                  <h3 className="text-[11px] font-black text-slate-500 uppercase tracking-widest px-1">
                    Pestañas Principales de Reportes
                  </h3>
                  <div className="space-y-2">
                    {tabItems.map(item => renderToggleRow(item))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-[11px] font-black text-slate-500 uppercase tracking-widest">
                      Secciones en "Avance por Documento"
                    </h3>
                    {reportVisibility.tabDocProgress === false && (
                      <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                        Pestaña oculta
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {docProgressItems.map(item => renderToggleRow(item, reportVisibility.tabDocProgress === false))}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Card 2: Restore JSON */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
            <div className="w-12 h-12 bg-orange-100 rounded-full flex items-center justify-center mb-4 text-orange-600">
                <Upload size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Restaurar Sistema (JSON)</h2>
            <p className="text-sm text-slate-500 mb-6">
                Sube un archivo de respaldo (.json) para restaurar el sistema. 
            </p>
            
            <input 
                type="file" 
                ref={fileInputRef}
                accept=".json"
                onChange={handleJsonRestore}
                className="hidden"
            />
            
            <button 
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
                className="w-full flex items-center justify-center px-4 py-3 bg-slate-800 hover:bg-slate-900 text-white rounded-lg transition-colors font-medium shadow-sm disabled:opacity-70"
            >
                {isImporting ? 'Restaurando...' : (
                    <>
                        <Upload size={18} className="mr-2" />
                        Subir Respaldo
                    </>
                )}
            </button>
        </div>

        {/* Card 3: Cleanup History */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mb-4 text-blue-600">
                <Clock size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Limpieza de Historial</h2>
            <p className="text-sm text-slate-500 mb-6">
                Elimina los registros de sincronización automática generados por el sistema.
            </p>
            <button 
                onClick={async () => {
                    if (window.confirm('¿Seguro que desea eliminar los mensajes de corrección automática del historial?')) {
                        try {
                            const count = await DatabaseService.clearAutomaticHistoryLogs();
                            alert(`Limpieza completada. Se eliminaron ${count} registros.`);
                        } catch (e: any) {
                            alert('Error: ' + e.message);
                        }
                    }
                }}
                className="w-full flex items-center justify-center px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-medium shadow-sm mb-4"
            >
                <RefreshCw size={18} className="mr-2" />
                Limpiar Logs Automáticos
            </button>
        </div>

        {/* Card 4: Repair Notifications */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
            <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center mb-4 text-indigo-600">
                <BellRing size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Reparar Notificaciones</h2>
            <p className="text-sm text-slate-500 mb-6">
                Genera notificaciones de rechazo retroactivas para los analistas asignados que no las recibieron.
            </p>
            <button 
                onClick={handleRepairNotifs}
                disabled={isRepairingNotifs}
                className="w-full flex items-center justify-center px-4 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors font-medium shadow-sm disabled:opacity-70"
            >
                {isRepairingNotifs ? <RefreshCw size={18} className="animate-spin" /> : (
                    <>
                        <RefreshCw size={18} className="mr-2" />
                        Reparar Stock Notif.
                    </>
                )}
            </button>
            {isRepairingNotifs && (
                <div className="mt-4 space-y-2">
                    <div className="flex justify-between text-[10px] font-bold text-indigo-600 uppercase">
                        <span>{repairStatus}</span>
                        <span>{Math.round(repairProgress)}%</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-indigo-600 h-full transition-all" style={{ width: `${repairProgress}%` }}></div>
                    </div>
                </div>
            )}
        </div>

        {/* Card 5: Align Microprocess Names */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
            <div className="w-12 h-12 bg-sky-100 rounded-full flex items-center justify-center mb-4 text-sky-600">
                <RefreshCw size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Alinear Microprocesos</h2>
            <p className="text-sm text-slate-500 mb-6">
                Sincroniza y actualiza retroactivamente los nombres de microproceso en los documentos si fueron modificados en la matriz.
            </p>
            <button 
                onClick={handleAlignMicroprocesses}
                disabled={isAligningMicros}
                className="w-full flex items-center justify-center px-4 py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition-colors font-medium shadow-sm disabled:opacity-70 font-bold text-xs uppercase tracking-wider"
            >
                {isAligningMicros ? <RefreshCw size={18} className="animate-spin" /> : (
                    <>
                        <RefreshCw size={18} className="mr-2" />
                        Sincronizar Documentos
                    </>
                )}
            </button>
        </div>

        {/* MAIN CARD: FULL SYSTEM RESET */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-red-200 md:col-span-2 relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-red-500"></div>
            <div className="flex flex-col md:flex-row gap-8">
                <div className="flex-1">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center text-red-600">
                            <RefreshCw size={24} />
                        </div>
                        <div>
                            <h2 className="text-xl font-bold text-slate-900">Carga Híbrida (Reglas + Histórico)</h2>
                            <p className="text-sm text-red-600 font-semibold flex items-center gap-1">
                                <AlertTriangle size={14} /> Reset Total + Estructura + Estado Actual
                            </p>
                        </div>
                    </div>
                    
                    <div className="text-sm text-slate-600 mb-6">
                        Este proceso <b>borra todo</b> y reconstruye el sistema usando dos fuentes:
                        <ul className="list-disc pl-5 mt-2 space-y-1">
                            <li><b>Reglas:</b> Define la estructura del árbol y los documentos obligatorios.</li>
                            <li><b>Histórico:</b> Define la versión, fecha y estado actual de cada documento.</li>
                        </ul>
                    </div>

                    <div className="space-y-4">
                        {/* File 1: Rules */}
                        <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 hover:border-indigo-300 transition-colors">
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-sm font-bold text-slate-700 flex items-center gap-2"><FileSpreadsheet size={16}/> 1. CSV Reglas (Estructura)</span>
                                {rulesFile ? <span className="text-xs font-bold text-green-600 bg-green-100 px-2 py-0.5 rounded">Cargado</span> : <span className="text-xs text-red-400 font-medium">Priorizado</span>}
                            </div>
                            <div className="text-xs text-slate-500 mb-3">
                                <p>Macro; Proceso; Micro; Analista; Proyecto;</p>
                                <p>ASIS; FCE; PM; TOBE (Flags 0/1)</p>
                            </div>
                            <div className="flex gap-3 items-center">
                                <input 
                                    type="file" 
                                    ref={rulesInputRef}
                                    accept=".csv,.txt"
                                    onChange={(e) => setRulesFile(e.target.files?.[0] || null)}
                                    className="hidden"
                                />
                                <button 
                                    onClick={() => rulesInputRef.current?.click()}
                                    className="px-3 py-1.5 bg-white border border-slate-300 text-slate-600 text-xs rounded hover:bg-slate-50 font-medium"
                                >
                                    Seleccionar Archivo
                                </button>
                                <span className="text-xs text-slate-500 truncate max-w-[200px]">{rulesFile?.name || '...'}</span>
                            </div>
                        </div>

                        {/* File 2: History */}
                        <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 hover:border-indigo-300 transition-colors">
                            <div className="flex justify-between items-center mb-2">
                                <span className="text-sm font-bold text-slate-700 flex items-center gap-2"><Clock size={16}/> 2. CSV Histórico (Estado)</span>
                                {historyFile ? <span className="text-xs font-bold text-green-600 bg-green-100 px-2 py-0.5 rounded">Cargado</span> : <span className="text-xs text-slate-400 font-medium">Opcional</span>}
                            </div>
                            <div className="text-xs text-slate-500 mb-3">
                                <p>Proyecto; Macro; Proceso; Micro;</p>
                                <p>Ver/Fecha (ASIS); Ver/Fecha (FCE); ...</p>
                            </div>
                            <div className="flex gap-3 items-center">
                                <input 
                                    type="file" 
                                    ref={historyInputRef}
                                    accept=".csv,.txt"
                                    onChange={(e) => setHistoryFile(e.target.files?.[0] || null)}
                                    className="hidden"
                                />
                                <button 
                                    onClick={() => historyInputRef.current?.click()}
                                    className="px-3 py-1.5 bg-white border border-slate-300 text-slate-600 text-xs rounded hover:bg-slate-50 font-medium"
                                >
                                    Seleccionar Archivo
                                </button>
                                <span className="text-xs text-slate-500 truncate max-w-[200px]">{historyFile?.name || '...'}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex flex-col justify-center items-center md:w-1/3 gap-4 border-l border-slate-100 md:pl-6">
                     <div className="bg-indigo-50 p-3 rounded text-xs text-indigo-800 w-full mb-2">
                        <p className="font-bold mb-1 border-b border-indigo-100 pb-1">El proceso realizará:</p>
                        <ol className="list-decimal pl-4 space-y-1 mt-1">
                            <li>Eliminar Base de Datos actual.</li>
                            <li>Crear estructura base desde (1).</li>
                            <li>Actualizar estado/fecha desde (2).</li>
                            <li>Si no hay (2), inicia en 0.0.</li>
                        </ol>
                     </div>

                     <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer p-2 rounded hover:bg-slate-50 w-full">
                        <div className="relative flex items-center">
                            <input 
                                type="checkbox" 
                                checked={userConfirmed}
                                onChange={(e) => setUserConfirmed(e.target.checked)}
                                disabled={isResetting}
                                className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-slate-300 shadow-sm checked:bg-red-600 checked:border-red-600"
                            />
                            <CheckSquare className="absolute w-4 h-4 text-white opacity-0 peer-checked:opacity-100 pointer-events-none" size={12} />
                        </div>
                        <span>Confirmo <b>eliminar datos</b> y recargar.</span>
                     </label>

                     <button 
                        onClick={handleExecuteReset}
                        disabled={isResetting || !rulesFile || !userConfirmed}
                        className={`w-full flex items-center justify-center px-4 py-3 rounded-lg transition-all font-bold shadow-md text-white text-sm
                            ${(rulesFile && userConfirmed) 
                                ? 'bg-red-600 hover:bg-red-700 hover:shadow-lg transform active:scale-95' 
                                : 'bg-slate-300 cursor-not-allowed opacity-70'}`}
                    >
                        {isResetting ? (
                            <span className="flex items-center animate-pulse">
                                <RefreshCw size={16} className="animate-spin mr-2" /> PROCESANDO...
                            </span>
                        ) : 'EJECUTAR CARGA'}
                    </button>
                    
                    {/* Barra de Progreso */}
                    {isResetting && (
                        <div className="w-full bg-white p-3 rounded-lg border border-red-100 shadow-sm mt-2 transition-all duration-300">
                             <div className="flex justify-between text-xs text-red-700 font-bold mb-2">
                                <span>Progreso</span>
                                <span>{resetProgress}%</span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden border border-slate-200">
                                <div 
                                    className="bg-red-500 h-3 rounded-full transition-all duration-300 ease-out" 
                                    style={{ width: `${resetProgress}%` }}
                                ></div>
                            </div>
                            <p className="text-[10px] text-center text-slate-500 mt-2 font-mono bg-slate-50 p-1 rounded border border-slate-100 truncate">
                                {resetStatus}
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>

      </div>
    </div>
  );
};

export default AdminDatabase;