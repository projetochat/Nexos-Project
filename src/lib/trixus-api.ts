import { readConversationRoutingResponse } from "./conversation-routing-response";
import type { DashboardComponentConfig } from "./dashboard-components";
import type { MenuLayout } from "./menu-layout";
import { publicSetting } from "@/lib/public-runtime-config";
import { adoptLocalSessionStorage, assertTabSessionStorage } from "./cross-tab-session-boundary";
import { assertSessionResultOwner, recordSessionResultOwner } from "./session-result-ownership";
import { configureUnifiedSessionTransport } from "./unified-session-transport";
import {
  clearUnifiedSessionRuntime,
  captureUnifiedSessionRequestGuard,
  shouldRouteUnifiedOperationalRequest,
  requestUnifiedOperationalContext,
  fetchUnifiedOperationalContext,
  getUnifiedOperationalAccessToken,
  refreshUnifiedOperationalAccessToken,
  isUnifiedOperationalContextActive,
} from "./unified-session-runtime";
import type { CatalogProduct, CatalogProductInput } from "./product-catalog-api";
import { scheduleWritePayload, type ApiSchedule } from "./schedule-types";
import type { Role, SessionUser } from "@/lib/session";
import {
  currentAppSurface,
  loginEndpointForSurface,
  tenantAppOrigin,
  type AppSurface,
} from "@/lib/app-surface";
import { effectiveSessionPermissions } from "@/lib/access-permissions";

const ACCESS_KEY = "trixus.api.accessToken";
const REFRESH_KEY = "trixus.api.refreshToken";
const TENANT_KEY = "trixus.api.tenant";
const IMPERSONATION_KEY = "trixus.api.impersonation";
const HANDOFF_IMPERSONATION_KEY = "trixus.api.handoffImpersonation";
type CentralRefreshOwner = {
  generation: number;
  refreshToken: string | null;
  tenant: string | null;
};
let centralSessionGeneration = 0;
type CentralRefreshResult = { refreshed: boolean; owner: CentralRefreshOwner };
let refreshPromise: { owner: CentralRefreshOwner; promise: Promise<CentralRefreshResult> } | null =
  null;
function centralRefreshOwner(): CentralRefreshOwner {
  return {
    generation: centralSessionGeneration,
    refreshToken: localStorage.getItem(REFRESH_KEY),
    tenant: localStorage.getItem(TENANT_KEY),
  };
}
function sameRefreshOwner(expected: CentralRefreshOwner, current = centralRefreshOwner()) {
  return (
    expected.generation === current.generation &&
    expected.refreshToken === current.refreshToken &&
    expected.tenant === current.tenant
  );
}
function invalidateCentralRefresh() {
  centralSessionGeneration += 1;
  refreshPromise = null;
}
let authenticationAttempt = 0;
/** A later authentication intent or another stored session owns all subsequent writes. */
function beginSessionAuthenticationAttempt() {
  assertTabSessionStorage();
  const attempt = ++authenticationAttempt;
  const owner = centralRefreshOwner();
  return () => {
    if (attempt !== authenticationAttempt || !sameRefreshOwner(owner))
      throw new DOMException(undefined, "AbortError");
  };
}
let sessionAlreadyCleared = false;

type ApiRoleKey = "tenant_admin" | "supervisor" | "agent" | string;

type LoginResponse = {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    name: string;
    presentationName?: string | null;
    avatarUrl?: string | null;
    keepSidebarCollapsed?: boolean;
    chatBubbleColor?: string | null;
    chatBubbleTextColor?: string | null;
    customerBubbleColor?: string | null;
    customerBubbleTextColor?: string | null;
    chatBackgroundColor?: string | null;
    chatBackgroundMode?: "IMAGE" | "COLOR";
    roleId: string;
    roleKey: ApiRoleKey;
    platformRole: "USER" | "ADMIN" | "SUPPORT" | "READONLY";
  };
  tenant: {
    id: string;
    slug: string;
    name: string;
  };
  membership: {
    id: string;
    role: string;
    roleId: string;
    lastAccessAt?: string | null;
  };
  portalAccess?: {
    id: string;
    customer: { id: string; name: string };
    contactId: string;
    branchId: string;
    departmentId: string | null;
    accessProfile: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS";
  } | null;
  permissions: string[];
};

export type RequiredPasswordChange = {
  passwordChangeRequired: true;
  passwordSetupToken: string;
  user: { id: string; email: string; name: string };
  tenant: { id: string; slug: string; name: string };
};

export type TenantSelectionRequired = {
  tenantSelectionRequired: true;
  tenantSelectionToken: string;
  destinations?: Array<{
    selectionId: string;
    type: "tenant" | "customer_portal";
    tenant: { id: string; slug: string; name: string };
    customer?: { id: string; name: string };
  }>;
  /** Compatibilidade com respostas emitidas antes da seleção por destino. */
  tenants?: Array<{ id: string; slug: string; name: string }>;
};

type MeResponse = {
  user: LoginResponse["user"] & { roleName: string };
  tenant: LoginResponse["tenant"];
  membership: LoginResponse["membership"];
  portalAccess?: LoginResponse["portalAccess"];
  permissions: string[];
};

export type TrixusHealth = {
  ok: boolean;
  service: string;
  database: "up" | "down";
  redis: "up" | "down";
  timestamp: string;
};

export type ApiTenantOnboardingChecklist = {
  instanceConnected: boolean;
  activeDepartment: boolean;
  administratorProfile: boolean;
  activeAdministrator: boolean;
  quickRepliesReviewed: boolean;
  tagsReviewed: boolean;
};

export type ApiTenantOnboardingStatus = {
  required: boolean;
  status: "not_required" | "pending" | "completed";
  progress: {
    currentStep: number;
    maxCompletedStep: number;
    totalSteps: 8;
  };
  version: number | null;
  canManage: boolean;
  message: string | null;
  checklist: ApiTenantOnboardingChecklist;
};

export class TrixusApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "TrixusApiError";
  }
}

export type ApiDeletionImpactPreview = {
  snapshotToken: string;
  title: string;
  prompt: string;
  record: {
    name: string;
    identifiers: Array<{ label: string; value: string }>;
  };
  dependencies: Array<{
    id: string;
    label: string;
    count: number;
    operation: "unlink" | "reassign" | "delete";
    operationLabel: string;
    items?: Array<{ id: string; label: string; description?: string }>;
    hasMore?: boolean;
  }>;
  consequences: Array<{ id: string; text: string; irreversible: boolean }>;
  confirmation: { level: "standard"; confirmLabel: string };
  blockedReason?: string;
};

export type ApiDepartment = {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  color: string;
  icon: DepartmentIcon;
  allowedConnectionIds: string[];
  favoriteConnectionIds?: string[];
  active?: boolean;
  inactivityClosureEnabled: boolean;
  inactivityTimeoutMinutes: number | null;
  inactivityClosureMessage: string | null;
  createdAt?: string;
  updatedAt?: string;
  memberCount?: number;
  openConversationCount?: number;
};

export type DepartmentIcon = string;

export type ApiRole = {
  id: string;
  tenantId: string;
  key: string;
  name: string;
  description: string | null;
  metadata: unknown;
  system: boolean;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
  permissionIds: string[];
};

export type ApiVacationDraft = {
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  substituteMembershipId: string | null;
  redirectNewConversations: boolean;
  preservePreferredSignature: boolean;
  version: number;
};
export type ApiVacationConfiguration = ApiVacationDraft & {
  timezone: string;
  members: Array<{ id: string; name: string }>;
};
export type ApiContactRoutingDraft = {
  preferredMembershipId: string | null;
  allowVacationSubstitution: boolean;
  version: number;
};
export type ApiContactRoutingConfiguration = ApiContactRoutingDraft & {
  members: Array<{ id: string; name: string }>;
};

export type ApiUserMembership = {
  vacationEnabled?: boolean;
  lastAccessAt?: string | null;
  id: string;
  status: "ACTIVE" | "DISABLED" | "INVITED";
  presentationName?: string | null;
  createdAt?: string;
  updatedAt?: string;
  user: {
    id: string;
    email: string;
    name: string;
    presentationName?: string | null;
    avatarUrl?: string | null;
    keepSidebarCollapsed?: boolean;
    chatBubbleColor?: string | null;
    chatBubbleTextColor?: string | null;
    customerBubbleColor?: string | null;
    customerBubbleTextColor?: string | null;
    chatBackgroundColor?: string | null;
    chatBackgroundMode?: "IMAGE" | "COLOR";
    status: "ACTIVE" | "DISABLED";
    platformRole: "USER" | "ADMIN" | "SUPPORT" | "READONLY";
  };
  role: {
    id: string;
    key: string;
    name: string;
  };
  departments: ApiDepartment[];
};

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ApiCountry = {
  id: string;
  code: string;
  name: string;
};

export type ApiAdministrativeDivision = {
  id: string;
  code: string;
  name: string;
  countryCode: string;
};

export type ApiCity = {
  id: string;
  name: string;
  countryCode: string;
  countryName: string;
  divisionId: string | null;
  divisionCode: string | null;
  divisionName: string | null;
  ibgeCode: string | null;
  geonamesId: string | null;
};

export type ApiCustomer = {
  registrationNumber?: number;
  isCustomer?: boolean;
  isSupplier?: boolean;
  customFields?: Record<string, string | boolean>;
  id: string;
  tenantId: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  notas: string | null;
  contato_responsavel: string | null;
  cor: string;
  contactCount?: number;
  personType: "PHYSICAL" | "LEGAL";
  status: "ACTIVE" | "PROSPECT" | "SUSPENDED" | "CANCELLED";
  legalName: string | null;
  document: string | null;
  addressFullEnabled: boolean;
  postalCode: string | null;
  street: string | null;
  addressNumber: string | null;
  addressWithoutNumber: boolean;
  complement: string | null;
  neighborhood: string | null;
  cityId?: string | null;
  city: string;
  state: string;
  country: string | null;
  branchCount?: number;
  departmentCount?: number;
  branches?: ApiCustomerBranch[];
  departments?: ApiCustomerDepartment[];
  createdAt?: string;
  updatedAt?: string;
};

export type ApiCustomerBranch = {
  id: string;
  tenantId: string;
  customerId: string;
  name: string;
  city: string;
  state: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
};

export type ApiCustomerDepartment = {
  id: string;
  tenantId: string;
  customerId: string;
  name: string;
  managerContactId: string | null;
  managerContact?: { id: string; name: string } | null;
  manager?: { id: string; name: string } | null;
  active: boolean;
  contactCount?: number;
  createdAt: string;
  updatedAt: string;
};

export type ApiTag = {
  id: string;
  nome: string;
  descricao?: string | null;
  cor: string;
  active?: boolean;
  notifyOnNewConversation?: boolean;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  conversationCount?: number;
  customerCount?: number;
};

export type ApiContactCatalog = {
  id: string;
  tenantId: string;
  nome: string;
  descricao: string | null;
  cor: string;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  contactCount?: number;
  customerId?: string;
  customerName?: string;
  active?: boolean;
};

export type ApiCustomFieldTable = "CONTACTS" | "CUSTOMERS";
export type ApiContactCustomField = {
  table?: ApiCustomFieldTable;
  qualifiedVariableKey?: string;
  id: string;
  tenantId: string;
  label: string;
  variableKey: string;
  type: "text" | "number" | "checkbox" | "list" | "date";
  required: boolean;
  mask: string | null;
  note: string | null;
  tabName: string;
  groupName: string;
  options: string[];
  position: number;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string | null;
};
export type ApiContactInstanceOption = {
  id: string;
  value: string;
  name: string;
  color: string | null;
  logoUrl?: string | null;
  externalReference?: string | null;
  ownerPhone?: string | null;
  instanceName?: string | null;
  status?: "CONNECTED" | "DISCONNECTED" | "CONNECTING" | "ERROR" | "REMOVED" | string;
};

export type ApiContact = {
  id: string;
  tenantId: string;
  nome: string;
  telefone: string;
  normalizedPhone: string;
  avatar_url: string | null;
  customer_id: string | null;
  customerBranchId?: string | null;
  customerBranch?: Pick<ApiCustomerBranch, "id" | "name" | "city" | "state"> | null;
  customerDepartmentId?: string | null;
  customerDepartment?: Pick<ApiCustomerDepartment, "id" | "name"> | null;
  effectiveDepartment?: {
    id: string;
    name: string;
    source: "CUSTOMER" | "CONTACT_CATALOG";
  } | null;
  effectiveDepartmentId?: string | null;
  customerAccessProfile?: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS" | null;
  portalLogin?: string | null;
  portalAccessActive?: boolean;
  active: boolean;
  email: string | null;
  /** Nome legado; use customerDepartment/effectiveDepartment para o departamento organizacional. */
  departamento: string | null;
  departmentId: string | null;
  contactDepartmentId: string | null;
  /** Catálogo legado, preservado apenas para compatibilidade histórica. */
  contactDepartment: Pick<ApiContactCatalog, "id" | "nome" | "cor"> | null;
  contactProfileId: string | null;
  contactProfile: Pick<ApiContactCatalog, "id" | "nome" | "cor"> | null;
  nivel_gerencia: "Colaborador" | "Supervisor" | "Gerente" | "Diretoria" | null;
  instancia: string | null;
  instanceIds: string[];
  customer:
    | (Pick<ApiCustomer, "id" | "nome" | "cor"> &
        Pick<ApiContact, "customFields" | "customFieldValues">)
    | null;
  tags: ApiTag[];
  customFields?: Record<string, string>;
  customFieldValues?: Array<{
    fieldId: string;
    label: string;
    variableKey: string;
    type: string;
    mask: string | null;
    value: string | null;
  }>;
  createdAt?: string;
  updatedAt?: string;
  lifecycle?: "created" | "restored" | "linked";
};

export type ApiCustomerPortalUser = {
  contact: {
    id: string;
    name: string;
    email: string | null;
    phone: string;
    active: boolean;
  };
  login: string;
  accessProfile: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS";
  branch: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  accessStatus: "PENDING" | "ACTIVE" | "EXPIRED" | "DISABLED";
  invitation: { id: string; expiresAt: string } | null;
};

export type ApiCustomerPortalTicketContext = {
  customer: { id: string; name: string };
  department: { id: string; name: string } | null;
  contact: { id: string; name: string };
  branch: { id: string; name: string };
  serviceDepartment: { id: string; name: string } | null;
  accessProfile?: "FULL_ACCESS";
  departments?: { id: string; name: string }[];
};

export type ApiGroupContactPickerItem = Pick<
  ApiContact,
  "id" | "nome" | "telefone" | "normalizedPhone" | "avatar_url"
>;

export type ApiMessageContactPickerItem = Pick<
  ApiContact,
  | "id"
  | "nome"
  | "telefone"
  | "normalizedPhone"
  | "avatar_url"
  | "active"
  | "instancia"
  | "instanceIds"
>;

export type ApiMessageContactPickerPage = PaginatedResponse<ApiMessageContactPickerItem> & {
  instance: {
    id: string;
    name: string;
    ownerPhone: string | null;
  } | null;
};

export type ApiAgendaImportContact = {
  id: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  avatarUrl: string | null;
};

export type ApiAgendaImportIgnoredContact = {
  name: string;
  phone: string;
  normalizedPhone: string | null;
  reason: string;
  importable: boolean;
};

export type ApiAgendaImportPreview = {
  capacity?: { limit: number | null; active: number; available: number | null };
  total: number;
  skipped: number;
  items: ApiAgendaImportContact[];
  ignoredItems: ApiAgendaImportIgnoredContact[];
};

export type ApiConversationStatus = "aberta" | "em_andamento" | "aguardando" | "fechada";

export type ApiConversation = {
  isPinned?: boolean;
  id: string;
  tenantId: string;
  contact_id: string;
  connection_id: string | null;
  department_id: string | null;
  assigned_membership_id: string | null;
  assigned_membership_name_snapshot?: string | null;
  agent_id: string | null;
  status: ApiConversationStatus;
  is_group: boolean;
  group_name?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  closed_by?: {
    id: string | null;
    membershipId: string | null;
    nome: string;
    email: string | null;
  } | null;
  last_message_at: string;
  protocolo: string | null;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageType?: ApiMessage["type"] | null;
  lastMessageDurationMs?: number | null;
  hasPendingScheduledMessage?: boolean;
  inbox_archived_at: string | null;
  is_lead: boolean;
  originated_as_lead?: boolean;
  contact: ApiContact | null;
  department: { id: string; nome: string; cor: string; descricao: string | null } | null;
  agent: { id: string; membershipId: string; nome: string; email: string } | null;
  connection: {
    id: string;
    name: string;
    providerType: "development" | "evolution" | "meta_cloud";
    status: "disconnected" | "connecting" | "connected" | "error";
    externalReference: string | null;
    timezone: string;
    color: string | null;
    logo_url: string | null;
  } | null;
};

export type ApiWhatsappGroupParticipant = {
  id: string;
  name: string;
  phone: string | null;
  externalParticipantId: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isCurrentInstance: boolean;
  active: boolean;
  lastSeenAt: string;
};

export type ApiWhatsappGroup = {
  id: string;
  tenantId: string;
  conversationId: string;
  contactId: string;
  name: string;
  externalChatId: string | null;
  imageUrl: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  participantsCount: number;
  canManageParticipants: boolean;
  connection: {
    id: string;
    name: string;
    externalReference: string | null;
    status: string;
    color: string | null;
  } | null;
  participants: ApiWhatsappGroupParticipant[];
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  warnings?: string[];
};

export type ApiWhatsappGroupSummary = Omit<ApiWhatsappGroup, "participants">;

export type QuickReplyAttachment = {
  fileName: string;
  mimeType: string;
  size: number;
  dataUrl: string;
};
export type QuickReplyMessage = { text: string; attachment?: QuickReplyAttachment | null };

export type ApiQuickReply = {
  messages?: QuickReplyMessage[] | null;
  id: string;
  tenantId: string;
  title: string;
  atalho: string;
  shortcut: string;
  texto: string;
  content: string;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentSize?: number | null;
  attachmentDataUrl?: string | null;
  departmentId: string | null;
  department: { id: string; nome: string; cor: string } | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  close_on_send: boolean;
  closeOnSend?: boolean;
  active?: boolean;
};

