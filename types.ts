
export enum UserRole {
  ADMIN = 'ADMIN',
  COORDINATOR = 'COORDINATOR',
  ANALYST = 'ANALYST',
  GUEST = 'GUEST',
}

export interface User {
  id: string;
  email: string;
  name: string;
  nickname?: string;
  role: UserRole;
  avatar: string;
  organization: string;
  password?: string;
  active?: boolean;
  canAccessReports?: boolean;
  canAccessReportGestion?: boolean;
  canAccessReportContinuity?: boolean;
  canAccessReportMonthly?: boolean;
  canAccessReportCoverage?: boolean;
  canAccessReportDocProgress?: boolean;
  canAccessReferents?: boolean;
  canAccessReferentsByProcess?: boolean;
  canAccessReferentsDirectory?: boolean;
  canAccessGantt?: boolean;
  canAccessReuseMatrix?: boolean;
  canAccessReuseMatrixLink?: boolean;
  canAccessReuseMatrixView?: boolean;
  canAccessReuseMatrixIntersect?: boolean;
  canAccessStructure?: boolean;
  canAccessAssignments?: boolean;
  canAssignDefinedDocs?: boolean;
  canManageAssignments?: boolean;
  canAccessLog?: boolean;
  canAuditEvents?: boolean;
  canEditGanttDate?: boolean;
  canAddStructure?: boolean;
  canEditStructure?: boolean;
  canEditMasterData?: boolean;
  canAccessBIQueryBuilder?: boolean;
}

export interface Referent {
  id: string;
  name: string;
  email: string;
  specialty: string;
  organization: string;
}

export enum DocState {
  NOT_STARTED = 'NOT_STARTED',
  INITIATED = 'INITIATED',
  IN_PROCESS = 'IN_PROCESS',
  INTERNAL_REVIEW = 'INTERNAL_REVIEW',
  SENT_TO_REFERENT = 'SENT_TO_REFERENT',
  REFERENT_REVIEW = 'REFERENT_REVIEW',
  SENT_TO_CONTROL = 'SENT_TO_CONTROL',
  CONTROL_REVIEW = 'CONTROL_REVIEW',
  APPROVED = 'APPROVED'
}

export type DocType = 'AS IS' | 'FCE' | 'PM' | 'TO BE';

export interface DocFile {
  id: string;
  name: string;
  size: number;
  type: string;
  url: string;
  uploadedAt: string;
}

export interface DocHistory {
  id: string;
  documentId: string;
  userId: string;
  userName: string;
  action: string;
  previousState: DocState;
  newState: DocState;
  version?: string;
  comment: string;
  timestamp: string;
}

export interface Notification {
  id: string;
  userId: string;
  documentId: string;
  type: 'ASSIGNMENT' | 'APPROVAL' | 'REJECTION' | 'COMMENT' | 'UPLOAD';
  title: string;
  message: string;
  isRead: boolean;
  timestamp: string;
  actorName: string;
}

export interface Document {
  id: string;
  title: string;
  description: string;
  project?: string;
  macroprocess?: string;
  process?: string;
  microprocess?: string;
  docType?: DocType;
  authorId: string;
  authorName: string;
  assignedTo?: string;
  assignees: string[];
  assignedByName?: string;
  state: DocState;
  version: string;
  progress: number;
  hasPendingRequest?: boolean;
  files: DocFile[];
  createdAt: string;
  updatedAt: string;
  expectedEndDate?: string;
  ignoredInconsistency?: string;
  hasStartOrder?: boolean;
  startOrderDate?: string;
  startOrderByName?: string;
  startOrderById?: string;
}

export interface ProcessNode {
  name: string;
  docId: string;
  assignees: string[];
  referentIds?: string[];
  requiredTypes: DocType[];
  reusableLinks?: string[];
  active?: boolean;
  hasStartOrder?: boolean;
  startOrderDate?: string;
  startOrderByName?: string;
  startOrderById?: string;
}

export interface FullHierarchy {
  [project: string]: {
    [macro: string]: {
      [process: string]: ProcessNode[];
    };
  };
}

export interface UserHierarchy {
  [project: string]: {
    [macro: string]: {
      [process: string]: string[];
    };
  };
}

export interface ParsedFilenameResult {
  valido: boolean;
  errores: string[];
  proyecto?: string;
  microproceso?: string;
  tipo?: string;
  nomenclatura?: string;
  estado?: string;
  porcentaje?: number;
}

export interface GlobalReportVisibility {
  tabGestion: boolean;
  tabContinuity: boolean;
  tabMonthly: boolean;
  tabCoverage: boolean;
  tabDocProgress: boolean;
  tabBI: boolean;
  docProgressKpis: boolean;
  docProgressCharts: boolean;
  docProgressMacroBreakdown: boolean;
  docProgressTerminated: boolean;
  docProgressPercent: boolean;
  docProgressPhases: boolean;
}
