# Ficha Técnica de Arquitectura, Seguridad y Respaldos
**Sistema de Gestión Documental (SGD) — Departamento de Gestión de Procesos (DGP / UGP SSMSO)**

---

## 1. Identificación del Activo y Alcance
* **Nombre del sistema:** Sistema de Gestión Documental (SGD)
* **Propósito:** Trazabilidad de estados, control de versiones, flujo de aprobaciones y seguimiento de avance de levantamiento de procesos (`AS IS`, `FCE`, `PM`, `TO BE`).
* **Subdominios operativos evaluados:**
  * `https://dgp-sgd.vercel.app`
  * `https://dgp-gestion-procesos.vercel.app`
* **Marco normativo de referencia:** Ley N° 21.663 (artículos 7° y 8° sobre gestión de riesgos y continuidad operacional) y Res. Ex. N° 785 del Minsal (estándares de desarrollo seguro e inventario de activos).

---

## 2. Arquitectura Tecnológica
El sistema opera bajo una arquitectura web SPA (*Single Page Application*) desacoplada y sin servidor intermedio propio (*serverless*):

1. **Capa de Presentación (Frontend):**
   * **Tecnología:** React 19 + TypeScript + Vite + Tailwind CSS.
   * **Alojamiento:** Vercel (despliegue estático cifrado sobre HTTPS/TLS). No ejecuta procesos backend propios ni almacena archivos de usuario en el servidor web.
2. **Capa de Autenticación (Identidad):**
   * **Servicio:** Firebase Authentication (`gestion-documental-procesos`).
   * **Mecanismo principal:** Google Sign-In institucional restringido al dominio `@ugp-ssmso.cl` (`hd: 'ugp-ssmso.cl'`) y cuentas institucionales previamente habilitadas por el Administrador.
3. **Capa de Datos (Persistencia):**
   * **Servicio:** Google Cloud Firestore (Base de datos NoSQL gestionada con cifrado en tránsito vía TLS y en reposo administrado por Google Cloud).
   * **Colecciones principales:**
     * `users`: Perfiles, roles y permisos granulares de usuarios autorizados.
     * `authorized_emails`: Índice de correos institucionales habilitados para validación de primer ingreso.
     * `process_matrix`: Estructura jerárquica (Proyecto, Macroproceso, Proceso, Microproceso) y asignaciones.
     * `documents`: Metadatos de avance documental (título, versión, estado, porcentaje, responsable, fechas).
     * `history`: Bitácora cronológica de transiciones y observaciones del flujo.
     * `notifications`: Alertas operativas internas entre analistas, coordinadores y administradores.
     * `referents`: Directorio de referentes técnicos asociados a procesos.
     * `config` / `settings`: Configuración global (modo mantención, visibilidad de reportes y clasificaciones).

---

## 3. Clasificación de la Información Tratada
* **Naturaleza de los datos:** Metadatos administrativos de seguimiento de proyectos de procesos (nomenclatura, estado, versión, porcentaje de avance, historial de revisiones y asignatarios internos).
* **Exclusión de datos sensibles y archivos:**
  * El sistema **no permite subir, almacenar ni descargar archivos adjuntos** (Word, PDF, Bizagi u otros documentos institucionales).
  * El sistema **no almacena ni procesa datos clínicos, fichas de pacientes, datos personales sensibles (Ley N° 19.628) ni oficios reservados**.

---

## 4. Controles de Acceso y Seguridad (`firestore.rules`)
Los controles de acceso se aplican en **doble capa** (cliente y reglas declarativas de base de datos en `/firestore.rules`):

1. **Cierre total de auto-registro:**
   * Se eliminó la opción de creación de cuentas desde la pantalla de inicio de sesión (`views/Login.tsx` y `services/firebaseAuthService.ts`).
   * Los usuarios nuevos que no hayan sido dados de alta previamente por el Administrador no pueden crear perfil ni acceder a datos.
2. **Restricción estricta de dominio institucional:**
   * Tanto el cliente (`hooks/useAuthStatus.ts`) como las reglas de Firestore (`hasInstitutionalEmail()`) validan que el correo autenticado pertenezca exclusivamente al dominio **`@ugp-ssmso.cl`**. Cualquier cuenta personal (`@gmail.com`, etc.) o de otro dominio es rechazada automáticamente cerrando la sesión.
3. **Pre-autorización y estado activo:**
   * El acceso requiere que el usuario exista en `users` (o en `authorized_emails` en su primer ingreso) con estado `active != false`. Si un administrador inactiva una cuenta, tanto la sesión como las lecturas/escrituras en Firestore quedan bloqueadas de inmediato.
4. **Control de Acceso Basado en Roles (RBAC):**
   * `ADMIN`: Administración total (usuarios, permisos, respaldos/restauración, modo mantenimiento, eliminación de registros).
   * `COORDINATOR`: Supervisión, revisiones y reportes según permisos asignados.
   * `ANALYST`: Gestión de procesos y documentos asignados.
   * `GUEST`: Acceso estrictamente de **solo lectura** (bloqueo de escritura en Firestore mediante `isNotGuest()`).
5. **Ausencia de credenciales en texto plano:**
   * No se almacenan contraseñas en Firestore ni existen usuarios simulados/por defecto en el código fuente.

---

## 5. Respaldos y Continuidad Operacional (Ley N° 21.663)
Para resguardar la continuidad operativa y disponibilidad de los metadatos del Departamento:

1. **Respaldo completo bajo demanda (Exportación JSON):**
   * Disponible exclusivamente para el rol `ADMIN` en el módulo **Administración → Base de Datos** (`views/AdminDatabase.tsx`).
   * La función **`Descargar JSON`** (`DatabaseService.exportData()`) genera un archivo estructurado (`sgd_backup_AAAA-MM-DD.json`) con el respaldo íntegro de las colecciones operativas: `users`, `documents`, `history`, `process_matrix`, `notifications` y `referents`.
2. **Frecuencia y custodia recomendada:**
   * Realizar exportación periódica semanal (y previa a cualquier mantención mayor o cambio masivo de estructura).
   * Almacenar los archivos JSON generados en el repositorio institucional oficial (unidad de red / almacenamiento institucional del Servicio autorizado) con acceso restringido a la jefatura/administración de la Unidad.
3. **Procedimiento de restauración y recuperación:**
   * Ante pérdida o inconsistencia de datos, el Administrador activa el **Modo Mantenimiento** (bloquea la operación de usuarios no administradores en tiempo real mediante `config/system`), ejecuta la función **`Cargar JSON`** (`DatabaseService.importData()`) seleccionando el último respaldo íntegro verificado, valida los conteos en el Dashboard y desactiva el Modo Mantenimiento.
4. **Infraestructura administrada y control de cambios:**
   * El código fuente y las reglas de seguridad (`firestore.rules`) se mantienen versionados en el repositorio Git de la Unidad, permitiendo trazabilidad de cambios y auditoría de lectura por parte de Seguridad de la Información.