export type ApiMessage = {
  id: string;
  tenantId: string;
  conversation_id: string;
  direction: "inbound" | "outbound" | "system";
  sender: "contact" | "agent";
  author_id: string | null;
  author_membership_id: string | null;
  author_name?: string | null;
  author_avatar_url?: string | null;
  outbound_origin?: "trixus" | "external" | "unknown" | null;
  content: string;
  interactive_data?:
    | {
        kind: "list";
        buttonText: string;
        sections: Array<{
          title?: string | null;
          options: Array<{ title: string; description?: string | null }>;
        }>;
      }
    | {
        kind: "quick-reply";
        options: Array<{ text: string; url?: string }>;
      }
    | null;
  forwarded?: boolean;
  sticker?: boolean;
  link_preview?: {
    url: string;
    title: string | null;
    description: string | null;
    thumbnail_data_url: string | null;
  } | null;
  created_at: string;
  updated_at: string;
  edited_at?: string | null;
  original_content?: string | null;
  deleted_at?: string | null;
  deleted_for_everyone?: boolean;
  read_at: string | null;
  type: "text" | "image" | "audio" | "voice" | "video" | "document" | "system";
  status: "pending" | "created" | "queued" | "sending" | "sent" | "failed" | "delivered" | "read";
  provider_message_id?: string | null;
  provider_chat_id?: string | null;
  participant?: {
    external_id: string | null;
    name: string | null;
    phone: string | null;
    lid: string | null;
  } | null;
  quoted?: {
    message_id: string | null;
    provider_message_id: string;
    content_preview: string | null;
    type: ApiMessage["type"] | null;
    author_name?: string | null;
    link_preview?: ApiMessage["link_preview"];
    media_data?: {
      state?: "pending" | "downloading" | "ready" | "failed";
      mime_type: string | null;
      file_name: string | null;
      size: number | null;
      caption: string | null;
      width: number | null;
      height: number | null;
      checksum: string | null;
      duration_ms?: number | null;
      download_url?: string | null;
      inline_url?: string | null;
    } | null;
  } | null;
  media_data: {
    state?: "pending" | "downloading" | "ready" | "failed";
    mime_type: string | null;
    file_name: string | null;
    size: number | null;
    caption: string | null;
    width: number | null;
    height: number | null;
    checksum: string | null;
    download_url?: string;
    inline_url?: string;
  } | null;
  duration_ms: number | null;
  reactions?: Array<{
    id: string;
    emoji: string;
    actor_type: string;
    actor_membership_id: string | null;
    external_participant_id: string | null;
    external_participant_name: string | null;
    created_at: string;
    removed_at?: string | null;
  }>;
  queued_at?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  failed_at?: string | null;
};

export type MessagePage = {
  items: ApiMessage[];
  nextCursor: string | null;
};

export type ConversationCounts = {
  ativas: number;
  standby: number;
  fila: number;
  leads: number;
};

export type ApiLead = {
  id: string;
  tenantId: string;
  status: "new" | "queued" | "assigned" | "converted" | "discarded";
  source: "whatsapp" | "manual" | "campaign" | "bot";
  firstMessagePreview: string | null;
  createdAt: string;
  updatedAt: string;
  contact: {
    id: string;
    nome: string;
    telefone: string;
    customer: { id: string; nome: string } | null;
  };
  conversation: {
    id: string;
    protocolo: string | null;
    status: string;
  };
  department: { id: string; nome: string; cor: string } | null;
  assignee: { membershipId: string; id: string; nome: string; email: string } | null;
};

export type ApiNotification = {
  id: string;
  priority?: "low" | "medium" | "high";
  kind: string;
  status: "unread" | "read" | "archived";
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
};

export type ApiAutomationRule = {
  id: string;
  name: string;
  status: "active" | "disabled";
  actionType: "bot_reply" | "assign_department" | "notify_team";
  matchText: string;
  responseText: string | null;
  department: { id: string; nome: string; cor: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiDeletionConfirmationResult =
  | { status: "deleted"; cleanup?: "completed" | "pending" }
  | { status: "changed"; impact: ApiDeletionImpactPreview; message?: string };

export type ApiServiceHoursPeriod = { start: string; end: string };
export type ApiServiceHoursRow = {
  day: string;
  active: boolean;
  start: string;
  end: string;
  periods?: ApiServiceHoursPeriod[];
};

export type ApiMessagingConnection = {
  serviceEnabled?: boolean;
  reference?: string;
  serviceHours?: ApiServiceHoursRow[] | null;
  timezone?: string;
  id: string;
  tenantId: string;
  name: string;
  providerType: "development" | "evolution" | "meta_cloud";
  status: "disconnected" | "connecting" | "connected" | "error" | "removed";
  externalReference: string | null;
  color?: string | null;
  logoUrl?: string | null;
  welcomeEnabled?: boolean;
  welcomeNewMessage?: string | null;
  welcomeExistingMessage?: string | null;
  welcomeNewAttachment?: QuickReplyAttachment | null;
  welcomeExistingAttachment?: QuickReplyAttachment | null;
  absenceEnabled?: boolean;
  absenceMessage?: string | null;
  absenceAttachment?: QuickReplyAttachment | null;
  notes?: string | null;
  importHistoryEnabled?: boolean;
  importHistoryStartDate?: string | null;
  importGroupsEnabled?: boolean;
  importGroupsStartDate?: string | null;
  ownerPhoneMasked?: string | null;
  ownerPhone?: string | null;
  connectionErrorCode?: string | null;
  archivedAt?: string | null;
  provider?: {
    existsInProvider?: boolean;
    webhookUrl?: string | null;
    reason?: string;
  };
  createdAt: string;
  updatedAt: string;
  qrCodeBase64?: string | null;
};

export type ApiMessagingHistoryImport = {
  id: string;
  kind: "DIRECT" | "GROUP";
  status: "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL_FAILED" | "FAILED";
  startDate: string;
  chatsProcessed: number;
  messagesImported: number;
  messagesSkipped: number;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
};

export type ApiWebhookAudit = {
  instanceName: string;
  urlCorrect: boolean;
  messagesUpsertPresent: boolean;
  secretBackendConfigured: boolean;
  secretEvolutionConfigured: boolean;
  secretMatch: boolean;
};

export type ApiCompanyProfile = {
  name: string;
  legalName: string | null;
  document: string | null;
  timezone: string;
  locale: string;
  responsibleName: string | null;
  canManageCompanySettings: boolean;
};

export type ApiFinancialPayment = {
  paymentId: string;
  subscriptionId: string;
  service: string;
  referenceAt: string;
  paidAt: string | null;
  amountCents: number;
  currency: string;
  status: "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE";
};

export type ApiTicketStatus =
  | "ABERTO"
  | "EM_ANDAMENTO"
  | "AGUARDANDO"
  | "RESOLVIDO"
  | "FECHADO"
  | "CANCELADO"
  | "NOVO"
  | "AGUARDANDO_APROVACAO"
  | "NA_FILA"
  | "EM_EXECUCAO"
  | "CONCLUIDA"
  | "VALIDADO"
  | "REPROVADO";

export type ApiTicketPriority = "BAIXA" | "NORMAL" | "ALTA" | "URGENTE" | "ALTISSIMA";
export type ApiTicketCategory = "SUPORTE" | "DEV" | "FINANCEIRO" | "OPERACIONAL";
export type ApiTicketSubstatus =
  | "OPENED_IN_SANKHYA"
  | "FORWARDED_TO_THIRD_PARTY"
  | "WAITING"
  | "WAITING_INFRASTRUCTURE";
export type ApiTicketDialogType =
  | "RESPONSE"
  | "TRANSFER"
  | "APPROVAL_REQUEST"
  | "SOLUTION"
  | "CANCELLATION"
  | "APPROVAL_DECISION"
  | "SOLUTION_VALIDATION";

export type ApiTicket = {
  id: string;
  protocol: string;
  title: string;
  descriptionText?: string;
  descriptionHtmlSanitized?: string;
  status: ApiTicketStatus;
  priority: ApiTicketPriority;
  category: ApiTicketCategory;
  substatus: ApiTicketSubstatus | null;
  department: { id: string; name: string; color: string } | null;
  requesterContact: { id: string; name: string; email: string | null; phone: string } | null;
  customer: { id: string; name: string; email: string | null; phone: string | null } | null;
  customerDepartment: { id: string; name: string; managerContactId: string | null } | null;
  originBranch: { id: string; name: string; city: string; state: string } | null;
  conversation: { id: string; protocol: string | null; status: string } | null;
  assignedMembership: { id: string; user: { id: string; name: string; email: string } } | null;
  createdByMembership: { id: string; user: { id: string; name: string; email: string } };
  commentsCount: number;
  attachmentsCount: number;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  startedAt: string | null;
  approvedAt: string | null;
  solvedAt: string | null;
  validatedAt: string | null;
  archivedAt?: string | null;
};

export type ApiTicketComment = {
  id: string;
  bodyText: string;
  bodyHtmlSanitized: string | null;
  internal: boolean;
  dialogType: ApiTicketDialogType;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
  authorMembership: { id: string; user: { id: string; name: string; email: string } };
};

export type ApiTicketSummary = {
  total: number;
  counts: Record<ApiTicketStatus, number>;
};

export type ApiTicketDashboardConfiguration = {
  components?: DashboardComponentConfig[] | null;
  revision: number;
  widgets: Record<string, boolean>;
  canConfigure: boolean;
};
export type ApiTicketDashboard = {
  drillDownSupported?: boolean;
  summary: ApiTicketSummary;
  categories: Array<ApiTicketSummary & { category: ApiTicketCategory }>;
  recent: {
    items: Array<Pick<ApiTicket, "id" | "protocol" | "title" | "department" | "createdAt">>;
  };
};

export type ApiCustomerPortalDashboard = {
  filters: {
    departments: Array<{ id: string; name: string }>;
    branches: Array<{ id: string; name: string }>;
  };
  metrics: {
    total: number;
    open: number;
    inProgress: number;
    awaitingApproval: number;
    awaitingValidation: number;
    completed: number;
    rejected: number;
    canceled: number;
    averageResolutionHours: number | null;
  };
  byDepartment: ApiTicketDashboardDimension[];
  byBranch: ApiTicketDashboardDimension[];
  byCategory: ApiTicketDashboardDimension[];
  byPriority: ApiTicketDashboardDimension[];
};

export type ApiTicketDashboardDimension = {
  id: string | null;
  label: string;
  count: number;
};

export type ApiTicketApproval = {
  id: string;
  kind: "SUPPORT" | "DEVELOPMENT" | "SOLUTION_VALIDATION";
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  approverMembershipId: string | null;
  approverContactId: string | null;
  requestedAt: string;
  decidedAt: string | null;
};

export type ApiTicketAttachment = {
  id: string;
  commentId: string | null;
  uploadedBy: { id: string; name: string };
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  status: "PENDING" | "READY" | "DELETED" | "REJECTED";
  scanStatus: "NOT_SCANNED" | "CLEAN" | "BLOCKED";
  createdAt: string;
  deletedAt: string | null;
};

export type ApiAiProvider = "OPENAI" | "GEMINI" | "ANTHROPIC" | "DEEPSEEK" | "GROQ" | "OPENROUTER";
export type ApiAiFunction = "SUMMARY" | "SUGGESTION" | "COPILOT" | "ATTENDANT";
export type ApiAiSettings = {
  suggestionEnabled?: boolean;
  summaryEnabled?: boolean;
  departmentId?: string | null;
  automaticEnabled: boolean;
  inactivityMinutes: number;
  automaticInstructions: string;
  connectionIds: string[];
  summaryOnClose: boolean;
  summaryBlocks: string[];
};
export type ApiAiAgentBehavior = "ATTENDANT" | "COPILOT" | "CONSULTATION";
export type ApiAiModule =
  | "TICKETS"
  | "TELEMETRY"
  | "SUBSCRIPTIONS"
  | "CHAT"
  | "GLOBAL"
  | "CRM"
  | "FINANCE"
  | "OPERATIONS"
  | "SALES"
  | "SERVICE";

export type ApiAiConnection = {
  id: string;
  provider: ApiAiProvider;
  name: string;
  active: boolean;
  organization: string | null;
  apiKeyMasked: string;
  configured: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ApiAiAgent = {
  id: string;
  connectionId: string;
  connection: Pick<ApiAiConnection, "id" | "name" | "provider" | "active">;
  name: string;
  module: ApiAiModule;
  model: string;
  description: string;
  instructions: string;
  functionality?: ApiAiFunction;
  settings?: ApiAiSettings;
  behavior: ApiAiAgentBehavior;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ApiAiTicketEvidence = {
  messageId: string;
  ordinal: number;
  type: string;
  mimeType: string | null;
  fileName: string | null;
  caption: string | null;
  interpreted: boolean;
  reason: string | null;
};

export type ApiAiTicketDraft = {
  executionId: string;
  agent: {
    id: string;
    name: string;
    provider: ApiAiProvider;
    model: string;
  };
  title: string;
  summary: string;
  descriptionHtml: string;
  suggested: {
    customerId: string | null;
    customerName: string | null;
    departmentId: string | null;
    departmentName: string | null;
    requesterContactId: string | null;
    requesterContactName: string | null;
    originBranchId: string | null;
    originBranchName: string | null;
    priority: Extract<ApiTicketPriority, "NORMAL" | "ALTA" | "ALTISSIMA">;
    category: Extract<ApiTicketCategory, "SUPORTE" | "DEV">;
  };
  evidence: ApiAiTicketEvidence[];
  warnings: string[];
};

export type ApiCampaignStatus =
  | "DRAFT"
  | "SCHEDULED"
  | "QUEUED"
  | "RUNNING"
  | "PAUSED"
  | "CANCELLING"
  | "CANCELLED"
  | "COMPLETED"
  | "FAILED";

export type ApiCampaignAudience = {
  type: "ALL" | "TAGS" | "CUSTOMERS" | "CONTACTS";
  tagMatchMode?: "ANY" | "ALL" | null;
  tagIds: string[];
  customerIds: string[];
  contactIds: string[];
};

export type ApiCampaignCounters = {
  campaignId: string;
  status: ApiCampaignStatus;
  total: number;
  eligible: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
  cancelled: number;
  updatedAt: string;
};

export type ApiCampaign = {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  status: ApiCampaignStatus;
  messageType: "TEXT" | "IMAGE" | "AUDIO" | "VIDEO" | "DOCUMENT";
  attachment?: QuickReplyAttachment | null;
  messageText: string;
  connectionId: string;
  connection: Pick<ApiMessagingConnection, "id" | "name" | "providerType" | "status"> | null;
  audience: ApiCampaignAudience;
  timezone: string;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  version: number;
  counters: ApiCampaignCounters;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiCampaignPreview = {
  eligibleCount: number;
  invalidPhoneCount: number;
  optedOutCount: number;
  duplicateCount: number;
  blockedCount: number;
  sample: Array<{
    contactId: string;
    contactName: string;
    customerName: string | null;
    phoneMasked: string;
    renderedMessage: string;
  }>;
};

export type ApiCampaignRecipient = {
  id: string;
  contactId: string;
  contactName: string;
  customerName: string | null;
  phoneMasked: string;
  status: string;
  skipReason: string | null;
  messageId: string | null;
  attempts: number;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OperationalPeriod =
  | "today"
  | "yesterday"
  | "week"
  | "previous_week"
  | "month"
  | "previous_month"
  | "year"
  | "previous_year"
  | "7d"
  | "30d"
  | "custom";

export type OperationalFilters = {
  period: OperationalPeriod;
  conversationType?: "all" | "contacts" | "groups";
  start?: string;
  end?: string;
  q?: string;
  departmentId?: string;
  assignedMembershipId?: string;
  closedByMembershipId?: string;
  includeClosedByOptions?: boolean;
  status?: ApiConversationStatus;
  customerId?: string;
  connectionId?: string;
  contactId?: string;
  conversationId?: string;
};

export type ApiOperationalKpi = {
  value: number | null;
  previous: number | null;
  changePercent: number | null;
};

export type ApiOperationsChartItem = {
  id?: string;
  cliente?: string | null;
  departamento?: string | null;
  nome: string;
  cor?: string;
  total: number;
  resolvidas?: number;
  percentual?: number;
};

export type ApiOperationsHourlyMessage = {
  hora: string;
  recebidas: number;
  enviadas: number;
  total: number;
  atendimentos: number;
  contatosAtendidos: number;
};

export type ApiOperationsDashboard = {
  range: { start: string; end: string };
  kpis: Record<string, ApiOperationalKpi>;
  charts: {
    byDepartment: ApiOperationsChartItem[];
    byAgent: ApiOperationsChartItem[];
    byCustomer: ApiOperationsChartItem[];
    byConnection: ApiOperationsChartItem[];
    byTag: ApiOperationsChartItem[];
    messagesByHour: ApiOperationsHourlyMessage[];
    messageAttendancesTotal: number;
    messageContactsTotal: number;
  };
  recent: ApiConversation[];
};

export type ApiDashboardComponentData = {
  items: ApiOperationsChartItem[];
};

export type ApiDashboardConfiguration = {
  configuration: unknown;
  updatedAt: string | null;
};

export type ApiProtocolSettings = {
  nextSequence?: number;
  sequencePeriodKey?: string;
  sequenceState?: string;
  sequenceAdvanceUnavailableReason?: string;
  yearDigits?: 2 | 4;
  module: "CHAT" | "TICKET";
  format: "YEAR_SEQUENCE" | "YEAR_MONTH_SEQUENCE" | "SEQUENCE" | "DATE_SEQUENCE" | "CUSTOM";
  digits: number;
  reset: "YEARLY" | "MONTHLY" | "NEVER" | "DAILY";
  customPattern: string | null;
  preview: string;
  confirmationRequired?: boolean;
  message?: string;
};

export const REGISTRATION_CASE_KEYS = [
  "contacts",
  "contactCompanies",
  "contactDepartments",
  "contactProfiles",
  "attendants",
  "accessProfiles",
  "departments",
  "tags",
  "botFlows",
  "automations",
  "aiAgents",
  "ticketTitles",
] as const;

export type ApiRegistrationCaseKey = (typeof REGISTRATION_CASE_KEYS)[number];

export type ApiRegistrationCaseSettings = {
  values: Record<ApiRegistrationCaseKey, boolean>;
  counts: Record<ApiRegistrationCaseKey, number>;
};

export type ApiOperationsReport = {
  range: { start: string; end: string };
  kpis: Record<string, number | null>;
  charts: ApiOperationsDashboard["charts"];
  conversations: PaginatedResponse<ApiConversation>;
};

export type ApiConversationTimeline = {
  conversation: ApiConversation;
  items: Array<{
    at: string;
    event: string;
    origin: string;
    user: string | null;
    description: string;
  }>;
};

export type ApiOperationalQueue = {
  id: string;
  nome: string;
  cor: string;
  prioridade: "alta" | "normal" | "baixa";
  quantidade: number;
  leads: number;
  conversasAtivas: number;
  conversasEncerradas: number;
  transferencias: number;
  atendentes: number;
  capacidade: number;
  sla: number;
  tempoMedioMinutos: number | null;
};

type ListParams = {
  q?: string;
  page?: number;
  pageSize?: number;
};

type ListCustomersParams = ListParams & {
  personType?: ApiCustomer["personType"];
  status?: ApiCustomer["status"];
};

type ListContactsParams = ListParams & {
  status?: "all" | "active" | "inactive";
  contactFilters?: string;
  linked?: "all" | "linked" | "unlinked";
  instance?: string;
  priorityInstance?: string;
  department?: string;
  customerDepartmentId?: string;
  customerId?: string;
  tagId?: string;
  sortBy?:
    | "name"
    | "customer"
    | "instance"
    | "phone"
    | "email"
    | "profile"
    | "active"
    | "createdAt"
    | "updatedAt";
  sortDirection?: "asc" | "desc";
};

type CustomerPayload = {
  isCustomer?: boolean;
  isSupplier?: boolean;
  customFields?: Record<string, string | boolean>;
  name: string;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  responsibleContactName?: string | null;
  color?: string;
  personType?: ApiCustomer["personType"];
  status?: ApiCustomer["status"];
  legalName?: string | null;
  document?: string | null;
  addressFullEnabled?: boolean;
  postalCode?: string | null;
  street?: string | null;
  addressNumber?: string | null;
  addressWithoutNumber?: boolean;
  complement?: string | null;
  neighborhood?: string | null;
  cityId?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

type ContactPayload = {
  routing?: ApiContactRoutingDraft;
  name: string;
  phone: string;
  linkExistingToCustomer?: boolean;
  confirmCustomerTransfer?: boolean;
  expectedCustomerId?: string;
  active?: boolean;
  email?: string | null;
  customerId?: string | null;
  customerBranchId?: string | null;
  customerDepartmentId?: string | null;
  customerAccessProfile?: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS" | null;
  departmentId?: string | null;
  contactDepartmentId?: string | null;
  contactProfileId?: string | null;
  departmentName?: string | null;
  companyRole?: "COLABORADOR" | "SUPERVISOR" | "GERENTE" | "DIRETORIA" | null;
  instance?: string | null;
  instanceIds?: string[];
  tagIds?: string[];
  avatarUrl?: string | null;
  customFields?: Record<string, string | number | boolean | null>;
};

type ListConversationsParams = ListParams & {
  contactFilters?: string;
  tab?: "ativas" | "standby" | "fila" | "leads";
  source?: "todos" | "privado" | "grupos" | "humano" | "bots";
  onlyUnread?: boolean;
  customerId?: string;
  instance?: string;
  contactId?: string;
  status?: ApiConversationStatus;
  departmentId?: string;
  sort?: "lastMessageAt" | "createdAt" | "status";
  direction?: "asc" | "desc";
};

type ConversationPayload = {
  contactId: string;
  departmentId?: string | null;
  connectionId?: string | null;
  assignToSelf?: boolean;
  reuseExistingOpen?: boolean;
  isGroup?: boolean;
  sourceGroupConversationId?: string;
  firstMessagePreview?: string | null;
};

const roleMap: Record<string, Role> = {
  platform_admin: "super_admin",
  tenant_admin: "admin",
  supervisor: "supervisor",
  agent: "operator",
};

export function trixusApiBaseUrl() {
  return (
    publicSetting("VITE_TRIXUS_API_URL", import.meta.env.VITE_TRIXUS_API_URL) ||
    "http://localhost:3001/api"
  );
}

export function trixusRealtimeBaseUrl() {
  return trixusApiBaseUrl().replace(/\/api\/?$/, "");
}

export function getTrixusAccessToken() {
  if (isUnifiedOperationalContextActive()) return getUnifiedOperationalAccessToken();
  return localStorage.getItem(ACCESS_KEY);
}

export async function ensureTrixusAccessToken() {
  if (isUnifiedOperationalContextActive()) return getUnifiedOperationalAccessToken();
  const token = getTrixusAccessToken();
  if (token) return token;
  return (await refreshAccessToken()) ? getTrixusAccessToken() : null;
}

export async function refreshTrixusAccessToken() {
  if (isUnifiedOperationalContextActive()) return refreshUnifiedOperationalAccessToken();
  return (await refreshAccessToken()) ? getTrixusAccessToken() : null;
}

export async function loginWithTrixusApi(
  email: string,
  password: string,
  tenantSlug?: string,
  surface?: AppSurface,
) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const body: { email: string; password: string; tenantSlug?: string } = { email, password };
    if (tenantSlug) body.tenantSlug = tenantSlug;
    const response = await fetchTrixus(loginEndpointForSurface(surface), {
      method: "POST",
      body: JSON.stringify(body),
    });
    assertAttempt();
    if (!response.ok) throw await authErrorFromResponse(response);

    const data = (await response.json()) as
      | LoginResponse
      | RequiredPasswordChange
      | TenantSelectionRequired;
    assertAttempt();
    if ("passwordChangeRequired" in data || "tenantSelectionRequired" in data) return data;
    if (data.user.roleKey === "customer_portal") {
      throw new TrixusApiError(
        "Seu usuário não possui acesso ao Trixus.",
        403,
        "INTERNAL_ACCESS_DENIED",
      );
    }
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export async function loginCustomerPortalWithTrixusApi(login: string, password: string) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/portal/login", {
      method: "POST",
      body: JSON.stringify({ login, password }),
    });
    assertAttempt();
    if (!response.ok) {
      const status = response.status;
      const error = await authErrorFromResponse(response);
      if (status === 401) {
        throw new TrixusApiError(
          "Usuário, e-mail ou senha inválidos.",
          status,
          "INVALID_CREDENTIALS",
        );
      }
      throw error;
    }
    const data = (await response.json()) as LoginResponse | TenantSelectionRequired;
    assertAttempt();
    if ("tenantSelectionRequired" in data) return data;
    if (data.user.roleKey !== "customer_portal") {
      throw new TrixusApiError(
        "Seu usuário não possui acesso ao Portal do Cliente.",
        403,
        "PORTAL_ACCESS_DENIED",
      );
    }
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export async function completeRequiredPasswordChangeWithTrixusApi(input: {
  setupToken: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/password/required-change", {
      method: "POST",
      body: JSON.stringify(input),
    });
    assertAttempt();
    if (!response.ok) throw await authErrorFromResponse(response, "session");
    const data = (await response.json()) as LoginResponse | TenantSelectionRequired;
    assertAttempt();
    if ("tenantSelectionRequired" in data) return data;
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export async function selectTenantWithTrixusApi(input: {
  selectionToken: string;
  selectionId?: string;
  tenantId?: string;
}) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/tenant/select", {
      method: "POST",
      body: JSON.stringify(input),
    });
    assertAttempt();
    if (!response.ok) throw await authErrorFromResponse(response, "session");
    const data = (await response.json()) as LoginResponse | RequiredPasswordChange;
    assertAttempt();
    if ("passwordChangeRequired" in data) return data;
    if (data.user.roleKey === "customer_portal") {
      throw new TrixusApiError(
        "Este acesso deve ser realizado pelo Portal do Cliente.",
        403,
        "AUTH_CHANNEL_MISMATCH",
      );
    }
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export async function selectCustomerPortalWithTrixusApi(input: {
  selectionToken: string;
  selectionId: string;
}) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/portal/select", {
      method: "POST",
      body: JSON.stringify(input),
    });
    assertAttempt();
    if (!response.ok) throw await authErrorFromResponse(response, "session");
    const data = (await response.json()) as LoginResponse;
    assertAttempt();
    if (data.user.roleKey !== "customer_portal") {
      throw new TrixusApiError(
        "Seu usuário não possui acesso ao Portal do Cliente.",
        403,
        "PORTAL_ACCESS_DENIED",
      );
    }
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export async function acceptTenantInvitationWithTrixusApi(input: {
  token: string;
  password: string;
  name?: string;
}) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/invitations/accept", {
      method: "POST",
      body: JSON.stringify(input),
    });
    assertAttempt();
    if (!response.ok) throw await authErrorFromResponse(response, "invitation");

    const data = (await response.json()) as LoginResponse;
    assertAttempt();
    storeTrixusSession(data);
    return loginResponseToSessionUser(data);
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export type ApiInvitationPreview = {
  email: string;
  login: string;
  expiresAt: string;
  tenant: { id: string; name: string; slug: string };
  profile: string;
  contact: {
    id: string;
    name: string;
    customer: { id: string; name: string } | null;
    department: { id: string; name: string } | null;
    branch: { id: string; name: string } | null;
  } | null;
};

export function invitationPreviewWithTrixusApi(token: string) {
  return apiRequest<ApiInvitationPreview>(`/auth/invitations/preview${queryString({ token })}`);
}

export async function hydrateWithTrixusApi() {
  const owner = centralRefreshOwner();
  const data = await centralApiRequest<MeResponse>("/auth/me");
  if (!sameRefreshOwner(owner)) throw new DOMException(undefined, "AbortError");
  const role = roleMap[data.user.roleKey] ?? "operator";
  return rememberSessionResult({
    id: data.user.id,
    roleId: data.user.roleId,
    nome: data.user.name,
    email: data.user.email,
    role,
    roleKey: data.user.roleKey,
    empresaId: data.tenant.id,
    empresaNome: data.tenant.name,
    lastAccessAt: data.membership.lastAccessAt ?? null,
    avatarUrl: data.user.avatarUrl ?? undefined,
    keepSidebarCollapsed: data.user.keepSidebarCollapsed ?? false,
    chatBubbleColor: data.user.chatBubbleColor ?? undefined,
    chatBubbleTextColor: data.user.chatBubbleTextColor ?? undefined,
    customerBubbleColor: data.user.customerBubbleColor ?? undefined,
    customerBubbleTextColor: data.user.customerBubbleTextColor ?? undefined,
    chatBackgroundColor: data.user.chatBackgroundColor ?? undefined,
    chatBackgroundMode: data.user.chatBackgroundMode ?? "IMAGE",
    portalAccessId: data.portalAccess?.id,
    portalAccessProfile: data.portalAccess?.accessProfile,
    permissions: effectiveSessionPermissions(role, data.permissions),
  } satisfies SessionUser);
}

async function hydrateWithPlatformToken(stored: StoredImpersonation) {
  invalidateCentralRefresh();
  localStorage.setItem(ACCESS_KEY, stored.actorAccessToken);
  localStorage.setItem(REFRESH_KEY, stored.actorRefreshToken);
  localStorage.setItem(
    TENANT_KEY,
    JSON.stringify(
      stored.actorTenant ?? { id: "platform", slug: "platform", name: "Trixus Platform" },
    ),
  );
  adoptLocalSessionStorage();
  return hydrateWithTrixusApi();
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (shouldRouteUnifiedOperationalRequest(path)) {
    return requestUnifiedOperationalContext<T>(path, init);
  }
  return centralApiRequest<T>(path, init);
}

function assertCentralRequestOwner(owner: CentralRefreshOwner) {
  if (!sameRefreshOwner(owner)) throw new DOMException(undefined, "AbortError");
}

export async function centralApiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let owner = centralRefreshOwner();
  try {
    let response = await fetchTrixus(path, init, true, "central");
    assertCentralRequestOwner(owner);
    if (response.status === 401 && canRefresh(path)) {
      const result = await refreshCentralToken();
      // A definitive rejection may have cleared this request's own session.
      owner = result.owner;
      assertCentralRequestOwner(owner);
      if (result.refreshed) {
        response = await fetchTrixus(path, init, true, "central");
        assertCentralRequestOwner(owner);
        if (response.status === 401 && !sessionAlreadyCleared) {
          clearTrixusApiSession();
          owner = centralRefreshOwner();
        }
      }
    }
    if (!response.ok) {
      const error = await readError(response);
      assertCentralRequestOwner(owner);
      throw error;
    }
    if (response.status === 204) return undefined as T;
    const data = (await response.json()) as T;
    assertCentralRequestOwner(owner);
    return data;
  } catch (error) {
    assertCentralRequestOwner(owner);
    throw error;
  }
}

/** Keep the chosen context through upload/download and through body consumption. */
async function contextualResponse<T>(
  path: string,
  init: RequestInit,
  decode: (response: Response) => Promise<T>,
): Promise<T> {
  const operational = shouldRouteUnifiedOperationalRequest(path);
  let assertContext = captureUnifiedSessionRequestGuard();
  let owner = centralRefreshOwner();
  const assertOwner = () => {
    assertContext();
    assertCentralRequestOwner(owner);
  };
  try {
    // The operational coordinator owns its refresh; never fall back to central credentials.
    let response = operational
      ? await fetchUnifiedOperationalContext(path, init)
      : await fetchTrixus(path, init, true, "central");
    assertOwner();
    if (!operational && response.status === 401 && canRefresh(path)) {
      const result = await refreshCentralToken();
      owner = result.owner;
      assertOwner();
      if (result.refreshed) {
        response = await fetchTrixus(path, init, true, "central");
        assertOwner();
        if (response.status === 401 && !sessionAlreadyCleared) {
          // The owner was checked after retry; only this still-current session is cleared.
          clearTrixusApiSession();
          owner = centralRefreshOwner();
          assertContext = captureUnifiedSessionRequestGuard();
        }
      }
    }
    if (!response.ok) {
      const error = await readError(response);
      assertOwner();
      throw error;
    }
    const data = await decode(response);
    assertOwner();
    return data;
  } catch (error) {
    assertOwner();
    throw error;
  }
}

async function fetchTrixus(
  path: string,
  init: RequestInit = {},
  attachAuthorization = false,
  context: "auto" | "central" = "auto",
) {
  if (attachAuthorization || path === "/auth/refresh") assertTabSessionStorage();
  if (attachAuthorization && context === "auto" && shouldRouteUnifiedOperationalRequest(path)) {
    return fetchUnifiedOperationalContext(path, init);
  }
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && (typeof init.body === "string" || init.body == null)) {
    headers.set("Content-Type", "application/json");
  }
  const token = attachAuthorization ? localStorage.getItem(ACCESS_KEY) : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  try {
    return await fetch(`${trixusApiBaseUrl()}${path}`, {
      ...init,
      headers,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    if (error instanceof Error && error.name === "TimeoutError")
      throw new TrixusApiError(
        "A conexão demorou mais que o esperado. Tente novamente em instantes.",
        0,
        "TIMEOUT",
      );
    throw new TrixusApiError(
      "Não foi possível conectar ao sistema. Verifique sua internet e tente novamente.",
      0,
      "NETWORK_ERROR",
    );
  }
}

export async function healthCheck() {
  try {
    const response = await fetchTrixus("/health");
    if (!response.ok) return null;
    return (await response.json()) as TrixusHealth;
  } catch {
    return null;
  }
}

export type ApiTenantMenu = {
  revision: number;
  configuration: MenuLayout | null;
  canConfigure: boolean;
};
export type ApiCompanyPlan = {
  subscription: {
    id: string;
    planName: string;
    planCode: string;
    status: string;
    startsAt: string;
    currentPeriodEnd: string | null;
    indefinite: boolean;
  } | null;
  licensing: {
    legacy: boolean;
    products: Array<{
      name: string;
      module: string | null;
      licenses: number;
      users: number;
      connections: number;
    }>;
  };
  contractedLimits: Record<string, number>;
  effectiveLimits: Record<string, number> | null;
  rootAvailability: boolean;
  usage: { users: number; connections: number; departments: number; contacts: number };
};
export const organizationApi = {
  plan: () => apiRequest<ApiCompanyPlan>("/company/plan"),
  userCapabilities: () =>
    apiRequest<{
      capabilities: {
        canAssignAdministratorProfile?: boolean;
        canEditAdministratorEmail?: boolean;
        originalAdministratorMembershipId?: string | null;
      };
    }>("/me"),
  menu: () => apiRequest<ApiTenantMenu>("/company/menu"),
  updateMenu: (configuration: MenuLayout | null, expectedRevision: number) =>
    apiRequest<ApiTenantMenu>("/company/menu", {
      method: "PATCH",
      body: JSON.stringify({ configuration, expectedRevision }),
    }),
  entitlements: () => apiRequest<TenantEntitlements>("/tenant/entitlements"),
  getCompany: () => apiRequest<ApiCompanyProfile>("/company"),
  updateCompany: (data: { timezone: string }) =>
    apiRequest<{ timezone: string }>("/company", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  registrationCaseSettings: () =>
    apiRequest<ApiRegistrationCaseSettings>("/company/registration-case"),
  updateRegistrationCase: (data: {
    key: ApiRegistrationCaseKey;
    enabled: boolean;
    confirmExistingConversion?: boolean;
  }) =>
    apiRequest<{ key: ApiRegistrationCaseKey; enabled: boolean; converted: number }>(
      "/company/registration-case",
      { method: "PATCH", body: JSON.stringify(data) },
    ),
  listFinancialPayments: () => apiRequest<ApiFinancialPayment[]>("/company/financial"),
  listDepartments: () => apiRequest<ApiDepartment[]>("/departments"),
  listDepartmentsByConnection: (
    params: { connectionId?: string; status?: "active" | "inactive" | "all" } = {},
  ) => apiRequest<ApiDepartment[]>(`/departments${queryString(params)}`),
  listChatDepartments: () => apiRequest<ApiDepartment[]>("/departments/chat-scope"),
  departmentRouting: (id: string) =>
    apiRequest<{
      mode: "free" | "sequential" | "availability" | "manual";
      onlineOnly: boolean;
      participantIds: string[];
      version: number;
      cursorMembershipId: string | null;
      members: Array<{ id: string; name: string }>;
    }>(`/departments/${id}/routing`),
  updateDepartmentRouting: (
    id: string,
    data: {
      mode: "free" | "sequential" | "availability" | "manual";
      onlineOnly: boolean;
      participantIds: string[];
      version: number;
    },
  ) =>
    apiRequest<{ version: number }>(`/departments/${id}/routing`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  departmentConnectionOptions: () =>
    apiRequest<
      Array<
        Pick<
          ApiMessagingConnection,
          "id" | "name" | "status" | "serviceEnabled" | "color" | "logoUrl"
        >
      >
    >("/departments/connection-options"),
  createDepartment: (data: {
    routing?: {
      mode: "free" | "sequential" | "availability" | "manual";
      onlineOnly: boolean;
      participantIds: string[];
      version: number;
    };
    name: string;
    description?: string | null;
    color?: string;
    icon?: DepartmentIcon;
    inactivityClosureEnabled?: boolean;
    inactivityTimeoutMinutes?: number | null;
    inactivityClosureMessage?: string | null;
  }) => apiRequest<ApiDepartment>("/departments", { method: "POST", body: JSON.stringify(data) }),
  updateDepartment: (
    id: string,
    data: {
      name?: string;
      description?: string | null;
      color?: string;
      icon?: DepartmentIcon;
      active?: boolean;
      inactivityClosureEnabled?: boolean;
      inactivityTimeoutMinutes?: number | null;
      inactivityClosureMessage?: string | null;
    },
  ) =>
    apiRequest<ApiDepartment>(`/departments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  departmentDeletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/departments/${id}/deletion-preview`, { signal }),
  deleteDepartment: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/departments/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  departmentDeactivationPreview: (id: string) =>
    apiRequest<{
      departmentId: string;
      openConversationCount: number;
      groups: Array<{
        connectionId: string | null;
        count: number;
        destinations: Array<Pick<ApiDepartment, "id" | "name" | "color">>;
      }>;
    }>(`/departments/${id}/deactivation-preview`),
  deactivateDepartment: (
    id: string,
    targets: Array<{ connectionId: string | null; departmentId: string }>,
  ) =>
    apiRequest<ApiDepartment>(`/departments/${id}/deactivate`, {
      method: "POST",
      body: JSON.stringify({ targets }),
    }),

  listRoles: () => apiRequest<ApiRole[]>("/roles"),
  roleScopeOptions: () =>
    apiRequest<{
      connections: Array<{
        id: string;
        name: string;
        status: string;
        departments: Array<Pick<ApiDepartment, "id" | "name" | "description" | "color" | "icon">>;
      }>;
      departments: Array<Pick<ApiDepartment, "id" | "name">>;
    }>("/roles/scope-options"),
  createRole: (data: {
    name: string;
    key?: string;
    description?: string | null;
    permissionIds: string[];
    active?: boolean;
    metadata?: unknown;
  }) => apiRequest<ApiRole>("/roles", { method: "POST", body: JSON.stringify(data) }),
  updateRole: (
    id: string,
    data: {
      name?: string;
      description?: string | null;
      permissionIds?: string[];
      active?: boolean;
      metadata?: unknown;
    },
  ) => apiRequest<ApiRole>(`/roles/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  setRoleFavoriteDepartment: (roleId: string, departmentId: string) =>
    apiRequest<ApiRole>(`/roles/${roleId}/favorite-department`, {
      method: "PATCH",
      body: JSON.stringify({ departmentId }),
    }),
  roleDeletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/roles/${id}/deletion-preview`, { signal }),
  deleteRole: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/roles/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),

  listUsers: () => apiRequest<ApiUserMembership[]>("/users"),
  userVacation: (id: string) => apiRequest<ApiVacationConfiguration>(`/users/${id}/vacation`),
  createUser: (data: {
    email: string;
    name: string;
    password: string;
    roleId?: string;
    membershipStatus?: "ACTIVE" | "DISABLED";
    departmentIds?: string[];
    avatarUrl?: string | null;
  }) => apiRequest<ApiUserMembership>("/users", { method: "POST", body: JSON.stringify(data) }),
  updateUser: (
    id: string,
    data: {
      vacation?: ApiVacationDraft;
      email?: string;
      name?: string;
      password?: string;
      roleId?: string;
      departmentIds?: string[];
      avatarUrl?: string | null;
      status?: "ACTIVE" | "DISABLED";
      membershipStatus?: "ACTIVE" | "DISABLED" | "INVITED";
    },
  ) =>
    apiRequest<ApiUserMembership>(`/users/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  activateUser: (id: string) =>
    apiRequest<ApiUserMembership>(`/users/${id}/activate`, {
      method: "PATCH",
    }),
  deactivateUser: (id: string) =>
    apiRequest<ApiUserMembership>(`/users/${id}/deactivate`, { method: "PATCH" }),
  userDeletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/users/${id}/deletion-preview`, { signal }),
  deleteUser: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/users/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  myChatDepartmentPreferences: () =>
    apiRequest<
      Array<{
        id: string;
        name: string;
        favoriteDepartmentId: string | null;
        departments: Array<{ id: string; name: string }>;
      }>
    >("/me/chat-department-preferences"),
  saveMyChatDepartmentPreferences: (
    preferences: Array<{ connectionId: string; departmentId: string }>,
  ) =>
    apiRequest<
      Array<{
        id: string;
        name: string;
        favoriteDepartmentId: string | null;
        departments: Array<{ id: string; name: string }>;
      }>
    >("/me/chat-department-preferences", {
      method: "PATCH",
      body: JSON.stringify({ preferences }),
    }),
  updateMyProfile: (data: {
    name?: string;
    avatarUrl?: string | null;
    keepSidebarCollapsed?: boolean;
    chatBubbleColor?: string | null;
    chatBubbleTextColor?: string | null;
    customerBubbleColor?: string | null;
    customerBubbleTextColor?: string | null;
    chatBackgroundColor?: string | null;
    chatBackgroundMode?: "IMAGE" | "COLOR";
    currentPassword?: string;
    newPassword?: string;
  }) =>
    apiRequest<ApiUserMembership>("/me/profile", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  protocolSettings: () => apiRequest<ApiProtocolSettings[]>("/company/protocols"),
  updateProtocolSettings: (
    data: Omit<
      ApiProtocolSettings,
      | "preview"
      | "confirmationRequired"
      | "message"
      | "nextSequence"
      | "sequencePeriodKey"
      | "sequenceState"
      | "sequenceAdvanceUnavailableReason"
    > & {
      nextSequence?: number;
      confirmSequenceAdvance?: boolean;
      expectedPeriodKey?: string;
      expectedSequenceState?: string;
      confirmChange?: boolean;
    },
  ) =>
    apiRequest<ApiProtocolSettings>("/company/protocols", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};

export const onboardingApi = {
  status: () => apiRequest<ApiTenantOnboardingStatus>("/onboarding/status"),
  progress: (data: { currentStep: number; maxCompletedStep: number; version: number }) =>
    apiRequest<ApiTenantOnboardingStatus>("/onboarding/progress", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  complete: (version: number) =>
    apiRequest<ApiTenantOnboardingStatus>("/onboarding/complete", {
      method: "POST",
      body: JSON.stringify({ version }),
    }),
  ensureDepartmentConnection: (connectionId: string) =>
    apiRequest<{ departmentId: string; connectionId: string; repaired: boolean }>(
      `/onboarding/department-connection/${encodeURIComponent(connectionId)}`,
      { method: "POST" },
    ),
};

export const locationApi = {
  countries: () => apiRequest<ApiCountry[]>("/locations/countries"),
  divisions: (countryCode: string) =>
    apiRequest<ApiAdministrativeDivision[]>(`/locations/divisions${queryString({ countryCode })}`),
  cities: (
    params: {
      q?: string;
      countryCode?: string;
      divisionId?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) => apiRequest<PaginatedResponse<ApiCity>>(`/locations/cities${queryString(params)}`),
  city: (id: string) => apiRequest<ApiCity>(`/locations/cities/${id}`),
};

export const crmApi = {
  contactRouting: (id: string) =>
    apiRequest<ApiContactRoutingConfiguration>(`/crm/contacts/${id}/routing`),
  listCustomers: (params: ListCustomersParams = {}) =>
    apiRequest<PaginatedResponse<ApiCustomer>>(`/crm/customers${queryString(params)}`),
  getCustomer: (id: string) => apiRequest<ApiCustomer>(`/crm/customers/${id}`),
  createCustomer: (data: CustomerPayload) =>
    apiRequest<ApiCustomer>("/crm/customers", { method: "POST", body: JSON.stringify(data) }),
  updateCustomer: (id: string, data: Partial<CustomerPayload>) =>
    apiRequest<ApiCustomer>(`/crm/customers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteCustomer: (id: string) =>
    apiRequest<ApiCustomer>(`/crm/customers/${id}`, { method: "DELETE" }),
  listCustomerContacts: (id: string) => apiRequest<ApiContact[]>(`/crm/customers/${id}/contacts`),
  listCustomerBranches: (id: string) =>
    apiRequest<ApiCustomerBranch[]>(`/crm/customers/${id}/branches`),
  createCustomerBranch: (
    id: string,
    data: Pick<ApiCustomerBranch, "name" | "city" | "state"> &
      Partial<Pick<ApiCustomerBranch, "status">>,
  ) =>
    apiRequest<ApiCustomerBranch>(`/crm/customers/${id}/branches`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCustomerBranch: (
    id: string,
    branchId: string,
    data: Pick<ApiCustomerBranch, "name" | "city" | "state"> &
      Partial<Pick<ApiCustomerBranch, "status">>,
  ) =>
    apiRequest<ApiCustomerBranch>(`/crm/customers/${id}/branches/${branchId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteCustomerBranch: (id: string, branchId: string) =>
    apiRequest<ApiCustomerBranch>(`/crm/customers/${id}/branches/${branchId}`, {
      method: "DELETE",
    }),
  listCustomerDepartments: (id: string) =>
    apiRequest<ApiCustomerDepartment[]>(`/crm/customers/${id}/departments`),
  createCustomerDepartment: (
    id: string,
    data: Pick<ApiCustomerDepartment, "name"> &
      Partial<Pick<ApiCustomerDepartment, "managerContactId" | "active">>,
  ) =>
    apiRequest<ApiCustomerDepartment>(`/crm/customers/${id}/departments`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCustomerDepartment: (
    id: string,
    departmentId: string,
    data: Pick<ApiCustomerDepartment, "name"> &
      Partial<Pick<ApiCustomerDepartment, "managerContactId" | "active">>,
  ) =>
    apiRequest<ApiCustomerDepartment>(`/crm/customers/${id}/departments/${departmentId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteCustomerDepartment: (id: string, departmentId: string) =>
    apiRequest<ApiCustomerDepartment>(`/crm/customers/${id}/departments/${departmentId}`, {
      method: "DELETE",
    }),

  listContacts: (params: ListContactsParams = {}) =>
    apiRequest<PaginatedResponse<ApiContact>>(`/crm/contacts${queryString(params)}`),
  listContactsForMessagePicker: (
    params: Pick<ListContactsParams, "q" | "priorityInstance" | "page" | "pageSize"> = {},
  ) => apiRequest<ApiMessageContactPickerPage>(`/crm/message-contact-picker${queryString(params)}`),
  listContactsForGroupPicker: async (
    params: { q?: string; page?: number; pageSize?: number } = {},
  ): Promise<PaginatedResponse<ApiGroupContactPickerItem>> => {
    try {
      return await apiRequest<PaginatedResponse<ApiGroupContactPickerItem>>(
        `/crm/group-contact-picker${queryString(params)}`,
      );
    } catch (error) {
      // Allows the screen to keep working while an already-running backend is
      // restarted with the lightweight picker endpoint.
      if (!(error instanceof TrixusApiError) || error.status !== 404) throw error;
      const legacyPage = await apiRequest<PaginatedResponse<ApiContact>>(
        `/crm/contacts${queryString(params)}`,
      );
      return legacyPage;
    }
  },
  getContact: (id: string) => apiRequest<ApiContact>(`/crm/contacts/${id}`),
  createContact: (data: ContactPayload) =>
    apiRequest<ApiContact>("/crm/contacts", { method: "POST", body: JSON.stringify(data) }),
  updateContact: (id: string, data: Partial<ContactPayload>) =>
    apiRequest<ApiContact>(`/crm/contacts/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  updateContactCustomer: (id: string, customerId: string | null) =>
    apiRequest<ApiContact>(`/crm/contacts/${id}/customer`, {
      method: "PATCH",
      body: JSON.stringify({ customerId }),
    }),
  contactDeletionImpact: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/crm/contacts/${id}/deletion-impact`, { signal }),
  deleteContact: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/crm/contacts/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  previewContactsFromAgenda: (data: { connectionId?: string | null } = {}) =>
    apiRequest<ApiAgendaImportPreview>("/crm/contacts/import/agenda/preview", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  importContactsFromAgenda: (
    data: { connectionId?: string | null; selectedPhones?: string[] } = {},
  ) =>
    apiRequest<{
      total: number;
      imported: number;
      skipped: number;
      limitReached?: number;
      failed?: number;
      unchanged?: number;
    }>("/crm/contacts/import/agenda", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  bulkUpdateContacts: (data: {
    contactIds?: string[];
    allFiltered?: boolean;
    filters?: ListContactsParams;
    customerId?: string | null;
    customerDepartmentId?: string | null;
    contactDepartmentId?: string | null;
    contactProfileId?: string | null;
    email?: string | null;
    instanceIds?: string[];
    tagIds?: string[];
    customFields?: Record<string, string | number | boolean | null>;
    delete?: boolean;
  }) =>
    apiRequest<{ updated: number }>("/crm/contacts/bulk", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  listTags: () => apiRequest<ApiTag[]>("/tags"),
  listTagsCatalog: () => apiRequest<ApiTag[]>("/tags?scope=catalog"),
  createTag: (data: {
    name: string;
    description?: string;
    color?: string;
    active?: boolean;
    notifyOnNewConversation?: boolean;
  }) => apiRequest<ApiTag>("/tags", { method: "POST", body: JSON.stringify(data) }),
  updateTag: (
    id: string,
    data: {
      name?: string;
      description?: string;
      color?: string;
      active?: boolean;
      notifyOnNewConversation?: boolean;
    },
  ) => apiRequest<ApiTag>(`/tags/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  tagDeletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/tags/${id}/deletion-preview`, { signal }),
  archiveTag: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/tags/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  assignContactTag: (contactId: string, tagId: string) =>
    apiRequest<ApiTag[]>(`/contacts/${contactId}/tags/${tagId}`, { method: "POST" }),
  removeContactTag: (contactId: string, tagId: string) =>
    apiRequest<ApiTag[]>(`/contacts/${contactId}/tags/${tagId}`, { method: "DELETE" }),
  contactOptions: () =>
    apiRequest<{
      instances: ApiContactInstanceOption[];
      departments: ApiContactCatalog[];
      profiles: ApiContactCatalog[];
      tags: ApiTag[];
    }>("/crm/contacts/options"),
  listContactDepartments: () => apiRequest<ApiContactCatalog[]>("/crm/contact-departments"),
  createContactDepartment: (data: { name: string; description?: string | null; color?: string }) =>
    apiRequest<ApiContactCatalog>("/crm/contact-departments", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateContactDepartment: (
    id: string,
    data: { name?: string; description?: string | null; color?: string },
  ) =>
    apiRequest<ApiContactCatalog>(`/crm/contact-departments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteContactDepartment: (id: string) =>
    apiRequest<ApiContactCatalog>(`/crm/contact-departments/${id}`, { method: "DELETE" }),
  listContactProfiles: () => apiRequest<ApiContactCatalog[]>("/crm/contact-profiles"),
  createContactProfile: (data: { name: string; description?: string | null; color?: string }) =>
    apiRequest<ApiContactCatalog>("/crm/contact-profiles", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateContactProfile: (
    id: string,
    data: { name?: string; description?: string | null; color?: string },
  ) =>
    apiRequest<ApiContactCatalog>(`/crm/contact-profiles/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteContactProfile: (id: string) =>
    apiRequest<ApiContactCatalog>(`/crm/contact-profiles/${id}`, { method: "DELETE" }),
  customFieldCreationAccess: () =>
    apiRequest<{ customerFieldsAllowed: boolean }>("/crm/contact-custom-fields/creation-access"),
  listContactCustomFields: (
    table?: ApiCustomFieldTable | "ALL" | { queryKey: readonly unknown[] },
  ) =>
    apiRequest<ApiContactCustomField[]>(
      `/crm/contact-custom-fields${typeof table === "string" ? `?table=${encodeURIComponent(table)}` : ""}`,
    ),
  createContactCustomField: (data: {
    table?: ApiCustomFieldTable;
    label: string;
    type: ApiContactCustomField["type"];
    required?: boolean;
    mask?: string | null;
    note?: string | null;
    tabName?: string;
    groupName?: string;
    options?: string[];
    position?: number;
  }) =>
    apiRequest<ApiContactCustomField>("/crm/contact-custom-fields", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateContactCustomField: (
    id: string,
    data: Partial<{
      table: ApiCustomFieldTable;
      label: string;
      type: ApiContactCustomField["type"];
      required: boolean;
      mask: string | null;
      note: string | null;
      tabName: string;
      groupName: string;
      options: string[];
      position: number;
    }>,
  ) =>
    apiRequest<ApiContactCustomField>(`/crm/contact-custom-fields/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  contactCustomFieldDeletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/crm/contact-custom-fields/${id}/deletion-preview`, {
      signal,
    }),
  deleteContactCustomField: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/crm/contact-custom-fields/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  reorderContactCustomFields: (fieldIds: string[]) =>
    apiRequest<ApiContactCustomField[]>("/crm/contact-custom-fields/reorder", {
      method: "PATCH",
      body: JSON.stringify({ fieldIds }),
    }),
};

export const groupsApi = {
  list: (params: ListParams & { connectionId?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiWhatsappGroupSummary>>(`/groups/summary${queryString(params)}`),
  instanceOptions: () => apiRequest<ApiContactInstanceOption[]>("/groups/options/instances"),
  detail: (id: string) => apiRequest<ApiWhatsappGroup>(`/groups/${id}`),
  create: (data: {
    name: string;
    connectionId: string;
    participantContactIds: string[];
    description?: string;
    imageDataUrl?: string;
  }) => apiRequest<ApiWhatsappGroup>("/groups", { method: "POST", body: JSON.stringify(data) }),
  updateName: (id: string, data: { name: string }) =>
    apiRequest<ApiWhatsappGroup>(`/groups/${id}/name`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateDescription: (id: string, data: { description: string }) =>
    apiRequest<ApiWhatsappGroup>(`/groups/${id}/description`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateParticipants: (
    id: string,
    data:
      | { action: "add"; participantContactIds: string[] }
      | { action: "remove"; participantIds: string[] },
  ) =>
    apiRequest<ApiWhatsappGroup>(`/groups/${id}/participants`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateAdmins: (id: string, data: { action: "promote" | "demote"; participantIds: string[] }) =>
    apiRequest<ApiWhatsappGroup>(`/groups/${id}/admins`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deletionImpact: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/groups/${id}/deletion-impact`, { signal }),
  leave: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/groups/${id}/leave`, {
      method: "POST",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  sync: (data: { connectionId?: string } = {}) =>
    apiRequest<{
      synced: number;
      created: number;
      updated: number;
      failed: number;
      connections: number;
      groups: number;
      participants: number;
      inactiveParticipants: number;
      participantNamesUpdated: number;
      unavailable: number;
    }>("/groups/sync", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

export const quickReplyApi = {
  list: (
    params: {
      q?: string;
      departmentId?: string;
      status?: "active" | "archived" | "all";
      scope?: "visible" | "catalog";
    } = {},
  ) => apiRequest<ApiQuickReply[]>(`/quick-replies${queryString(params)}`),
  create: (data: {
    title: string;
    shortcut: string;
    content: string;
    departmentId?: string | null;
    closeOnSend?: boolean;
    active?: boolean;
    messages?: QuickReplyMessage[];
    attachmentFileName?: string | null;
    attachmentMimeType?: string | null;
    attachmentSize?: number | null;
    attachmentDataUrl?: string | null;
  }) => apiRequest<ApiQuickReply>("/quick-replies", { method: "POST", body: JSON.stringify(data) }),
  update: (
    id: string,
    data: {
      title?: string;
      shortcut?: string;
      content?: string;
      departmentId?: string | null;
      closeOnSend?: boolean;
      active?: boolean;
      messages?: QuickReplyMessage[];
      attachmentFileName?: string | null;
      attachmentMimeType?: string | null;
      attachmentSize?: number | null;
      attachmentDataUrl?: string | null;
    },
  ) =>
    apiRequest<ApiQuickReply>(`/quick-replies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/quick-replies/${id}/deletion-preview`, { signal }),
  archive: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/quick-replies/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
};

export type BulkConversationResult = {
  succeeded: string[];
  failed: Array<{ conversationId: string; message: string }>;
};

export type BulkConversationSelection = {
  contactFilters?: string;
  action?: "start" | "transfer" | "close";
  tab?: "ativas" | "standby" | "fila" | "leads";
  tabs?: Array<"ativas" | "standby" | "fila" | "leads">;
  q?: string;
  source?: "todos" | "privado" | "grupos" | "humano" | "bots";
  onlyUnread?: boolean;
  customerIds?: string[];
  instances?: string[];
};

export type ApiConversationRouting = {
  reason: string;
  preferredMembershipId: string;
  preferredName: string | null;
  substituteMembershipId: string | null;
  substituteName: string | null;
  preservePreferredSignature: boolean;
  coverageEndsAt: string | null;
};
export const conversationApi = {
  pin: (id: string, pinned: boolean) =>
    apiRequest<{ pinned: boolean }>(`/conversations/${id}/pin`, {
      method: "POST",
      body: JSON.stringify({ pinned }),
    }),
  routing: (id: string) =>
    contextualResponse<ApiConversationRouting | null>(
      `/conversations/${id}/routing`,
      {},
      readConversationRoutingResponse,
    ),
  unreadTotal: () => apiRequest<{ unreadCount: number }>("/conversations/unread-total"),
  bulkClose: (selection: BulkConversationSelection) =>
    apiRequest<BulkConversationResult & { closed: number }>("/conversations/bulk-close", {
      method: "POST",
      body: JSON.stringify(selection),
    }),
  bulkStart: (selection: BulkConversationSelection, departmentId?: string) =>
    apiRequest<BulkConversationResult>("/conversations/bulk-start", {
      method: "POST",
      body: JSON.stringify({ ...selection, departmentId }),
    }),
  bulkOptions: (selection: BulkConversationSelection) =>
    apiRequest<{
      counts: ConversationCounts;
      departmentRequired?: boolean;
      departments: Array<{ id: string; name: string }>;
      agents: Array<{ id: string; name: string }>;
    }>("/conversations/bulk-options", {
      method: "POST",
      body: JSON.stringify(selection),
    }),
  bulkTransfer: (
    selection: BulkConversationSelection,
    destination:
      | { mode: "department" | "agent"; targetId: string }
      | { mode: "status"; status: "fila" | "standby" },
  ) =>
    apiRequest<BulkConversationResult>("/conversations/bulk-transfer", {
      method: "POST",
      body: JSON.stringify({ ...selection, ...destination }),
    }),
  list: (params: ListConversationsParams = {}) =>
    apiRequest<PaginatedResponse<ApiConversation> & { counts: ConversationCounts }>(
      `/conversations${queryString(params)}`,
    ),
  get: (id: string) => apiRequest<ApiConversation>(`/conversations/${id}`),
  transferOptions: (id: string) =>
    apiRequest<{ membershipIds: string[]; departmentIds: string[] }>(
      `/conversations/${id}/transfer-options`,
    ),
  blockContact: (id: string) =>
    apiRequest<{ ok: true }>(`/conversations/${id}/contact/block`, { method: "POST" }),
  create: (data: ConversationPayload) =>
    apiRequest<ApiConversation>("/conversations", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  assign: (
    id: string,
    data: {
      membershipId?: string | null;
      departmentId?: string | null;
      self?: boolean;
      unassign?: boolean;
      interventionReason?: string;
    },
  ) =>
    apiRequest<ApiConversation>(`/conversations/${id}/assignee`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  transferDepartment: (id: string, departmentId: string) =>
    apiRequest<ApiConversation>(`/conversations/${id}/department`, {
      method: "PATCH",
      body: JSON.stringify({ departmentId }),
    }),
  updateStatus: (id: string, status: ApiConversationStatus) =>
    apiRequest<ApiConversation>(`/conversations/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  deletionImpact: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/conversations/${id}/deletion-impact`, { signal }),
  remove: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/conversations/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
};

export const leadApi = {
  list: (params: { page?: number; pageSize?: number; status?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiLead>>(`/leads${queryString(params)}`),
  assign: (id: string, data: { membershipId?: string; self?: boolean }) =>
    apiRequest<ApiLead>(`/leads/${id}/assign`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};

export const notificationApi = {
  list: (params: { page?: number; pageSize?: number; status?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiNotification> & { unread: number }>(
      `/notifications${queryString(params)}`,
    ),
  markRead: (id: string) =>
    apiRequest<{ ok: true }>(`/notifications/${id}/read`, { method: "PATCH" }),
  target: (id: string) =>
    apiRequest<
      | { conversationId: string; destination: "inbox" | "history" }
      | { taskId: string; destination: "tasks" }
    >(`/notifications/${id}/target`),
  markAllRead: () =>
    apiRequest<{ ok: true; updated: number }>("/notifications/read-all", { method: "POST" }),
};

export const automationApi = {
  list: (params: { page?: number; pageSize?: number; status?: string } = {}) =>
    apiRequest<PaginatedResponse<ApiAutomationRule>>(`/automations${queryString(params)}`),
  create: (data: {
    name: string;
    matchText: string;
    responseText?: string;
    actionType?: "BOT_REPLY" | "ASSIGN_DEPARTMENT" | "NOTIFY_TEAM";
    departmentId?: string;
  }) =>
    apiRequest<ApiAutomationRule>("/automations", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (
    id: string,
    data: {
      name?: string;
      matchText?: string;
      responseText?: string;
      status?: "ACTIVE" | "DISABLED";
      actionType?: "BOT_REPLY" | "ASSIGN_DEPARTMENT" | "NOTIFY_TEAM";
      departmentId?: string;
    },
  ) =>
    apiRequest<ApiAutomationRule>(`/automations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/automations/${id}/deletion-preview`, { signal }),
  remove: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/automations/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
};

export const messageApi = {
  recoverMedia: (conversationId: string, messageId: string) =>
    apiRequest<{ messageId: string; state: "ready"; recovered: boolean }>(
      `/conversations/${conversationId}/messages/${messageId}/media/recover`,
      { method: "POST" },
    ),
  get: (conversationId: string, messageId: string) =>
    apiRequest<ApiMessage>(`/conversations/${conversationId}/messages/${messageId}`),
  list: (conversationId: string, params: { limit?: number; cursor?: string } = {}) =>
    apiRequest<MessagePage>(`/conversations/${conversationId}/messages${queryString(params)}`),
  sendText: (
    conversationId: string,
    content: string,
    clientMessageId: string = crypto.randomUUID(),
    quotedMessageId?: string | null,
    mentions?: string[],
  ) =>
    apiRequest<ApiMessage>(`/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content, clientMessageId, quotedMessageId, mentions }),
    }),
  markRead: (conversationId: string) =>
    apiRequest<{ unreadCount: number; readAt: string }>(
      `/conversations/${conversationId}/messages/read`,
      { method: "PATCH" },
    ),
  sendMedia: async (
    conversationId: string,
    file: File | Blob,
    options: {
      fileName: string;
      mimeType: string;
      mediaType?: "image" | "audio" | "voice" | "video" | "document";
      caption?: string | null;
      durationMs?: number | null;
      quotedMessageId?: string | null;
      clientMessageId?: string;
    },
  ) => {
    const headers: Record<string, string> = {
      "Content-Type": options.mimeType || "application/octet-stream",
      "X-File-Name": encodeURIComponent(options.fileName),
      "X-File-Size": String(file.size),
      "X-Client-Message-Id": options.clientMessageId ?? crypto.randomUUID(),
    };
    if (options.mediaType) headers["X-Media-Type"] = options.mediaType;
    if (options.caption) headers["X-Caption"] = encodeURIComponent(options.caption);
    if (options.durationMs) headers["X-Duration-Ms"] = String(options.durationMs);
    if (options.quotedMessageId) headers["X-Quoted-Message-Id"] = options.quotedMessageId;
    return contextualResponse(
      `/conversations/${conversationId}/messages/media`,
      { method: "POST", headers, body: file },
      (response) => response.json() as Promise<ApiMessage>,
    );
  },
  react: (conversationId: string, messageId: string, emoji: string | null) =>
    apiRequest(`/conversations/${conversationId}/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }),
  edit: (conversationId: string, messageId: string, content: string) =>
    apiRequest<ApiMessage>(`/conversations/${conversationId}/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    }),
  delete: (conversationId: string, messageId: string) =>
    apiRequest<ApiMessage>(`/conversations/${conversationId}/messages/${messageId}/delete`, {
      method: "POST",
    }),
  downloadMedia: async (conversationId: string, messageId: string, inline = false) => {
    const suffix = inline ? "inline" : "download";
    return contextualResponse(
      `/conversations/${conversationId}/messages/${messageId}/media/${suffix}`,
      {},
      (response) => response.blob(),
    );
  },
};

export const operationsApi = {
  dashboard: (params: Partial<OperationalFilters> = {}) =>
    apiRequest<ApiOperationsDashboard>(`/operations/dashboard${queryString(params)}`),
  dashboardComponentData: (params: Partial<OperationalFilters> & { groupBy: string }) =>
    apiRequest<ApiDashboardComponentData>(
      `/operations/dashboard/component-data${queryString(params)}`,
    ),
  dashboardDrillDown: (
    params: Partial<OperationalFilters> & { groupBy: string; segment: string; page?: number },
  ) =>
    apiRequest<PaginatedResponse<ApiConversation>>(
      `/operations/dashboard/component-data${queryString(params)}`,
    ),
  dashboardConfiguration: () =>
    apiRequest<ApiDashboardConfiguration>("/operations/dashboard/configuration"),
  updateDashboardConfiguration: (configuration: unknown) =>
    apiRequest<ApiDashboardConfiguration>("/operations/dashboard/configuration", {
      method: "PUT",
      body: JSON.stringify({ configuration }),
    }),
  history: (
    params: Partial<OperationalFilters> & {
      page?: number;
      pageSize?: number;
      contactFilters?: string;
    } = {},
  ) =>
    apiRequest<
      PaginatedResponse<ApiConversation> & {
        closedByOptions: Array<{ membershipId: string; name: string }>;
      }
    >(`/operations/history/conversations${queryString(params)}`),
  timeline: (conversationId: string) =>
    apiRequest<ApiConversationTimeline>(
      `/operations/history/conversations/${conversationId}/timeline`,
    ),
  report: (params: Partial<OperationalFilters> & { page?: number; pageSize?: number } = {}) =>
    apiRequest<ApiOperationsReport>(`/operations/reports/attendance${queryString(params)}`),
  exportAttendance: async (
    params: Partial<OperationalFilters> & { format?: "csv" | "xlsx" | "pdf" } = {},
  ) => {
    return contextualResponse(
      `/operations/reports/attendance/export${queryString(params)}`,
      {},
      (response) => response.blob(),
    );
  },
  queues: (params: Partial<OperationalFilters> = {}) =>
    apiRequest<{ items: ApiOperationalQueue[] }>(`/operations/queues${queryString(params)}`),
};

export type ConnectionMigrationPreview = {
  token: string;
  expiresAt: string;
  sourceName: string;
  destinationName: string;
  counts: Record<string, number>;
  blockedReasons: string[];
};
export type ConnectionMigrationResult = {
  migrated: true;
  counts: Record<string, number>;
  sourceDeleted?: boolean;
  sourceDeletionError?: string;
  unavailableHistoricalMediaCount?: number;
};
export type ConnectionRemovalProgress = {
  status: "running" | "completed" | "failed";
  percent: number;
  phase: string;
  error: string | null;
};
export const connectionsApi = {
  pendingRemoval: (id: string) =>
    apiRequest<{ id: string } | null>(`/messaging/connections/${id}/removal-operation`),
  removalSummary: (id: string) =>
    apiRequest<{ counts: Record<string, number> }>(`/messaging/connections/${id}/removal-summary`),
  startRemoval: (id: string, requestId: string, destinationId?: string) =>
    apiRequest<{ id: string }>(`/messaging/connections/${id}/removal-operation`, {
      method: "POST",
      body: JSON.stringify({ requestId, destinationId, confirmation: "REMOVER" }),
    }),
  removalProgress: (id: string) =>
    apiRequest<ConnectionRemovalProgress>(`/messaging/connections/removal-operations/${id}`),
  previewMigration: (id: string, destinationId: string) =>
    apiRequest<ConnectionMigrationPreview>(`/messaging/connections/${id}/migration/preview`, {
      method: "POST",
      body: JSON.stringify({ destinationId }),
    }),
  migrate: (id: string, token: string, options: { deleteSource?: boolean } = {}) =>
    apiRequest<ConnectionMigrationResult>(`/messaging/connections/${id}/migration`, {
      method: "POST",
      body: JSON.stringify({ token, ...options }),
    }),
  list: () => apiRequest<ApiMessagingConnection[]>("/messaging/connections"),
  listChatScope: () => apiRequest<ApiMessagingConnection[]>("/messaging/connections/chat-scope"),
  listHistoricalScope: () =>
    apiRequest<ApiMessagingConnection[]>("/messaging/connections/chat-scope?historical=true"),
  createEvolution: (data: {
    name: string;
    idempotencyKey?: string;
    color?: string;
    instanceName?: string;
    serviceEnabled?: boolean;
    importHistoryEnabled?: boolean;
    importHistoryStartDate?: string;
    importGroupsEnabled?: boolean;
    importGroupsStartDate?: string;
  }) =>
    apiRequest<ApiMessagingConnection>("/messaging/connections/evolution", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (
    id: string,
    data: {
      name?: string;
      color?: string | null;
      welcomeEnabled?: boolean;
      welcomeNewMessage?: string | null;
      welcomeExistingMessage?: string | null;
      welcomeNewAttachment?: QuickReplyAttachment | null;
      welcomeExistingAttachment?: QuickReplyAttachment | null;
      serviceHours?: ApiServiceHoursRow[];
      serviceEnabled?: boolean;
      timezone?: string;
      absenceEnabled?: boolean;
      absenceMessage?: string | null;
      absenceAttachment?: QuickReplyAttachment | null;
      notes?: string | null;
    },
  ) =>
    apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateProfilePicture: (id: string, imageDataUrl: string) =>
    apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}/profile-picture`, {
      method: "POST",
      body: JSON.stringify({ imageDataUrl }),
    }),
  refreshProfilePicture: (id: string) =>
    apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}/profile-picture/refresh`, {
      method: "POST",
    }),
  removeProfilePicture: (id: string) =>
    apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}/profile-picture`, {
      method: "DELETE",
    }),
  webhookStatus: (id: string) =>
    apiRequest<ApiWebhookAudit>(`/messaging/connections/${id}/webhook`),
  ensureWebhook: (id: string) =>
    apiRequest<ApiWebhookAudit>(`/messaging/connections/${id}/webhook/ensure`, {
      method: "POST",
    }),
  status: (id: string) => apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}/status`),
  importStatus: (id: string) =>
    apiRequest<ApiMessagingHistoryImport[]>(`/messaging/connections/${id}/imports`),
  retryImport: (id: string, kind?: ApiMessagingHistoryImport["kind"]) =>
    apiRequest<ApiMessagingHistoryImport[]>(`/messaging/connections/${id}/imports/retry`, {
      method: "POST",
      body: JSON.stringify(kind ? { kind } : {}),
    }),
  qr: (id: string) =>
    apiRequest<{
      connectionId: string;
      qrCodeBase64: string | null;
      status: string;
      errorCode?: string | null;
      expectedOwnerPhone?: string | null;
    }>(`/messaging/connections/${id}/qr`, { cache: "no-store" }),
  qrStatus: (id: string) =>
    apiRequest<{
      connectionId: string;
      qrCodeBase64: string | null;
      status: string;
      errorCode?: string | null;
      expectedOwnerPhone?: string | null;
    }>(`/messaging/connections/${id}/qr/current`, { cache: "no-store" }),
  logout: (id: string) =>
    apiRequest<ApiMessagingConnection>(`/messaging/connections/${id}/logout`, {
      method: "PATCH",
    }),
  remove: (id: string) =>
    apiRequest<{
      id: string;
      deleted: boolean;
      providerInstanceExisted: boolean;
      mediaCleanup: "completed" | "pending";
      deletedConversationCount: number;
      deletedMessageCount: number;
      deletedCampaignCount: number;
      deletedCampaignRecipientCount: number;
      deletedNotificationCount: number;
      deletedScheduleCount: number;
      unlinkedContactCount: number;
    }>(`/messaging/connections/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "REMOVER" }),
    }),
};

export const aiApi = {
  operationCatalog: () =>
    apiRequest<{
      connections: { id: string; name: string }[];
      departments: { id: string; name: string }[];
    }>("/ai/operation-catalog"),
  control: (id: string) =>
    apiRequest<{
      controller: string;
      automaticSuspended: boolean;
      alertJson: { reason?: string } | null;
    }>(`/ai/chat/${id}/control`),
  setControl: (id: string, action: string, agentId?: string) =>
    apiRequest(`/ai/chat/${id}/control`, {
      method: "POST",
      body: JSON.stringify({ action, agentId }),
    }),
  summaryTicketDraft: (id: string) =>
    apiRequest<ApiAiTicketDraft>(`/ai/summaries/${id}/ticket-draft`, { method: "POST" }),
  capabilities: () =>
    apiRequest<{ modules: { module: ApiAiModule; functionalities: ApiAiFunction[] }[] }>(
      "/ai/capabilities",
    ),
  runChat: (data: {
    conversationId: string;
    agentId: string;
    functionality: ApiAiFunction;
    question?: string;
  }) =>
    apiRequest<{
      executionId: string;
      functionality?: ApiAiFunction;
      answer: string;
      summary: string;
      blocks: Record<string, { text: string; evidenceMessageIds: string[] }>;
      warnings: string[];
    }>("/ai/chat/execute", { method: "POST", body: JSON.stringify(data) }),
  listConnections: () => apiRequest<ApiAiConnection[]>("/ai/connections"),
  createConnection: (data: {
    active: boolean;
    provider: ApiAiProvider;
    name: string;
    apiKey: string;
    organization?: string | null;
  }) =>
    apiRequest<ApiAiConnection>("/ai/connections", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateConnection: (
    id: string,
    data: {
      active: boolean;
      provider: ApiAiProvider;
      name: string;
      apiKey?: string;
      organization?: string | null;
    },
  ) =>
    apiRequest<ApiAiConnection>(`/ai/connections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteConnection: (id: string) =>
    apiRequest<{ deleted: true }>(`/ai/connections/${id}`, { method: "DELETE" }),
  providerModels: (provider: ApiAiProvider) =>
    apiRequest<string[]>(`/ai/providers/${provider}/models`),
  listAgents: (params: { connectionId?: string; all?: boolean } = {}) =>
    apiRequest<ApiAiAgent[]>(`/ai/agents${queryString(params)}`),
  createAgent: (data: {
    active: boolean;
    name: string;
    module: ApiAiModule;
    connectionId: string;
    model: string;
    description?: string;
    instructions: string;
    functionality?: ApiAiFunction;
    settings?: ApiAiSettings;
    behavior: ApiAiAgentBehavior;
  }) => apiRequest<ApiAiAgent>("/ai/agents", { method: "POST", body: JSON.stringify(data) }),
  updateAgent: (
    id: string,
    data: {
      active: boolean;
      name: string;
      module: ApiAiModule;
      connectionId: string;
      model: string;
      description?: string;
      instructions: string;
      functionality?: ApiAiFunction;
      settings?: ApiAiSettings;
      behavior: ApiAiAgentBehavior;
    },
  ) =>
    apiRequest<ApiAiAgent>(`/ai/agents/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  duplicateAgent: (id: string) =>
    apiRequest<ApiAiAgent>(`/ai/agents/${id}/duplicate`, { method: "POST" }),
  deleteAgent: (id: string) =>
    apiRequest<{ deleted: true }>(`/ai/agents/${id}`, { method: "DELETE" }),
  createTicketDraft: (conversationId: string, agentId?: string) =>
    apiRequest<ApiAiTicketDraft>("/ai/ticket-drafts", {
      method: "POST",
      body: JSON.stringify({ conversationId, agentId }),
    }),
  getExecution: (executionId: string) =>
    apiRequest<ApiAiTicketDraft>(`/ai/executions/${executionId}`),
};

export const ticketApi = {
  dashboardDetails: (params: {
    createdFrom?: string;
    createdTo?: string;
    category?: ApiTicketCategory;
    customerId?: string;
    originBranchId?: string;
    departmentId?: string;
    drillGroup: string;
    drillSegment: string;
    page?: number;
  }) =>
    apiRequest<{
      items: ApiTicket[];
      total: number;
      page: number;
      pageSize: number;
      hasNext: boolean;
    }>(`/tickets/dashboard${queryString(params)}`),

  dashboard: (
    params: {
      createdFrom?: string;
      createdTo?: string;
      category?: ApiTicketCategory;
      customerId?: string;
      originBranchId?: string;
      departmentId?: string;
    } = {},
  ) => apiRequest<ApiTicketDashboard>(`/tickets/dashboard${queryString(params)}`),
  dashboardConfiguration: () =>
    apiRequest<ApiTicketDashboardConfiguration>("/tickets/dashboard/configuration"),
  saveDashboardConfiguration: (
    widgets: Record<string, boolean>,
    expectedRevision: number,
    components?: DashboardComponentConfig[],
  ) =>
    apiRequest<ApiTicketDashboardConfiguration>("/tickets/dashboard/configuration", {
      method: "PUT",
      body: JSON.stringify({ widgets, expectedRevision, ...(components ? { components } : {}) }),
    }),

  createCommandResult: (key: string) =>
    apiRequest<{ status: "pending" | "unavailable" } | { status: "committed"; ticket: ApiTicket }>(
      `/tickets/create-commands/${encodeURIComponent(key)}`,
    ),
  portalCreateContext: () =>
    apiRequest<ApiCustomerPortalTicketContext>("/tickets/portal/create-context"),
  listCustomerPortalUsers: (customerId: string) =>
    apiRequest<ApiCustomerPortalUser[]>(`/tickets/portal/customers/${customerId}/users`),
  linkCustomerPortalUser: (
    customerId: string,
    data: {
      contactId: string;
      login: string;
      accessProfile: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS";
      customerDepartmentId: string | null;
      customerBranchId: string | null;
    },
  ) =>
    apiRequest<{
      id?: string;
      contactId: string;
      email?: string;
      status: "pending" | "active";
      delivery?: {
        delivered: boolean;
        queued?: boolean;
        provider: string;
        conversationId?: string;
        messageId?: string;
      };
    }>(`/tickets/portal/customers/${customerId}/users`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCustomerPortalUser: (
    customerId: string,
    contactId: string,
    data: {
      login: string;
      active?: boolean;
      accessProfile: "COLLABORATOR" | "MANAGER" | "FULL_ACCESS";
      customerDepartmentId: string | null;
      customerBranchId: string | null;
    },
  ) =>
    apiRequest<{
      contactId: string;
      login?: string;
      active?: boolean;
      status?: "active" | "pending" | "disabled";
      delivery?: {
        delivered: boolean;
        queued?: boolean;
        provider: string;
        conversationId?: string;
        messageId?: string;
      };
      deliveries?: {
        email: { delivered: boolean; provider: string; error?: string } | null;
        whatsapp: {
          delivered: boolean;
          queued?: boolean;
          provider: string;
          conversationId?: string;
          messageId?: string;
          error?: string;
        };
      };
    }>(`/tickets/portal/customers/${customerId}/users/${contactId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  revokeCustomerPortalUser: (customerId: string, contactId: string) =>
    apiRequest<{
      revoked: true;
      contactId: string;
      delivery: {
        delivered: boolean;
        queued: boolean;
        provider: "whatsapp";
        conversationId?: string;
        messageId?: string;
        protocol?: string;
        error?: string;
      };
    }>(`/tickets/portal/customers/${customerId}/users/${contactId}`, { method: "DELETE" }),
  inviteCustomerContact: (contactId: string, customerId?: string) =>
    apiRequest<{
      id?: string;
      contactId: string;
      email?: string;
      status: "pending" | "active";
      expiresAt?: string;
      acceptUrl?: string;
      delivery?: {
        delivered: boolean;
        queued?: boolean;
        provider: string;
        conversationId?: string;
        messageId?: string;
        protocol?: string;
      };
    }>(`/tickets/portal/contacts/${contactId}/invitations`, {
      method: "POST",
      body: JSON.stringify(customerId ? { customerId } : {}),
    }),
  list: (
    params: {
      createdFrom?: string;
      createdTo?: string;
      originBranchId?: string;
      customerDepartmentId?: string;
      search?: string;
      status?: ApiTicketStatus;
      category?: ApiTicketCategory;
      priority?: ApiTicketPriority;
      departmentId?: string;
      assignedMembershipId?: string;
      requesterContactId?: string;
      customerId?: string;
      conversationId?: string;
      page?: number;
      pageSize?: number;
      sort?: string;
      sortDirection?: "asc" | "desc";
    } = {},
  ) => apiRequest<PaginatedResponse<ApiTicket>>(`/tickets${queryString(params)}`),
  summary: (
    params: {
      createdFrom?: string;
      createdTo?: string;
      originBranchId?: string;
      customerDepartmentId?: string;
      search?: string;
      status?: ApiTicketStatus;
      priority?: ApiTicketPriority;
      category?: ApiTicketCategory;
      departmentId?: string;
      customerId?: string;
      conversationId?: string;
    } = {},
  ) => apiRequest<ApiTicketSummary>(`/tickets/summary${queryString(params)}`),
  portalDashboard: (
    params: {
      createdFrom?: string;
      createdTo?: string;
      customerDepartmentId?: string;
      originBranchId?: string;
    } = {},
  ) => apiRequest<ApiCustomerPortalDashboard>(`/tickets/portal/dashboard${queryString(params)}`),
  get: (id: string) => apiRequest<ApiTicket>(`/tickets/${id}`),
  create: (data: {
    idempotencyKey?: string;
    title: string;
    descriptionHtml: string;
    priority?: ApiTicketPriority;
    category?: ApiTicketCategory;
    departmentId: string;
    assignedMembershipId?: string | null;
    requesterContactId?: string | null;
    customerId?: string | null;
    customerDepartmentId?: string | null;
    originBranchId?: string | null;
    conversationId?: string | null;
    aiExecutionId?: string | null;
  }) => apiRequest<ApiTicket>("/tickets", { method: "POST", body: JSON.stringify(data) }),
  update: (
    id: string,
    data: Partial<Pick<ApiTicket, "title" | "priority" | "category">> & {
      descriptionHtml?: string;
      substatus?: ApiTicketSubstatus | null;
    },
  ) => apiRequest<ApiTicket>(`/tickets/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  updateStatus: (id: string, status: ApiTicketStatus) =>
    apiRequest<ApiTicket>(`/tickets/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  updateAssignee: (id: string, assignedMembershipId?: string | null) =>
    apiRequest<ApiTicket>(`/tickets/${id}/assignee`, {
      method: "PATCH",
      body: JSON.stringify({ assignedMembershipId }),
    }),
  updateDepartment: (id: string, departmentId: string) =>
    apiRequest<ApiTicket>(`/tickets/${id}/department`, {
      method: "PATCH",
      body: JSON.stringify({ departmentId }),
    }),
  deletionPreview: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/tickets/${id}/deletion-preview`, { signal }),
  remove: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/tickets/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  comments: (id: string) => apiRequest<ApiTicketComment[]>(`/tickets/${id}/comments`),
  createComment: (id: string, bodyHtml: string) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ bodyHtml, internal: true }),
    }),
  updateComment: (id: string, commentId: string, bodyHtml: string) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/comments/${commentId}`, {
      method: "PATCH",
      body: JSON.stringify({ bodyHtml }),
    }),
  respond: (id: string, bodyHtml: string) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/actions/respond`, {
      method: "POST",
      body: JSON.stringify({ bodyHtml }),
    }),
  transfer: (
    id: string,
    data: { bodyHtml: string; departmentId: string; assignedMembershipId?: string | null },
  ) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/actions/transfer`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  requestApproval: (
    id: string,
    data: { bodyHtml: string; approverMembershipId?: string; approverContactId?: string },
  ) =>
    apiRequest<{ approval: ApiTicketApproval; comment: ApiTicketComment }>(
      `/tickets/${id}/actions/request-approval`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),
  solve: (id: string, bodyHtml: string) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/actions/solve`, {
      method: "POST",
      body: JSON.stringify({ bodyHtml }),
    }),
  cancel: (id: string, bodyHtml: string) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/actions/cancel`, {
      method: "POST",
      body: JSON.stringify({ bodyHtml }),
    }),
  validateSolution: (id: string, data: { decision: "APPROVED" | "REJECTED"; bodyHtml?: string }) =>
    apiRequest<ApiTicketComment>(`/tickets/${id}/actions/validate-solution`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  approvals: (id: string) => apiRequest<ApiTicketApproval[]>(`/tickets/${id}/approvals`),
  decideApproval: (
    id: string,
    approvalId: string,
    data: { decision: "APPROVED" | "REJECTED"; bodyHtml?: string },
  ) =>
    apiRequest<unknown>(`/tickets/${id}/approvals/${approvalId}/decision`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  attachments: (id: string) => apiRequest<ApiTicketAttachment[]>(`/tickets/${id}/attachments`),
  uploadAttachment: async (id: string, file: File, commentId?: string) => {
    const uploadHeaders = {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
      "X-File-Size": String(file.size),
      ...(commentId ? { "X-Comment-Id": commentId } : {}),
    };
    return contextualResponse(
      `/tickets/${id}/attachments`,
      { method: "POST", headers: uploadHeaders, body: file },
      (response) => response.json() as Promise<ApiTicketAttachment>,
    );
  },
  deleteAttachment: (id: string, attachmentId: string) =>
    apiRequest<ApiTicketAttachment>(`/tickets/${id}/attachments/${attachmentId}`, {
      method: "DELETE",
    }),
  download: async (id: string, attachmentId: string) => {
    return contextualResponse(
      `/tickets/${id}/attachments/${attachmentId}/download`,
      {},
      (response) => response.blob(),
    );
  },
  preview: async (id: string, attachmentId: string) => {
    return contextualResponse(`/tickets/${id}/attachments/${attachmentId}/inline`, {}, (response) =>
      response.blob(),
    );
  },
};

export const telemetryMediaApi = {
  vehiclePhoto: (id: string, signal?: AbortSignal) =>
    contextualResponse(
      `/telemetry/resources/vehicles?photo=${encodeURIComponent(id)}`,
      { signal },
      (response) => response.blob(),
    ),
};

export const campaignApi = {
  capabilities: () =>
    apiRequest<{ attachmentsEnabled: boolean; maxAttachmentBytes: number; types: string[] }>(
      "/campaigns/capabilities",
    ),
  list: (
    params: {
      search?: string;
      status?: ApiCampaignStatus;
      connectionId?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) => apiRequest<PaginatedResponse<ApiCampaign>>(`/campaigns${queryString(params)}`),
  get: (id: string) => apiRequest<ApiCampaign>(`/campaigns/${id}`),
  create: (data: {
    name: string;
    description?: string | null;
    messageText: string;
    attachment?: QuickReplyAttachment | null;
    connectionId: string;
    audience: ApiCampaignAudience;
    timezone?: string;
  }) => apiRequest<ApiCampaign>("/campaigns", { method: "POST", body: JSON.stringify(data) }),
  update: (
    id: string,
    data: Partial<{
      name: string;
      description: string | null;
      messageText: string;
      attachment: QuickReplyAttachment | null;
      connectionId: string;
      audience: ApiCampaignAudience;
      timezone: string;
    }>,
  ) => apiRequest<ApiCampaign>(`/campaigns/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deletionImpact: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/campaigns/${id}/deletion-impact`, { signal }),
  remove: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/campaigns/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
  preview: (data: {
    messageText: string;
    audience: ApiCampaignAudience;
    attachment?: QuickReplyAttachment | null;
  }) =>
    apiRequest<ApiCampaignPreview>("/campaigns/audience-preview", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  start: (id: string, data: { confirm: true; expectedEligibleCount?: number }) =>
    apiRequest<ApiCampaign>(`/campaigns/${id}/start`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  schedule: (
    id: string,
    data: {
      confirm: true;
      scheduledAt: string;
      timezone?: string;
      expectedEligibleCount?: number;
    },
  ) =>
    apiRequest<ApiCampaign>(`/campaigns/${id}/schedule`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  pause: (id: string) => apiRequest<ApiCampaign>(`/campaigns/${id}/pause`, { method: "POST" }),
  resume: (id: string) => apiRequest<ApiCampaign>(`/campaigns/${id}/resume`, { method: "POST" }),
  cancel: (id: string) => apiRequest<ApiCampaign>(`/campaigns/${id}/cancel`, { method: "POST" }),
  duplicate: (id: string) =>
    apiRequest<ApiCampaign>(`/campaigns/${id}/duplicate`, { method: "POST" }),
  recipients: (
    id: string,
    params: { status?: string; search?: string; page?: number; pageSize?: number } = {},
  ) =>
    apiRequest<PaginatedResponse<ApiCampaignRecipient>>(
      `/campaigns/${id}/recipients${queryString(params)}`,
    ),
  stats: (id: string) => apiRequest<ApiCampaignCounters>(`/campaigns/${id}/stats`),
};

export type PlatformDashboard = {
  activeTenants: number;
  trialTenants: number;
  suspendedTenants: number;
  activeUsers: number;
  activeConnections: number;
  messagesThisPeriod: number;
  campaignsThisPeriod: number;
  openTickets: number;
  openInvoices: number;
  overdueInvoices: number;
  subscriptionsByPlan: Array<{ planId: string; code: string; name: string; subscriptions: number }>;
};

export type PlatformTenant = {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: { id: string; code: string; name: string } | null;
  subscriptionStatus: string | null;
  activeUsers: number;
  connections: number;
  responsibleName: string | null;
  responsibleEmail: string | null;
  responsiblePhone: string | null;
  responsibleTitle: string | null;
  notes: string | null;
  maxUsers: number | null;
  maxConnections: number | null;
  maxCampaigns: number;
  client: {
    id: string;
    name: string;
    responsibleName: string;
    responsibleEmail: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type TenantEntitlements = {
  tenantId: string;
  features: Record<string, boolean>;
  limits: Record<string, number>;
};

export type PlatformTenantConfiguration = {
  tenantId: string;
  modules: { chat: boolean; campaigns: boolean; tickets: boolean; telemetry?: boolean };
  lockedModules: Array<"chat" | "campaigns" | "tickets">;
  limits: Record<string, number>;
  overrides: {
    modules: Partial<{ chat: boolean; campaigns: boolean; tickets: boolean; telemetry: boolean }>;
    limits: Record<string, number | null>;
  };
};

export type PlatformClientOperationalLink = {
  tenantId: string;
  platformClientId: string;
  link: null | {
    id: string;
    customerId: string;
    customer: { id: string; name: string; status: string; archivedAt: string | null };
    createdAt: string;
  };
  options: Array<{ id: string; name: string; document: string | null; personType: string }>;
};
export type PlatformRootCustomerOption = {
  commercialProfile?: {
    id: string;
    customerTenantId: string;
    status: string;
    responsibleName: string;
    responsibleEmail: string;
  } | null;
  id: string;
  name: string;
  document: string | null;
  responsibleContactName: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  rootCustomerLink: { platformClientId: string; tenantId: string } | null;
};
export type PlatformClient = {
  phone?: string | null;
  rootCustomerLink?: { customerId: string; tenantId: string } | null;
  id: string;
  name: string;
  document: string | null;
  responsibleName: string;
  responsibleEmail: string;
  cityId?: string | null;
  city: string;
  state: string;
  country: string;
  registeredAt: string;
  status: "ACTIVE" | "SUSPENDED" | "CANCELLED" | "PROSPECTING";
  notes: string | null;
  tenantId: string | null;
  tenant?: { id: string; name: string; slug: string; status: string } | null;
  _count?: { subscriptions: number };
  createdAt: string;
  updatedAt: string;
};

export type PlatformClientPayload = {
  customerId: string;
  responsibleName: string;
  responsibleEmail: string;
  registeredAt?: string;
  status?: "ACTIVE" | "SUSPENDED" | "CANCELLED" | "PROSPECTING";
};

export type PlatformTenantDetail = PlatformTenant & {
  usage: PlatformUsage;
  detail: {
    id: string;
    name: string;
    legalName: string | null;
    displayName: string | null;
    slug: string;
    status: string;
    timezone: string;
    locale: string;
    billingEmail: string | null;
    technicalEmail: string | null;
    activatedAt: string | null;
    suspendedAt: string | null;
    terminatedAt: string | null;
    suspensionReason: string | null;
    subscriptions: PlatformSubscription[];
    users: Array<
      Omit<ApiUserMembership, "user"> & {
        user: Omit<ApiUserMembership["user"], "name">;
      }
    >;
    departments: ApiDepartment[];
    messagingConnections: ApiMessagingConnection[];
    invoices: PlatformInvoice[];
    auditLogs: PlatformAuditLog[];
  };
};

export type PlatformPlanComposition = {
  productId: string;
  productName: string;
  description: string;
  icon: string;
  moduleKey?: string | null;
  totalCents: number;
  items: Array<{
    itemId: string;
    itemName: string;
    icon: string;
    kind: "USERS" | "CONNECTIONS" | "TENANT_LICENSE";
    quantity: number;
    referencePriceCents: number;
    totalCents: number;
  }>;
};

export type PlatformPlanCompositionInput = {
  productId: string;
  items: Array<{ itemId: string; quantity: number; referencePriceCents: number }>;
};

export type PlatformPlan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: string;
  billingPeriod: string;
  priceCents: number | null;
  currency: string;
  trialDays: number;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  composition?: PlatformPlanComposition[];
  effectiveAt?: string | null;
  version?: number;
  _count?: { subscriptions: number };
};

export type PlatformCommercialSnapshot = {
  planId: string;
  code: string;
  name: string;
  description: string | null;
  billingPeriod: string;
  priceCents: number | null;
  currency: string;
  trialDays: number;
  effectiveAt: string | null;
  composition: PlatformPlanComposition[] | null;
};
export type PlatformSubscription = {
  financialActivationAllowed?: boolean;
  compositionSnapshot?: PlatformPlanComposition[] | null;
  commercialSnapshot?: PlatformCommercialSnapshot | null;
  planVersionId?: string | null;
  revision?: number;
  id: string;
  tenant: {
    id: string;
    name: string;
    slug: string;
    platformClient?: { city: string; state: string } | null;
  } | null;
  plan: { id: string; code: string; name: string; billingPeriod?: string };
  status: string;
  startsAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  indefinite: boolean;
  monthlyValueCents: number | null;
  discountCents: number;
  couponCode: string | null;
  notes: string | null;
  client?: {
    id: string;
    name: string;
    document?: string | null;
    phone?: string | null;
    responsibleName: string;
    responsibleEmail: string;
    city: string;
    state: string;
  } | null;
  type?: string;
  grossValueCents?: number;
  netValueCents?: number;
  createdAt?: string;
  latestInvoice?: {
    status: string;
    paidCents: number;
    totalCents: number;
    released: boolean;
  } | null;
};

export type PlatformSubscriptionDetail = Omit<
  PlatformSubscription,
  "tenant" | "plan" | "client"
> & {
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    responsibleName: string | null;
    responsibleEmail: string | null;
  } | null;
  plan: PlatformPlan;
  client: PlatformClient | null;
  trialEndsAt: string | null;
  cancelledAt: string | null;
  suspensionReason: string | null;
  limitsSnapshot: Record<string, number>;
  featuresSnapshot: Record<string, boolean>;
  updatedAt: string;
  revisions?: Array<{
    id: string;
    number: number;
    actorUserId: string | null;
    reason: string;
    createdAt: string;
    snapshot: Record<string, unknown>;
  }>;
  history: Array<{
    id: string;
    previousPlanId: string | null;
    nextPlanId: string | null;
    previousStatus: string | null;
    nextStatus: string | null;
    startsAt: string | null;
    endsAt: string | null;
    reason: string;
    createdAt: string;
  }>;
  invoices: Array<{
    id: string;
    number: string;
    status: string;
    currency: string;
    subtotalCents: number;
    discountCents: number;
    totalCents: number;
    paidCents: number;
    released: boolean;
    releasedAt: string | null;
    dueAt: string;
    paidAt: string | null;
    cancelledAt: string | null;
    referenceDate: string | null;
    reference: string | null;
    couponCode: string | null;
    notes: string | null;
    createdAt: string;
  }>;
};

export type PlatformInvoice = {
  financialDetails?: Record<string, unknown> | null;
  id: string;
  number: string;
  status: string;
  totalCents: number;
  currency: string;
  dueAt: string;
  referenceDate: string | null;
  reference: string | null;
  couponCode: string | null;
  notes: string | null;
  subtotalCents: number;
  discountCents: number;
  paidCents: number;
  released: boolean;
  releasedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt?: string;
  history?: Array<{ id: string; action: string; createdAt: string; actorName?: string | null }>;
  audit?: {
    createdAt: string;
    updatedAt?: string;
    createdBy?: string | null;
    updatedBy?: string | null;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
    platformClient?: { city: string; state: string } | null;
  } | null;
  client?: { id: string; name: string; city: string; state: string } | null;
  subscription?: {
    id: string;
    plan: { id: string; code: string; name: string } | null;
    client?: { id: string; name: string; city: string; state: string } | null;
  } | null;
};

export type PlatformAuditLog = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  actor: { id: string; email: string; name: string } | null;
  tenant: { id: string; slug: string; name: string } | null;
  createdAt: string;
};

export type PlatformUsage = {
  activeUsers: number;
  departments: number;
  connections: number;
  contacts: number;
  customers: number;
  conversations: number;
  messagesThisPeriod: number;
  storageBytes: number;
  tickets: number;
  campaignsThisPeriod: number;
  campaignRecipientsThisPeriod: number;
};

export type PlatformHealth = {
  ok: boolean;
  database: "up" | "down";
  redis: "up" | "down";
  outboundQueue: { status: "up" | "down"; configured: boolean };
  campaignQueue: { status: "up" | "down"; configured: boolean };
  workers: { outbound: string; campaign: string };
  realtime: { status: string; adapter: string };
  evolution: { status: string };
  storage: { status: string; provider: string };
  campaignScheduler: string;
  timestamp: string;
};

export type PlatformRootTenantRegistry = {
  tenantId: string | null;
  source: "environment" | "registry" | "unconfigured";
  locked: boolean;
  canUpdate: boolean;
  options: Array<{ id: string; name: string; slug: string }>;
};

export type PlatformSettings = {
  defaultTrialDays: number;
  defaultSubscriptionPeriodDays: number;
  defaultCurrency: string;
};

export type PlatformImpersonation = {
  id: string;
  tenant: { id: string; name: string; slug: string };
  membership: ApiUserMembership;
  expiresAt: string;
  tokens: LoginResponse;
};

export type StoredImpersonation = {
  id: string;
  tenant: { id: string; name: string; slug: string };
  membershipId: string;
  expiresAt: string;
  actorAccessToken: string;
  actorRefreshToken: string;
  actorUser: SessionUser;
  actorTenant?: { id: string; slug: string; name: string };
};

export type StoredHandoffImpersonation = {
  id: string;
  tenant: { id: string; name: string; slug: string };
  membershipId: string;
  expiresAt: string;
  actorUser: { id: string; name: string; email: string };
};

type ImpersonationHandoff = {
  code: string;
  expiresAt: string;
  tenant: { id: string; name: string; slug: string };
};

type ExchangedImpersonationHandoff = LoginResponse & {
  impersonation: {
    id: string;
    expiresAt: string;
    actorUser: { id: string; name: string; email: string };
    tenant: { id: string; name: string; slug: string };
  };
};

export const platformApi = {
  capabilities: () => apiRequest<{ permissions: string[] }>("/platform/capabilities"),
  products: () => apiRequest<CatalogProduct[]>("/platform/products"),
  createProduct: (data: CatalogProductInput) =>
    apiRequest<CatalogProduct>("/platform/products", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateProduct: (id: string, data: CatalogProductInput) =>
    apiRequest<CatalogProduct>(`/platform/products/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  archiveProduct: (id: string) =>
    apiRequest<{ id: string; archived: true }>(`/platform/products/${id}`, { method: "DELETE" }),
  changeOwnPassword: (data: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) =>
    apiRequest<{ ok: true; sessionsRevoked: number }>("/platform/me/password", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  dashboard: () => apiRequest<PlatformDashboard>("/platform/dashboard"),
  health: () => apiRequest<PlatformHealth>("/platform/health"),
  rootTenant: () => apiRequest<PlatformRootTenantRegistry>("/platform/root-tenant"),
  updateRootTenant: (data: { tenantId: string; confirmRootTenantId: string }) =>
    apiRequest<PlatformRootTenantRegistry>("/platform/root-tenant", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  settings: () => apiRequest<PlatformSettings>("/platform/settings"),
  updateSettings: (data: PlatformSettings) =>
    apiRequest<PlatformSettings>("/platform/settings", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  clients: (params: ListParams & { status?: string; city?: string; state?: string } = {}) =>
    apiRequest<PaginatedResponse<PlatformClient>>(
      `/platform/customers/commercial-profiles${queryString(params)}`,
    ),
  subscriptionCustomerOptions: (params: { q?: string; page?: number; pageSize?: number } = {}) =>
    apiRequest<PaginatedResponse<PlatformRootCustomerOption>>(
      `/platform/customers/options${queryString(params)}`,
    ),
  deleteSubscription: (id: string) =>
    apiRequest<{ id: string; deleted: true }>(`/platform/subscriptions/${id}`, {
      method: "DELETE",
    }),
  createCustomerSubscription: (
    customerId: string,
    data: {
      responsibleName?: string;
      responsibleEmail?: string;
      requestId: string;
      planId: string;
      billingPeriod?: "MONTHLY" | "YEARLY";
      tenantSlug?: string;
      startsAt?: string;
      currentPeriodEnd?: string;
      indefinite?: boolean;
      monthlyValueCents?: number;
      discountCents?: number;
      notes?: string;
    },
  ) =>
    apiRequest<PlatformSubscription>(
      `/platform/customers/${encodeURIComponent(customerId)}/subscriptions`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  settingsLicenses: (params: ListParams = {}) =>
    apiRequest<
      PaginatedResponse<
        Pick<
          PlatformTenant,
          "id" | "name" | "slug" | "status" | "subscriptionStatus" | "connections"
        > & { plan: { name: string } | null }
      >
    >(`/platform/settings/licenses${queryString(params)}`),
  tenants: (
    params: ListParams & {
      status?: string;
      planId?: string;
      createdAt?: string;
      dateFrom?: string;
      dateTo?: string;
    } = {},
  ) => apiRequest<PaginatedResponse<PlatformTenant>>(`/platform/tenants${queryString(params)}`),
  tenant: (id: string) => apiRequest<PlatformTenantDetail>(`/platform/tenants/${id}`),
  tenantConfiguration: (id: string) =>
    apiRequest<PlatformTenantConfiguration>(`/platform/tenants/${id}/configuration`),
  updateTenantConfiguration: (
    id: string,
    data: {
      modules?: { chat?: boolean; campaigns?: boolean; tickets?: boolean; telemetry?: boolean };
      limits?: Record<string, number | null>;
    },
  ) =>
    apiRequest<PlatformTenantConfiguration>(`/platform/tenants/${id}/configuration`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  updateTenantAdministratorCredentials: (
    id: string,
    data: { responsibleName: string; responsibleEmail: string; newPassword?: string },
  ) =>
    apiRequest<{
      ok: true;
      responsibleName: string;
      responsibleEmail: string;
      credentialsUpdatedAt: string;
    }>(`/platform/tenants/${id}/administrator-credentials`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  createTenant: (data: {
    name: string;
    slug: string;
    timezone?: string;
    locale?: string;
    planId: string;
    initialStatus?: "TRIAL" | "ACTIVE";
    admin?: { email: string; name: string; password: string };
    responsibleName?: string;
    responsibleEmail?: string;
    responsiblePhone?: string;
    responsibleTitle?: string;
    notes?: string;
    maxUsers?: number;
    maxConnections?: number;
  }) =>
    apiRequest<PlatformTenantDetail>("/platform/tenants", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateTenant: (
    id: string,
    data: {
      name?: string;
      legalName?: string;
      displayName?: string;
      billingEmail?: string;
      technicalEmail?: string;
      responsibleName?: string;
      responsibleEmail?: string;
      responsiblePhone?: string;
      responsibleTitle?: string;
      notes?: string;
      maxUsers?: number;
      maxConnections?: number;
    },
  ) =>
    apiRequest<PlatformTenant>(`/platform/tenants/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  suspendTenant: (id: string, reason: string) =>
    apiRequest<PlatformTenant>(`/platform/tenants/${id}/suspend`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  reactivateTenant: (id: string, reason: string) =>
    apiRequest<PlatformTenant>(`/platform/tenants/${id}/reactivate`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  terminateTenant: (id: string, reason: string, confirmSlug: string) =>
    apiRequest<PlatformTenant>(`/platform/tenants/${id}/terminate`, {
      method: "POST",
      body: JSON.stringify({ reason, confirmSlug }),
    }),
  plans: (params: ListParams = {}) =>
    apiRequest<PaginatedResponse<PlatformPlan>>(`/platform/plans${queryString(params)}`),
  plan: (id: string) => apiRequest<PlatformPlan>(`/platform/plans/${id}`),
  createPlan: (data: {
    name: string;
    description?: string;
    status?: "ACTIVE" | "SUSPENDED" | "INACTIVE";
    billingPeriod?: "MONTHLY" | "YEARLY" | "MANUAL";
    priceCents?: number;
    composition?: PlatformPlanCompositionInput[];
    effectiveAt?: string;
    trialDays?: number;
    features: Record<string, boolean>;
    limits: Record<string, number>;
  }) => apiRequest<PlatformPlan>("/platform/plans", { method: "POST", body: JSON.stringify(data) }),
  updatePlan: (
    id: string,
    data: {
      name?: string;
      description?: string;
      status?: "ACTIVE" | "SUSPENDED" | "INACTIVE";
      trialDays?: number;
      billingPeriod?: "MONTHLY" | "YEARLY" | "MANUAL";
      priceCents?: number;
      composition?: PlatformPlanCompositionInput[];
      effectiveAt?: string;
      features?: Record<string, boolean>;
      limits?: Record<string, number>;
    },
  ) =>
    apiRequest<PlatformPlan>(`/platform/plans/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  archivePlan: (id: string) =>
    apiRequest<PlatformPlan>(`/platform/plans/${id}/archive`, { method: "POST" }),
  unarchivePlan: (id: string) =>
    apiRequest<PlatformPlan>(`/platform/plans/${id}/unarchive`, { method: "POST" }),
  deactivatePlan: (id: string) =>
    apiRequest<PlatformPlan>(`/platform/plans/${id}/deactivate`, { method: "POST" }),
  activatePlan: (id: string) =>
    apiRequest<PlatformPlan>(`/platform/plans/${id}/activate`, { method: "POST" }),
  deletePlan: (id: string) =>
    apiRequest<{ id: string; deleted: true }>(`/platform/plans/${id}`, { method: "DELETE" }),
  subscriptions: (params: ListParams & { tenantId?: string; planId?: string } = {}) =>
    apiRequest<PaginatedResponse<PlatformSubscription>>(
      `/platform/subscriptions${queryString(params)}`,
    ),
  subscription: (id: string) =>
    apiRequest<PlatformSubscriptionDetail>(`/platform/subscriptions/${id}`),
  createSubscription: (
    tenantId: string,
    data: {
      planId: string;
      currentPeriodEnd?: string;
      reason?: string;
      startsAt?: string;
      indefinite?: boolean;
      monthlyValueCents?: number;
      discountCents?: number;
      couponCode?: string;
      notes?: string;
    },
  ) =>
    apiRequest<PlatformSubscription>(`/platform/tenants/${tenantId}/subscriptions`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateSubscription: (
    id: string,
    data: {
      planId?: string;
      confirmContractChange?: boolean;
      status?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "EXPIRED";
      reason?: string;
      monthlyValueCents?: number;
      discountCents?: number;
      couponCode?: string;
      notes?: string;
    },
  ) =>
    apiRequest<PlatformSubscription>(`/platform/subscriptions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  generateSubscriptionFinance: (id: string) =>
    apiRequest<PlatformSubscription>(`/platform/subscriptions/${id}/generate-finance`, {
      method: "POST",
    }),
  activateSubscription: (id: string) =>
    apiRequest<PlatformSubscription>(`/platform/subscriptions/${id}/activate`, {
      method: "POST",
    }),
  suspendSubscription: (id: string, data: { reason: string }) =>
    apiRequest<PlatformSubscription>(`/platform/subscriptions/${id}/suspend`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  cancelSubscription: (id: string, data: { reason?: string; cancelAtPeriodEnd?: boolean } = {}) =>
    apiRequest<PlatformSubscription>(`/platform/subscriptions/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  invoices: (params: ListParams = {}) =>
    apiRequest<PaginatedResponse<PlatformInvoice>>(`/platform/invoices${queryString(params)}`),
  invoice: (id: string) => apiRequest<PlatformInvoice>(`/platform/invoices/${id}`),
  createInvoice: (data: {
    tenantId?: string;
    subscriptionId: string;
    currency?: string;
    subtotalCents: number;
    discountCents?: number;
    dueAt: string;
    referenceDate?: string;
    reference?: string;
    couponCode?: string;
    notes?: string;
    paidCents?: number;
    released?: boolean;
  }) =>
    apiRequest<PlatformInvoice>("/platform/invoices", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateInvoice: (
    id: string,
    data: {
      subtotalCents?: number;
      discountCents?: number;
      paidCents?: number;
      released?: boolean;
      dueAt?: string;
      referenceDate?: string;
      reference?: string;
      couponCode?: string;
      notes?: string;
    },
  ) =>
    apiRequest<PlatformInvoice>(`/platform/invoices/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteInvoice: (id: string) =>
    apiRequest<{ id: string; deleted: true }>(`/platform/invoices/${id}`, { method: "DELETE" }),
  updateInvoiceStatus: (
    id: string,
    status: "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE" | "RELEASED",
  ) =>
    apiRequest<PlatformInvoice>(`/platform/invoices/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  auditLogs: (params: ListParams = {}) =>
    apiRequest<PaginatedResponse<PlatformAuditLog>>(`/platform/audit-logs${queryString(params)}`),
  auditLog: (id: string) => apiRequest<PlatformAuditLog>(`/platform/audit-logs/${id}`),
  startImpersonation: (data: { tenantId: string; membershipId: string; reason: string }) =>
    guardIdentityResponse(() =>
      apiRequest<PlatformImpersonation>("/platform/impersonation/start", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    ),
  startImpersonationHandoff: (data: {
    tenantId: string;
    membershipId: string;
    reason: string;
    codeChallenge: string;
  }) =>
    apiRequest<ImpersonationHandoff>("/platform/impersonation/handoff", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  stopImpersonation: (id: string) =>
    apiRequest<{ id: string }>(`/platform/impersonation/${id}/stop`, { method: "POST" }),
  currentImpersonation: () =>
    apiRequest<PlatformImpersonation | null>("/platform/impersonation/current"),
};

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function createImpersonationHandoff(input: {
  tenantId: string;
  membershipId: string;
  reason: string;
}) {
  const assertOwner = captureIdentityCompletionGuard();
  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = bytesToBase64Url(verifierBytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  assertOwner();
  const codeChallenge = bytesToBase64Url(new Uint8Array(digest));
  const handoff = await platformApi.startImpersonationHandoff({ ...input, codeChallenge });
  assertOwner();
  const callbackOrigin =
    currentAppSurface() === "unified" && typeof window !== "undefined"
      ? window.location.origin
      : tenantAppOrigin();
  const callback = new URL("/impersonation/callback", callbackOrigin);
  callback.searchParams.set("code", handoff.code);
  callback.hash = new URLSearchParams({ verifier }).toString();
  return { url: callback.toString(), expiresAt: handoff.expiresAt };
}

export async function exchangeImpersonationHandoff(code: string, codeVerifier: string) {
  const assertAttempt = beginSessionAuthenticationAttempt();
  try {
    const response = await fetchTrixus("/auth/impersonation/exchange", {
      method: "POST",
      body: JSON.stringify({ code, codeVerifier }),
    });
    assertAttempt();
    if (!response.ok) throw await readError(response);
    const data = (await response.json()) as ExchangedImpersonationHandoff;
    assertAttempt();
    storeTrixusSession(data);
    const stored: StoredHandoffImpersonation = {
      id: data.impersonation.id,
      tenant: data.impersonation.tenant,
      membershipId: data.membership.id,
      expiresAt: data.impersonation.expiresAt,
      actorUser: data.impersonation.actorUser,
    };
    localStorage.setItem(HANDOFF_IMPERSONATION_KEY, JSON.stringify(stored));
    return { user: loginResponseToSessionUser(data), impersonation: stored };
  } catch (error) {
    assertAttempt();
    throw error;
  }
}

export function readStoredHandoffImpersonation(options: { includeExpired?: boolean } = {}) {
  try {
    const raw = localStorage.getItem(HANDOFF_IMPERSONATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredHandoffImpersonation;
    if (new Date(parsed.expiresAt).getTime() <= Date.now() && !options.includeExpired) {
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(HANDOFF_IMPERSONATION_KEY);
    return null;
  }
}

export async function stopHandoffImpersonation() {
  assertTabSessionStorage();
  const owner = centralRefreshOwner();
  const attempt = ++authenticationAttempt;
  const stored = readStoredHandoffImpersonation({ includeExpired: true });
  try {
    if (localStorage.getItem(ACCESS_KEY)) {
      await apiRequest<{ id: string }>("/auth/impersonation/stop", { method: "POST" });
    }
  } finally {
    if (attempt === authenticationAttempt && sameRefreshOwner(owner)) clearTrixusApiSession();
  }
  return stored;
}

export function activatePlatformImpersonation(data: PlatformImpersonation, actorUser: SessionUser) {
  assertTabSessionStorage();
  assertSessionResultOwner(data);
  assertSessionResultOwner(actorUser);
  const actorAccessToken = localStorage.getItem(ACCESS_KEY);
  const actorRefreshToken = localStorage.getItem(REFRESH_KEY);
  if (!actorAccessToken || !actorRefreshToken) {
    throw new TrixusApiError("Sessao de plataforma ausente.", 401, "PLATFORM_SESSION_MISSING");
  }
  const stored: StoredImpersonation = {
    id: data.id,
    tenant: data.tenant,
    membershipId: data.membership.id,
    expiresAt: data.expiresAt,
    actorAccessToken,
    actorRefreshToken,
    actorUser,
    actorTenant: JSON.parse(localStorage.getItem(TENANT_KEY) ?? "null") ?? undefined,
  };
  localStorage.setItem(IMPERSONATION_KEY, JSON.stringify(stored));
  storeTrixusSession(data.tokens);
  return loginResponseToSessionUser(data.tokens);
}

export function readStoredPlatformImpersonation(options: { includeExpired?: boolean } = {}) {
  try {
    const raw = localStorage.getItem(IMPERSONATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredImpersonation;
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      if (options.includeExpired) return parsed;
      restorePlatformTokens(parsed);
      localStorage.removeItem(IMPERSONATION_KEY);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(IMPERSONATION_KEY);
    return null;
  }
}

export async function stopStoredPlatformImpersonation() {
  assertTabSessionStorage();
  const stored = readStoredPlatformImpersonation({ includeExpired: true });
  if (!stored) return null;
  restorePlatformTokens(stored);
  const owner = centralRefreshOwner(),
    attempt = authenticationAttempt;
  try {
    await platformApi.stopImpersonation(stored.id);
  } finally {
    if (attempt === authenticationAttempt && sameRefreshOwner(owner))
      localStorage.removeItem(IMPERSONATION_KEY);
  }
  if (attempt !== authenticationAttempt || !sameRefreshOwner(owner))
    throw new DOMException(undefined, "AbortError");
  return rememberSessionResult(stored.actorUser);
}

export function clearTrixusApiSession() {
  invalidateCentralRefresh();
  clearUnifiedSessionRuntime();
  sessionAlreadyCleared = true;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(TENANT_KEY);
  localStorage.removeItem(IMPERSONATION_KEY);
  localStorage.removeItem(HANDOFF_IMPERSONATION_KEY);
  adoptLocalSessionStorage();
}

export async function logoutFromTrixusApi() {
  assertTabSessionStorage();
  const attempt = ++authenticationAttempt;
  let owner = centralRefreshOwner();
  const handoffImpersonation = readStoredHandoffImpersonation({ includeExpired: true });
  const storedImpersonation = readStoredPlatformImpersonation({ includeExpired: true });
  try {
    if (handoffImpersonation) {
      try {
        await fetchTrixus("/auth/impersonation/stop", { method: "POST" }, true);
      } catch {
        // A sessão temporária pode já ter expirado; o logout local ainda deve prosseguir.
      }
      return;
    } else if (storedImpersonation) {
      restorePlatformTokens(storedImpersonation);
      owner = centralRefreshOwner();
      try {
        await platformApi.stopImpersonation(storedImpersonation.id);
      } catch {
        // Local logout must still clear tokens even if the server-side stop was already applied.
      }
    }
    await fetchTrixus("/auth/logout", { method: "POST" }, true, "central");
  } finally {
    if (attempt === authenticationAttempt && sameRefreshOwner(owner)) clearTrixusApiSession();
  }
}

async function readError(response: Response) {
  try {
    const data = (await response.json()) as {
      requestId?: string;
      code?: string;
      message?: string | string[];
      error?: string;
      details?: unknown;
    };
    const candidate = Array.isArray(data.message) ? data.message.join(", ") : data.message;
    const message =
      trixusMessageFromCode(data.code) ||
      (isHelpfulApiMessage(candidate) && candidate) ||
      apiMessageFromStatus(response.status, data.code);
    return new TrixusApiError(
      message,
      response.status,
      data.code,
      data.details,
      data.requestId ?? response.headers.get("x-request-id") ?? undefined,
    );
  } catch {
    return new TrixusApiError(
      apiMessageFromStatus(response.status),
      response.status,
      undefined,
      undefined,
      response.headers.get("x-request-id") ?? undefined,
    );
  }
}

export function apiErrorMessageWithRequestId(error: unknown) {
  const message = error instanceof Error ? error.message : "Não foi possível concluir a ação.";
  return error instanceof TrixusApiError && error.requestId
    ? `${message} (requestId: ${error.requestId})`
    : message;
}

async function authErrorFromResponse(
  response: Response,
  context: "credentials" | "session" | "invitation" = "credentials",
) {
  let data: { code?: string; message?: string | string[] } = {};
  try {
    const parsed = await response.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
  } catch {
    /* Status still identifies the failure. */
  }
  const candidate = Array.isArray(data.message) ? data.message.join(", ") : data.message;
  const expired = response.status === 401 && context !== "credentials";
  const code = expired
    ? context === "invitation"
      ? "INVITATION_INVALID"
      : "AUTH_SESSION_EXPIRED"
    : (data.code ?? (response.status === 401 ? "INVALID_CREDENTIALS" : undefined));
  const message = expired
    ? context === "invitation"
      ? "Este convite é inválido ou expirou. Solicite um novo convite."
      : "Sua solicitação de acesso expirou. Inicie novamente."
    : (authMessageFromStatus(response.status, data.code) ??
      (isHelpfulApiMessage(candidate) ? candidate : null) ??
      "Não foi possível concluir a autenticação. Tente novamente em alguns instantes.");
  return new TrixusApiError(message, response.status, code);
}

function trixusMessageFromCode(code?: string) {
  if (code === "PRODUCT_CONNECTION_ACCESS_REQUIRED")
    return "Esta instância não está vinculada ao produto Chat da assinatura. Verifique a licença e os vínculos da instância.";
  if (code === "PRODUCT_CONNECTION_NOT_LICENSED")
    return "A assinatura atual não possui licença de Chat para esta instância.";
  if (code === "PRODUCT_CONNECTION_LIMIT_REACHED")
    return "O limite de instâncias do produto Chat foi atingido. Revise a licença da assinatura.";
  if (code === "CONTACT_CUSTOM_FIELD_ALREADY_EXISTS") {
    return "Já existe um campo com este nome. Informe um nome diferente.";
  }
  if (code === "PLAN_LIMIT_USERS_REACHED") {
    return "Número máximo de atendentes atingido";
  }
  if (code === "PLAN_LIMIT_CONNECTIONS_REACHED") {
    return "Número máximo de conexões atingidas";
  }
  if (code === "PLAN_FEATURE_NOT_AVAILABLE") {
    return "Recurso não disponível para o plano atual.";
  }
  return null;
}

function authMessageFromStatus(status: number, code?: string) {
  if (status === 401) return "E-mail ou senha inválidos.";
  if (status === 403) {
    if (code === "PASSWORD_CONFIRMATION_MISMATCH") {
      return "A confirmação da nova senha não confere.";
    }
    if (code === "PASSWORD_TOO_LONG") {
      return "A nova senha deve possuir no máximo 72 bytes.";
    }
    if (code === "TEMPORARY_PASSWORD_REUSE" || code === "PASSWORD_REUSE") {
      return "A nova senha deve ser diferente da senha temporária.";
    }
    if (code === "USER_WITHOUT_ACTIVE_MEMBERSHIP") {
      return "Seu usuário não possui acesso a nenhuma organização ativa.";
    }
    if (code === "TENANT_INACTIVE") return "A organização vinculada ao usuário está inativa.";
    return "Seu usuário não possui permissão para acessar este ambiente.";
  }
  if (status === 429) return "Muitas tentativas de acesso. Aguarde e tente novamente.";
  if (status >= 500)
    return "Não foi possível concluir a autenticação. Tente novamente em alguns instantes.";
  return null;
}

function apiMessageFromStatus(status: number, code?: string) {
  if (status === 0 || code === "NETWORK_ERROR") {
    return "Não foi possível conectar ao sistema. Verifique sua internet e tente novamente.";
  }
  if (status === 400 || status === 422) {
    return "Não foi possível concluir a ação. Revise os dados informados e tente novamente.";
  }
  if (status === 401) return "Sua sessão expirou. Entre novamente para continuar.";
  if (status === 403) return "Você não possui permissão para realizar esta ação.";
  if (status === 404) return "O registro não foi encontrado ou não está mais disponível.";
  if (status === 409) return "Já existe um registro com essas informações.";
  if (status === 413) return "O arquivo ou conteúdo enviado é maior do que o permitido.";
  if (status === 429)
    return "Muitas solicitações em pouco tempo. Aguarde alguns instantes e tente novamente.";
  if (status === 502 || status === 503 || status === 504) {
    return "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.";
  }
  if (status >= 500)
    return "Não foi possível concluir a ação agora. Tente novamente em alguns instantes.";
  return "Não foi possível concluir a solicitação. Tente novamente.";
}

function isHelpfulApiMessage(message: unknown): message is string {
  if (typeof message !== "string" || !message.trim()) return false;
  return !/(internal( server)? error|erro interno|unexpected error|unknown error|prisma|stack trace)/i.test(
    message,
  );
}

async function refreshAccessToken() {
  return (await refreshCentralToken()).refreshed;
}

async function refreshCentralToken() {
  const owner = centralRefreshOwner();
  if (refreshPromise && sameRefreshOwner(refreshPromise.owner, owner))
    return refreshPromise.promise;
  const pending = { owner, promise: Promise.resolve({ refreshed: false, owner }) };
  pending.promise = refreshAccessTokenOnce(owner).finally(() => {
    if (refreshPromise === pending) refreshPromise = null;
  });
  refreshPromise = pending;
  return pending.promise;
}

async function refreshAccessTokenOnce(owner: CentralRefreshOwner): Promise<CentralRefreshResult> {
  const rejected = { refreshed: false, owner };
  const refreshToken = owner.refreshToken;
  if (!refreshToken) return rejected;
  try {
    const response = await fetchTrixus("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
    });
    if (!sameRefreshOwner(owner)) return rejected;
    if (!response.ok) {
      clearTrixusApiSession();
      return { refreshed: false, owner: centralRefreshOwner() };
    }
    const data = (await response.json()) as { accessToken: string };
    if (!sameRefreshOwner(owner)) return rejected;
    localStorage.setItem(ACCESS_KEY, data.accessToken);
    sessionAlreadyCleared = false;
    return { refreshed: true, owner };
  } catch {
    return rejected;
  }
}

function storeTrixusSession(data: LoginResponse) {
  invalidateCentralRefresh();
  clearUnifiedSessionRuntime();
  sessionAlreadyCleared = false;
  localStorage.setItem(ACCESS_KEY, data.accessToken);
  localStorage.setItem(REFRESH_KEY, data.refreshToken);
  localStorage.setItem(TENANT_KEY, JSON.stringify(data.tenant));
  adoptLocalSessionStorage();
}

function restorePlatformTokens(stored: StoredImpersonation) {
  invalidateCentralRefresh();
  localStorage.setItem(ACCESS_KEY, stored.actorAccessToken);
  localStorage.setItem(REFRESH_KEY, stored.actorRefreshToken);
  localStorage.setItem(
    TENANT_KEY,
    JSON.stringify(
      stored.actorTenant ?? { id: "platform", slug: "platform", name: "Trixus Platform" },
    ),
  );
  adoptLocalSessionStorage();
}

function rememberSessionResult<T extends SessionUser>(user: T): T {
  const owner = centralRefreshOwner(),
    attempt = authenticationAttempt;
  return recordSessionResultOwner(
    user,
    () => attempt === authenticationAttempt && sameRefreshOwner(owner),
  );
}

function loginResponseToSessionUser(data: LoginResponse): SessionUser {
  const role = roleMap[data.user.roleKey] ?? "operator";
  return rememberSessionResult({
    id: data.user.id,
    roleId: data.user.roleId,
    nome: data.user.name,
    email: data.user.email,
    role,
    roleKey: data.user.roleKey,
    empresaId: data.tenant.id,
    empresaNome: data.tenant.name,
    lastAccessAt: data.membership.lastAccessAt ?? null,
    avatarUrl: data.user.avatarUrl ?? undefined,
    keepSidebarCollapsed: data.user.keepSidebarCollapsed ?? false,
    chatBubbleColor: data.user.chatBubbleColor ?? undefined,
    chatBubbleTextColor: data.user.chatBubbleTextColor ?? undefined,
    customerBubbleColor: data.user.customerBubbleColor ?? undefined,
    customerBubbleTextColor: data.user.customerBubbleTextColor ?? undefined,
    chatBackgroundColor: data.user.chatBackgroundColor ?? undefined,
    chatBackgroundMode: data.user.chatBackgroundMode ?? "IMAGE",
    portalAccessId: data.portalAccess?.id,
    portalAccessProfile: data.portalAccess?.accessProfile,
    permissions: effectiveSessionPermissions(role, data.permissions),
  });
}

function canRefresh(path: string) {
  return !(
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/refresh") ||
    path.startsWith("/auth/logout") ||
    path.startsWith("/health")
  );
}

function queryString(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") search.set(key, String(value));
  });
  const serialized = search.toString();
  return serialized ? `?${serialized}` : "";
}

export const schedulesApi = {
  list: (params: { conversationId?: string; origin?: "CHAT" | "SCHEDULES" } = {}) =>
    apiRequest<ApiSchedule[]>(`/schedules${queryString(params)}`),
  save: (data: ApiSchedule) =>
    apiRequest<ApiSchedule>("/schedules", {
      method: "POST",
      body: JSON.stringify(scheduleWritePayload(data)),
    }),
  deletionImpact: (id: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionImpactPreview>(`/schedules/${id}/deletion-impact`, { signal }),
  remove: (id: string, snapshotToken: string, signal?: AbortSignal) =>
    apiRequest<ApiDeletionConfirmationResult>(`/schedules/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ snapshotToken }),
      signal,
    }),
};

configureUnifiedSessionTransport({
  centralRequest: centralApiRequest,
  apiBaseUrl: trixusApiBaseUrl,
  fetch: (...args) => fetch(...args),
  logoutPlatform: logoutFromTrixusApi,
});

/** External tab boundary: discard old work/cache without deleting the newly selected credentials. */
export function invalidateExternalTrixusSession() {
  authenticationAttempt += 1;
  invalidateCentralRefresh();
  clearUnifiedSessionRuntime();
}

function captureIdentityCompletionGuard() {
  assertTabSessionStorage();
  const owner = centralRefreshOwner(),
    attempt = authenticationAttempt;
  const assertContext = captureUnifiedSessionRequestGuard();
  return () => {
    assertTabSessionStorage();
    assertContext();
    if (!sameRefreshOwner(owner) || attempt !== authenticationAttempt)
      throw new DOMException(undefined, "AbortError");
  };
}
async function guardIdentityResponse<T extends object>(work: () => Promise<T>): Promise<T> {
  const assertOwner = captureIdentityCompletionGuard();
  try {
    const result = await work();
    assertOwner();
    return recordSessionResultOwner(result, () => {
      assertOwner();
      return true;
    });
  } catch (error) {
    assertOwner();
    throw error;
  }
}

/** Authenticated download retaining the active tenant/session owner. */
export function downloadFinancialAttachment(entryId: string, attachmentId: string) {
  return contextualResponse(
    `/platform/financial-ledger/entries/${encodeURIComponent(entryId)}/attachments/${encodeURIComponent(attachmentId)}`,
    {},
    (response) => response.blob(),
  );
}

export const passwordRecoveryApi = {
  request: (email: string) =>
    apiRequest<{ ok: boolean }>("/auth/password/forgot", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  reset: (token: string, password: string) =>
    apiRequest<{ ok: boolean }>("/auth/password/reset", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    }),
};

export type HistoryContentSelection = { media: boolean; texts: boolean };
export type HistoryRetentionConfiguration = HistoryContentSelection & {
  enabled: boolean;
  days: number;
  revision: number;
};
export const historyRetentionApi = {
  get: () => apiRequest<HistoryRetentionConfiguration>("/chat/history-retention"),
  save: (configuration: HistoryRetentionConfiguration) =>
    apiRequest<HistoryRetentionConfiguration>("/chat/history-retention", {
      method: "PATCH",
      body: JSON.stringify(configuration),
    }),
  preview: (days: number, selection: HistoryContentSelection) =>
    apiRequest<{ count: number; cutoff: string }>("/chat/history-retention/preview", {
      method: "POST",
      body: JSON.stringify({ days, ...selection }),
    }),
  clean: (
    days: number,
    cutoff: string,
    cursor: string | undefined,
    selection: HistoryContentSelection,
  ) =>
    apiRequest<{ deleted: number; preserved: number; hasMore: boolean; cursor?: string }>(
      "/chat/history-retention/clean",
      {
        method: "POST",
        body: JSON.stringify({ days, cutoff, cursor, ...selection, confirmed: true }),
      },
    ),
};

export type ApiAudioTranscription = {
  status: "processing" | "ready" | "failed";
  content: string | null;
  error: string | null;
};
export const audioTranscriptionApi = {
  status: (conversationId: string, messageId: string) =>
    apiRequest<ApiAudioTranscription | null>(
      `/conversations/${conversationId}/messages/${messageId}/transcription`,
    ),
  start: (conversationId: string, messageId: string) =>
    apiRequest<ApiAudioTranscription | null>(
      `/conversations/${conversationId}/messages/${messageId}/transcription`,
      { method: "POST" },
    ),
};
