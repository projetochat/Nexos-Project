import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import {
  type ContactCustomField,
  type ContactTextVariant,
  type ContactNumberSymbol,
  type ContactDateVariant,
  type ContactListVariant,
  type ContactFieldConfig,
  normalizeCustomFieldValues,
  parseContactFieldConfig,
  contactDateVariant,
  parseDateDraft,
} from "@/modules/directory/contact-field-values";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { ContactRoutingEditor } from "./contact-routing-editor";
import type { ApiContactRoutingDraft } from "@/lib/trixus-api";
import { RecordAuditFooter as EntityFormLog } from "@/components/trixus-library";
import { RecordStatusFilter } from "@/components/record-status-filter";
import { type RecordStatusFilterValue } from "@/lib/record-status-filter";
import { contactListingFilters } from "@/lib/chat-filter-configuration";
import { loadPlatformPages } from "@/lib/load-platform-pages";

import { sortTableRecords } from "@/components/trixus-library/column-sort-state";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { ConfirmationWarning } from "@/components/trixus-library/confirmation-warning";
import { RecordCard, RecordCardSection } from "@/components/trixus-library";
import { ReadonlySection } from "@/components/trixus-library";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { useChatFilterConfiguration } from "@/hooks/use-chat-filter-configuration";
import { useConfiguredContactFilters } from "@/hooks/use-configured-contact-filters";
import { ContactListFilter } from "@/components/chat-contact-list-filter";
import { recordCountLabel } from "@/lib/record-count-label";
import { registrationSaveLabel } from "@/lib/registration-button";
import { GridPaginationFooter } from "@/components/trixus-library";
import {
  contactPayload,
  formatPhoneForSubmit,
  normalizeBrazilMobileDigits,
} from "@/lib/contact-payload";
import { displayDateTime } from "@/lib/format";
import { agendaCapacityMessage, agendaImportFeedback } from "@/lib/agenda-import-feedback";
import { customFieldFormat, formatCustomField, customFieldError } from "@/lib/custom-field-formats";
import { InfoTooltip } from "@/components/info-tooltip";
import { CityAutocomplete } from "@/components/international-location-fields";
import {
  ActiveConversationOrchestrator,
  type ActiveConversationRequest,
} from "@/components/active-conversation-orchestrator";
import { canStartActiveConversation } from "@/lib/active-conversation-permissions";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import {
  AsYouType,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/min";
import * as XLSX from "xlsx";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlertCircle,
  Building2,
  Bold,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  Mail,
  Expand,
  FilterX,
  FileSpreadsheet,
  FileUp,
  Italic,
  Link2,
  List,
  LayoutGrid,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  MessageSquarePlus,
  Network,
  Plug,
  Pencil,
  Phone,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Strikethrough,
  Tag,
  Trash2,
  Type,
  Underline,
  Undo2,
  UserRound,
  Redo2,
  X,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import { Modal, ConfirmDialog } from "@/components/trixus-library";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useDisclosure } from "@/hooks/use-disclosure";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  InstanceFilterSelect,
  SearchInput,
  SectionHeader,
  Select,
  Textarea,
} from "@/components/trixus-library";
import { isValidEmail, maskBrazilPhone, onlyDigits } from "@/lib/input-masks";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { sortByOptionLabel } from "@/lib/sort-options";
import {
  CONTACT_GRID_NATIVE_COLUMNS,
  DEFAULT_CONTACT_GRID_COLUMNS,
  isEligibleContactGridCustomField,
  sanitizeContactGridColumns,
  type ContactGridColumnKey,
} from "@/lib/contact-grid-preferences";
import {
  crmApi,
  locationApi,
  type ApiAgendaImportContact,
  type ApiAgendaImportIgnoredContact,
  type ApiContact,
  type ApiContactCatalog,
  type ApiContactCustomField,
  type ApiContactInstanceOption,
  type ApiCustomer,
  type ApiCustomerDepartment,
  type ApiTag,
} from "@/lib/trixus-api";

const OfficialTagForm = React.lazy(() =>
  import("./tags").then((module) => ({ default: module.EtiquetaForm })),
);

const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 500, 1000, 5000] as const;
const CUSTOMER_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
const DEFAULT_CUSTOMER_PAGE_SIZE = 10;
const FAVORITE_COUNTRY_CODES_KEY = "trixus.favorite-country-codes";
const EMPTY_FILTER_VALUE = "__empty__";
type ContactViewMode = "list" | "cards";
type ContactFiltersMemory = {
  status: RecordStatusFilterValue;
  query: string;
  instance: string;
  department: string;
  customer: string;
  tag: string;
  pageSize: number;
};

function defaultContactFiltersMemory(): ContactFiltersMemory {
  return {
    status: "all",
    query: "",
    instance: "",
    department: "",
    customer: "",
    tag: "",
    pageSize: DEFAULT_PAGE_SIZE,
  };
}

function loadContactFiltersMemory(storageKey: string): ContactFiltersMemory {
  const fallback = defaultContactFiltersMemory();
  if (typeof window === "undefined") return fallback;

  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return fallback;
    const filters = parsed as Record<string, unknown>;
    const pageSize = Number(filters.pageSize);
    return {
      status: filters.status === "active" || filters.status === "inactive" ? filters.status : "all",
      query: typeof filters.query === "string" ? filters.query : fallback.query,
      instance: typeof filters.instance === "string" ? filters.instance : fallback.instance,
      department: typeof filters.department === "string" ? filters.department : fallback.department,
      customer: typeof filters.customer === "string" ? filters.customer : fallback.customer,
      tag: typeof filters.tag === "string" ? filters.tag : fallback.tag,
      pageSize: PAGE_SIZE_OPTIONS.includes(pageSize as (typeof PAGE_SIZE_OPTIONS)[number])
        ? pageSize
        : fallback.pageSize,
    };
  } catch {
    return fallback;
  }
}

const COUNTRY_CODES = [
  { id: "br", code: "55", country: "Brasil", flag: "🇧🇷" },
  { id: "us", code: "1", country: "Estados Unidos", flag: "🇺🇸" },
  { id: "pt", code: "351", country: "Portugal", flag: "🇵🇹" },
  { id: "ar", code: "54", country: "Argentina", flag: "🇦🇷" },
  { id: "cl", code: "56", country: "Chile", flag: "🇨🇱" },
  { id: "co", code: "57", country: "Colômbia", flag: "🇨🇴" },
  { id: "mx", code: "52", country: "México", flag: "🇲🇽" },
  { id: "es", code: "34", country: "Espanha", flag: "🇪🇸" },
  { id: "af", code: "93", country: "Afeganistão", flag: "🇦🇫" },
  { id: "za", code: "27", country: "África do Sul", flag: "🇿🇦" },
  { id: "al", code: "355", country: "Albânia", flag: "🇦🇱" },
  { id: "de", code: "49", country: "Alemanha", flag: "🇩🇪" },
  { id: "ad", code: "376", country: "Andorra", flag: "🇦🇩" },
  { id: "ao", code: "244", country: "Angola", flag: "🇦🇴" },
  { id: "ai", code: "1264", country: "Anguilla", flag: "🇦🇮" },
  { id: "ag", code: "1268", country: "Antígua e Barbuda", flag: "🇦🇬" },
  { id: "sa", code: "966", country: "Arábia Saudita", flag: "🇸🇦" },
  { id: "dz", code: "213", country: "Argélia", flag: "🇩🇿" },
  { id: "am", code: "374", country: "Armênia", flag: "🇦🇲" },
  { id: "aw", code: "297", country: "Aruba", flag: "🇦🇼" },
  { id: "au", code: "61", country: "Austrália", flag: "🇦🇺" },
  { id: "at", code: "43", country: "Áustria", flag: "🇦🇹" },
  { id: "az", code: "994", country: "Azerbaijão", flag: "🇦🇿" },
  { id: "bs", code: "1242", country: "Bahamas", flag: "🇧🇸" },
  { id: "bh", code: "973", country: "Bahrein", flag: "🇧🇭" },
  { id: "bd", code: "880", country: "Bangladesh", flag: "🇧🇩" },
  { id: "bb", code: "1246", country: "Barbados", flag: "🇧🇧" },
  { id: "be", code: "32", country: "Bélgica", flag: "🇧🇪" },
  { id: "bz", code: "501", country: "Belize", flag: "🇧🇿" },
  { id: "bj", code: "229", country: "Benin", flag: "🇧🇯" },
  { id: "bm", code: "1441", country: "Bermudas", flag: "🇧🇲" },
  { id: "by", code: "375", country: "Bielorrússia", flag: "🇧🇾" },
  { id: "bo", code: "591", country: "Bolívia", flag: "🇧🇴" },
  { id: "ba", code: "387", country: "Bósnia e Herzegovina", flag: "🇧🇦" },
  { id: "bw", code: "267", country: "Botswana", flag: "🇧🇼" },
  { id: "bn", code: "673", country: "Brunei", flag: "🇧🇳" },
  { id: "bg", code: "359", country: "Bulgária", flag: "🇧🇬" },
  { id: "bf", code: "226", country: "Burkina Faso", flag: "🇧🇫" },
  { id: "bi", code: "257", country: "Burundi", flag: "🇧🇮" },
  { id: "bt", code: "975", country: "Butão", flag: "🇧🇹" },
  { id: "cv", code: "238", country: "Cabo Verde", flag: "🇨🇻" },
  { id: "cm", code: "237", country: "Camarões", flag: "🇨🇲" },
  { id: "kh", code: "855", country: "Camboja", flag: "🇰🇭" },
  { id: "ca", code: "1", country: "Canadá", flag: "🇨🇦" },
  { id: "qa", code: "974", country: "Catar", flag: "🇶🇦" },
  { id: "kz", code: "7", country: "Cazaquistão", flag: "🇰🇿" },
  { id: "td", code: "235", country: "Chade", flag: "🇹🇩" },
  { id: "cn", code: "86", country: "China", flag: "🇨🇳" },
  { id: "cy", code: "357", country: "Chipre", flag: "🇨🇾" },
  { id: "sg", code: "65", country: "Cingapura", flag: "🇸🇬" },
  { id: "cg", code: "242", country: "Congo", flag: "🇨🇬" },
  { id: "cd", code: "243", country: "Congo, Rep. Democrática", flag: "🇨🇩" },
  { id: "kr", code: "82", country: "Coreia do Sul", flag: "🇰🇷" },
  { id: "ci", code: "225", country: "Costa do Marfim", flag: "🇨🇮" },
  { id: "cr", code: "506", country: "Costa Rica", flag: "🇨🇷" },
  { id: "hr", code: "385", country: "Croácia", flag: "🇭🇷" },
  { id: "cu", code: "53", country: "Cuba", flag: "🇨🇺" },
  { id: "dk", code: "45", country: "Dinamarca", flag: "🇩🇰" },
  { id: "dj", code: "253", country: "Djibuti", flag: "🇩🇯" },
  { id: "dm", code: "1767", country: "Dominica", flag: "🇩🇲" },
  { id: "eg", code: "20", country: "Egito", flag: "🇪🇬" },
  { id: "sv", code: "503", country: "El Salvador", flag: "🇸🇻" },
  { id: "ae", code: "971", country: "Emirados Árabes Unidos", flag: "🇦🇪" },
  { id: "ec", code: "593", country: "Equador", flag: "🇪🇨" },
  { id: "sk", code: "421", country: "Eslováquia", flag: "🇸🇰" },
  { id: "si", code: "386", country: "Eslovênia", flag: "🇸🇮" },
  { id: "ee", code: "372", country: "Estônia", flag: "🇪🇪" },
  { id: "et", code: "251", country: "Etiópia", flag: "🇪🇹" },
  { id: "fj", code: "679", country: "Fiji", flag: "🇫🇯" },
  { id: "ph", code: "63", country: "Filipinas", flag: "🇵🇭" },
  { id: "fi", code: "358", country: "Finlândia", flag: "🇫🇮" },
  { id: "fr", code: "33", country: "França", flag: "🇫🇷" },
  { id: "ga", code: "241", country: "Gabão", flag: "🇬🇦" },
  { id: "gm", code: "220", country: "Gâmbia", flag: "🇬🇲" },
  { id: "gh", code: "233", country: "Gana", flag: "🇬🇭" },
  { id: "ge", code: "995", country: "Geórgia", flag: "🇬🇪" },
  { id: "gi", code: "350", country: "Gibraltar", flag: "🇬🇮" },
  { id: "gr", code: "30", country: "Grécia", flag: "🇬🇷" },
  { id: "gd", code: "1473", country: "Granada", flag: "🇬🇩" },
  { id: "gt", code: "502", country: "Guatemala", flag: "🇬🇹" },
  { id: "gy", code: "592", country: "Guiana", flag: "🇬🇾" },
  { id: "gn", code: "224", country: "Guiné", flag: "🇬🇳" },
  { id: "gq", code: "240", country: "Guiné Equatorial", flag: "🇬🇶" },
  { id: "gw", code: "245", country: "Guiné-Bissau", flag: "🇬🇼" },
  { id: "ht", code: "509", country: "Haiti", flag: "🇭🇹" },
  { id: "hn", code: "504", country: "Honduras", flag: "🇭🇳" },
  { id: "hk", code: "852", country: "Hong Kong", flag: "🇭🇰" },
  { id: "hu", code: "36", country: "Hungria", flag: "🇭🇺" },
  { id: "ye", code: "967", country: "Iêmen", flag: "🇾🇪" },
  { id: "in", code: "91", country: "Índia", flag: "🇮🇳" },
  { id: "id", code: "62", country: "Indonésia", flag: "🇮🇩" },
  { id: "iq", code: "964", country: "Iraque", flag: "🇮🇶" },
  { id: "ie", code: "353", country: "Irlanda", flag: "🇮🇪" },
  { id: "ir", code: "98", country: "Irã", flag: "🇮🇷" },
  { id: "is", code: "354", country: "Islândia", flag: "🇮🇸" },
  { id: "il", code: "972", country: "Israel", flag: "🇮🇱" },
  { id: "it", code: "39", country: "Itália", flag: "🇮🇹" },
  { id: "jm", code: "1876", country: "Jamaica", flag: "🇯🇲" },
  { id: "jp", code: "81", country: "Japão", flag: "🇯🇵" },
  { id: "jo", code: "962", country: "Jordânia", flag: "🇯🇴" },
  { id: "kw", code: "965", country: "Kuwait", flag: "🇰🇼" },
  { id: "la", code: "856", country: "Laos", flag: "🇱🇦" },
  { id: "ls", code: "266", country: "Lesoto", flag: "🇱🇸" },
  { id: "lv", code: "371", country: "Letônia", flag: "🇱🇻" },
  { id: "lb", code: "961", country: "Líbano", flag: "🇱🇧" },
  { id: "lr", code: "231", country: "Libéria", flag: "🇱🇷" },
  { id: "ly", code: "218", country: "Líbia", flag: "🇱🇾" },
  { id: "li", code: "423", country: "Liechtenstein", flag: "🇱🇮" },
  { id: "lt", code: "370", country: "Lituânia", flag: "🇱🇹" },
  { id: "lu", code: "352", country: "Luxemburgo", flag: "🇱🇺" },
  { id: "mo", code: "853", country: "Macau", flag: "🇲🇴" },
  { id: "mk", code: "389", country: "Macedônia do Norte", flag: "🇲🇰" },
  { id: "mg", code: "261", country: "Madagascar", flag: "🇲🇬" },
  { id: "my", code: "60", country: "Malásia", flag: "🇲🇾" },
  { id: "mw", code: "265", country: "Malawi", flag: "🇲🇼" },
  { id: "mv", code: "960", country: "Maldivas", flag: "🇲🇻" },
  { id: "ml", code: "223", country: "Mali", flag: "🇲🇱" },
  { id: "mt", code: "356", country: "Malta", flag: "🇲🇹" },
  { id: "ma", code: "212", country: "Marrocos", flag: "🇲🇦" },
  { id: "mu", code: "230", country: "Maurício", flag: "🇲🇺" },
  { id: "mr", code: "222", country: "Mauritânia", flag: "🇲🇷" },
  { id: "md", code: "373", country: "Moldávia", flag: "🇲🇩" },
  { id: "mc", code: "377", country: "Mônaco", flag: "🇲🇨" },
  { id: "mn", code: "976", country: "Mongólia", flag: "🇲🇳" },
  { id: "me", code: "382", country: "Montenegro", flag: "🇲🇪" },
  { id: "mz", code: "258", country: "Moçambique", flag: "🇲🇿" },
  { id: "mm", code: "95", country: "Myanmar", flag: "🇲🇲" },
  { id: "na", code: "264", country: "Namíbia", flag: "🇳🇦" },
  { id: "np", code: "977", country: "Nepal", flag: "🇳🇵" },
  { id: "ni", code: "505", country: "Nicarágua", flag: "🇳🇮" },
  { id: "ne", code: "227", country: "Níger", flag: "🇳🇪" },
  { id: "ng", code: "234", country: "Nigéria", flag: "🇳🇬" },
  { id: "no", code: "47", country: "Noruega", flag: "🇳🇴" },
  { id: "nz", code: "64", country: "Nova Zelândia", flag: "🇳🇿" },
  { id: "om", code: "968", country: "Omã", flag: "🇴🇲" },
  { id: "nl", code: "31", country: "Países Baixos", flag: "🇳🇱" },
  { id: "pw", code: "680", country: "Palau", flag: "🇵🇼" },
  { id: "pa", code: "507", country: "Panamá", flag: "🇵🇦" },
  { id: "pg", code: "675", country: "Papua-Nova Guiné", flag: "🇵🇬" },
  { id: "pk", code: "92", country: "Paquistão", flag: "🇵🇰" },
  { id: "py", code: "595", country: "Paraguai", flag: "🇵🇾" },
  { id: "pe", code: "51", country: "Peru", flag: "🇵🇪" },
  { id: "pl", code: "48", country: "Polônia", flag: "🇵🇱" },
  { id: "pr", code: "1787", country: "Porto Rico", flag: "🇵🇷" },
  { id: "ke", code: "254", country: "Quênia", flag: "🇰🇪" },
  { id: "kg", code: "996", country: "Quirguistão", flag: "🇰🇬" },
  { id: "gb", code: "44", country: "Reino Unido", flag: "🇬🇧" },
  { id: "cf", code: "236", country: "República Centro-Africana", flag: "🇨🇫" },
  { id: "cz", code: "420", country: "República Tcheca", flag: "🇨🇿" },
  { id: "do", code: "1809", country: "República Dominicana", flag: "🇩🇴" },
  { id: "ro", code: "40", country: "Romênia", flag: "🇷🇴" },
  { id: "rw", code: "250", country: "Ruanda", flag: "🇷🇼" },
  { id: "ru", code: "7", country: "Rússia", flag: "🇷🇺" },
  { id: "ws", code: "685", country: "Samoa", flag: "🇼🇸" },
  { id: "sm", code: "378", country: "San Marino", flag: "🇸🇲" },
  { id: "lc", code: "1758", country: "Santa Lúcia", flag: "🇱🇨" },
  { id: "sn", code: "221", country: "Senegal", flag: "🇸🇳" },
  { id: "rs", code: "381", country: "Sérvia", flag: "🇷🇸" },
  { id: "sc", code: "248", country: "Seychelles", flag: "🇸🇨" },
  { id: "sl", code: "232", country: "Serra Leoa", flag: "🇸🇱" },
  { id: "sy", code: "963", country: "Síria", flag: "🇸🇾" },
  { id: "so", code: "252", country: "Somália", flag: "🇸🇴" },
  { id: "lk", code: "94", country: "Sri Lanka", flag: "🇱🇰" },
  { id: "sd", code: "249", country: "Sudão", flag: "🇸🇩" },
  { id: "se", code: "46", country: "Suécia", flag: "🇸🇪" },
  { id: "ch", code: "41", country: "Suíça", flag: "🇨🇭" },
  { id: "sr", code: "597", country: "Suriname", flag: "🇸🇷" },
  { id: "tj", code: "992", country: "Tadjiquistão", flag: "🇹🇯" },
  { id: "th", code: "66", country: "Tailândia", flag: "🇹🇭" },
  { id: "tw", code: "886", country: "Taiwan", flag: "🇹🇼" },
  { id: "tz", code: "255", country: "Tanzânia", flag: "🇹🇿" },
  { id: "tl", code: "670", country: "Timor-Leste", flag: "🇹🇱" },
  { id: "tg", code: "228", country: "Togo", flag: "🇹🇬" },
  { id: "to", code: "676", country: "Tonga", flag: "🇹🇴" },
  { id: "tt", code: "1868", country: "Trinidad e Tobago", flag: "🇹🇹" },
  { id: "tn", code: "216", country: "Tunísia", flag: "🇹🇳" },
  { id: "tm", code: "993", country: "Turcomenistão", flag: "🇹🇲" },
  { id: "tr", code: "90", country: "Turquia", flag: "🇹🇷" },
  { id: "ua", code: "380", country: "Ucrânia", flag: "🇺🇦" },
  { id: "ug", code: "256", country: "Uganda", flag: "🇺🇬" },
  { id: "uy", code: "598", country: "Uruguai", flag: "🇺🇾" },
  { id: "uz", code: "998", country: "Uzbequistão", flag: "🇺🇿" },
  { id: "vu", code: "678", country: "Vanuatu", flag: "🇻🇺" },
  { id: "ve", code: "58", country: "Venezuela", flag: "🇻🇪" },
  { id: "vn", code: "84", country: "Vietnã", flag: "🇻🇳" },
  { id: "zm", code: "260", country: "Zâmbia", flag: "🇿🇲" },
  { id: "zw", code: "263", country: "Zimbábue", flag: "🇿🇼" },
];
const SORTED_COUNTRY_CODES = [...COUNTRY_CODES].sort(compareCountriesByName);
const CONTACT_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

type Customer = ApiCustomer;
type Contact = ApiContact;
type Tag = ApiTag;
type ContactCatalog = ApiContactCatalog;
type ContactInstanceOption = ApiContactInstanceOption;
type DepartamentoFormData = {
  name?: string;
  description?: string | null;
  color?: string;
};
type ImportSource = "agenda" | "excel";
type ImportProgressStatus = "idle" | "running" | "completed" | "partial" | "cancelled";
type ImportProgressState = {
  open: boolean;
  source: ImportSource | null;
  current: number;
  total: number;
  imported: number;
  status: ImportProgressStatus;
};
type AgendaImportPreviewState = {
  open: boolean;
  loading: boolean;
  busy: boolean;
  previewLoaded: boolean;
  connectionId: string;
  total: number;
  skipped: number;
  items: ApiAgendaImportContact[];
  capacity?: { limit: number | null; active: number; available: number | null };
  ignoredItems: ApiAgendaImportIgnoredContact[];
  selectedPhones: string[];
};

export function ContatosPage() {
  const manualRefresh = useManualRefresh(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const user = useSession((state) => state.user);
  const canCreateContacts = user?.permissions?.includes("contacts.create") ?? false;
  const canUpdateContacts = user?.permissions?.includes("contacts.update") ?? false;
  const canDeleteContacts = user?.permissions?.includes("contacts.delete") ?? false;
  const canViewContacts = user?.permissions?.includes("contacts.read") ?? false;
  const canReadAdditionalFields =
    user?.permissions?.includes("contacts.additional_fields.read") ?? false;
  const canStartConversation = canStartActiveConversation(user?.permissions);
  const sharedFilterSettings = useChatFilterConfiguration("contacts");
  const sharedFilters = contactListingFilters(sharedFilterSettings.data);
  const configuredContactFilters = useConfiguredContactFilters(
    `${user?.empresaId}:${user?.id}`,
    sharedFilters,
    "contacts",
  );
  const filtersStorageKey = `trixus.contacts.filters.v2.${user?.id ?? "anonymous"}`;
  const [contacts, setContacts] = React.useState<Contact[]>([]);
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [tags, setTags] = React.useState<Tag[]>([]);
  const [departments, setDepartments] = React.useState<ContactCatalog[]>([]);
  const [profiles, setProfiles] = React.useState<ContactCatalog[]>([]);
  const [instances, setInstances] = React.useState<ContactInstanceOption[]>([]);
  const [customFieldDefinitions, setCustomFieldDefinitions] = React.useState<ContactCustomField[]>(
    [],
  );
  const [customFieldsLoaded, setCustomFieldsLoaded] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<ContactViewMode>("list");
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const sortKeys: Record<string, NonNullable<Parameters<typeof crmApi.listContacts>[0]>["sortBy"]> =
    {
      "native:name": "name",
      "native:whatsapp": "phone",
      "native:email": "email",
      "native:customer": "customer",
      "native:instances": "instance",
      "native:profile": "profile",
      "native:createdAt": "createdAt",
      "native:updatedAt": "updatedAt",
      active: "active",
    };
  const sortMode = columnSort ? (sortKeys[columnSort.field] ?? "name") : "name";
  const sortDirection = columnSort?.direction ?? "asc";
  const localSortField = columnSort && !sortKeys[columnSort.field] ? columnSort.field : null;
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const [visibleGridColumns, setVisibleGridColumns] = React.useState<ContactGridColumnKey[]>([
    ...DEFAULT_CONTACT_GRID_COLUMNS,
  ]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);
  const [query, setQuery] = React.useState(() => loadContactFiltersMemory(filtersStorageKey).query);
  const [statusFilter, setStatusFilter] = React.useState<RecordStatusFilterValue>(
    () => loadContactFiltersMemory(filtersStorageKey).status,
  );
  const [instanciaFilter, setInstanciaFilter] = React.useState(
    () => loadContactFiltersMemory(filtersStorageKey).instance,
  );
  const [departamentoFilter, setDepartamentoFilter] = React.useState(
    () => loadContactFiltersMemory(filtersStorageKey).department,
  );
  const [clienteFilter, setClienteFilter] = React.useState(
    () => loadContactFiltersMemory(filtersStorageKey).customer,
  );
  const [tagFilter, setTagFilter] = React.useState(
    () => loadContactFiltersMemory(filtersStorageKey).tag,
  );
  React.useEffect(() => {
    if (!clienteFilter || clienteFilter === EMPTY_FILTER_VALUE) {
      setDepartamentoFilter("");
    }
  }, [clienteFilter]);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(
    () => loadContactFiltersMemory(filtersStorageKey).pageSize,
  );
  React.useEffect(() => {
    if (isMobile) setViewMode("cards");
  }, [isMobile]);
  const [loadedFiltersStorageKey, setLoadedFiltersStorageKey] = React.useState(filtersStorageKey);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [allFilteredSelected, setAllFilteredSelected] = React.useState(false);
  const [bulkAction, setBulkAction] = React.useState("");
  const [bulkMode, setBulkMode] = React.useState("");
  const [bulkValue, setBulkValue] = React.useState("");
  const [bulkCustomerId, setBulkCustomerId] = React.useState("");
  const [bulkTags, setBulkTags] = React.useState<string[]>([]);
  const [bulkCustomValue, setBulkCustomValue] = React.useState<string | boolean>("");
  const bulkCustomerDepartments = useQuery({
    queryKey: ["trixus", "customer-departments", "contacts-bulk", bulkCustomerId],
    queryFn: () => crmApi.listCustomerDepartments(bulkCustomerId),
    enabled: bulkMode === "department" && Boolean(bulkCustomerId),
  });
  const importModal = useDisclosure();
  const exportModal = useDisclosure();
  const exportMenu = useDisclosure();
  const exportMenuRef = React.useRef<HTMLDivElement>(null);
  const [exportAllRecords, setExportAllRecords] = React.useState(false);
  const cancelImportRef = React.useRef(false);
  const [importProgress, setImportProgress] = React.useState<ImportProgressState>({
    open: false,
    source: null,
    current: 0,
    total: 0,
    imported: 0,
    status: "idle",
  });
  const [agendaImportPreview, setAgendaImportPreview] = React.useState<AgendaImportPreviewState>({
    open: false,
    loading: false,
    busy: false,
    previewLoaded: false,
    capacity: undefined,
    connectionId: "",
    total: 0,
    skipped: 0,
    items: [],
    ignoredItems: [],
    selectedPhones: [],
  });
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [editing, setEditing] = React.useState<Contact | null>(null);
  const [viewing, setViewing] = React.useState<Contact | null>(null);
  const [deleting, setDeleting] = React.useState<Contact | null>(null);
  const [conversationRequest, setConversationRequest] =
    React.useState<ActiveConversationRequest | null>(null);
  const conversationRequestKey = React.useRef(0);
  const create = useDisclosure();
  const [duplicateDraft, setDuplicateDraft] = React.useState<Contact | undefined>();
  const duplicateContact = (contact: Contact) => {
    setDuplicateDraft({ ...contact, nome: `${contact.nome} - Cópia`, telefone: "", email: null });
    create.show();
  };
  const visibleInstances = React.useMemo(
    () =>
      sortByOptionLabel(
        instances.filter((instance) => isSelectableInstanceStatus(instance.status)),
        (instance) => instance.name,
      ),
    [instances],
  );
  const connectedAgendaInstances = React.useMemo(
    () =>
      sortByOptionLabel(
        instances.filter((instance) => isConnectedInstanceStatus(instance.status)),
        (instance) => instance.name,
      ),
    [instances],
  );

  const connectionLabelByValue = React.useMemo(
    () =>
      new Map(
        instances.flatMap((option) =>
          [option.value, option.id, option.externalReference]
            .filter(Boolean)
            .map((key) => [key as string, option.name]),
        ),
      ),
    [instances],
  );
  const connectionColorByValue = React.useMemo(
    () =>
      new Map(
        instances.flatMap((option) =>
          [option.value, option.id, option.externalReference]
            .filter(Boolean)
            .map((key) => [key as string, option.color ?? "#64748b"]),
        ),
      ),
    [instances],
  );
  const eligibleGridCustomFields = React.useMemo(
    () => customFieldDefinitions.filter(isEligibleContactGridCustomField),
    [customFieldDefinitions],
  );
  const allEligibleGridColumnKeys = React.useMemo<ContactGridColumnKey[]>(
    () => [
      ...CONTACT_GRID_NATIVE_COLUMNS.map((column) => column.key),
      ...eligibleGridCustomFields.map((field) => `custom:${field.id}` as const),
    ],
    [eligibleGridCustomFields],
  );
  const visibleGridColumnSet = React.useMemo(
    () => new Set(visibleGridColumns),
    [visibleGridColumns],
  );
  const displayedGridColumns = React.useMemo(
    () => allEligibleGridColumnKeys.filter((key) => visibleGridColumnSet.has(key)),
    [allEligibleGridColumnKeys, visibleGridColumnSet],
  );
  const sharedFiltersUnavailable =
    !sharedFilterSettings.data ||
    !configuredContactFilters.catalog.data ||
    sharedFilterSettings.isError ||
    configuredContactFilters.catalog.isError;
  const currentContactFilters = React.useMemo(
    () => ({
      q: query,
      status: statusFilter,
      instance: sharedFilters.instances ? instanciaFilter : undefined,
      customerId: sharedFilters.customers ? clienteFilter : undefined,
      contactFilters: configuredContactFilters.serialized,
    }),
    [
      clienteFilter,
      instanciaFilter,
      query,
      statusFilter,
      sharedFilters.instances,
      sharedFilters.customers,
      configuredContactFilters.serialized,
    ],
  );

  React.useEffect(() => {
    const saved = loadContactFiltersMemory(filtersStorageKey);
    setQuery(saved.query);
    setStatusFilter(saved.status);
    setInstanciaFilter(saved.instance);
    setDepartamentoFilter(saved.department);
    setClienteFilter(saved.customer);
    setTagFilter(saved.tag);
    setPageSize(saved.pageSize);
    setPage(1);
    setLoadedFiltersStorageKey(filtersStorageKey);
  }, [filtersStorageKey]);

  React.useEffect(() => {
    if (!customFieldsLoaded) return;
    setVisibleGridColumns((current) => {
      const sanitized = sanitizeContactGridColumns(
        current,
        eligibleGridCustomFields.map((field) => field.id),
      );
      return sanitized.length === current.length &&
        sanitized.every((key, index) => key === current[index])
        ? current
        : sanitized;
    });
  }, [customFieldsLoaded, eligibleGridCustomFields]);

  React.useEffect(() => {
    if (loadedFiltersStorageKey !== filtersStorageKey) return;
    try {
      window.localStorage.setItem(
        filtersStorageKey,
        JSON.stringify({
          query,
          status: statusFilter,
          instance: instanciaFilter,
          department: departamentoFilter,
          customer: clienteFilter,
          tag: tagFilter,
          pageSize,
        } satisfies ContactFiltersMemory),
      );
    } catch {
      // A indisponibilidade do armazenamento não deve impedir o uso da tela.
    }
  }, [
    clienteFilter,
    departamentoFilter,
    filtersStorageKey,
    instanciaFilter,
    loadedFiltersStorageKey,
    statusFilter,
    pageSize,
    query,
    tagFilter,
  ]);

  const contactLoadVersion = React.useRef(0);
  const load = React.useCallback(
    async (preserveContent = false) => {
      const version = ++contactLoadVersion.current;
      if (!preserveContent) setLoading(true);
      setLoadError(false);
      try {
        if (localSortField) {
          const all = await loadPlatformPages((params) =>
            crmApi.listContacts({
              ...currentContactFilters,
              sortBy: "name",
              sortDirection: "asc",
              ...params,
            }),
          );
          const field = eligibleGridCustomFields.find(
            (item) => `custom:${item.id}` === localSortField,
          );
          const cityLabels = new Map<string, string>();
          const raw = (contact: Contact) =>
            field
              ? (contact.customFields?.[field.id] ??
                contact.customFieldValues?.find((item) => item.fieldId === field.id)?.value)
              : undefined;
          if (field && customFieldFormat(field) === "city") {
            const ids = [...new Set(all.map((row) => String(raw(row) ?? "")).filter(Boolean))];
            for (const id of ids) {
              const city = await queryClient.fetchQuery({
                queryKey: ["locations", "city", id],
                queryFn: () => locationApi.city(id),
                staleTime: 60 * 60 * 1000,
              });
              cityLabels.set(
                id,
                [city.name, city.divisionName || city.divisionCode, city.countryName]
                  .filter(Boolean)
                  .join(" — "),
              );
            }
          }
          const ordered = sortTableRecords(
            all,
            { field: localSortField, direction: sortDirection },
            (contact) => {
              switch (localSortField) {
                case "native:department":
                  return (
                    contact.customerDepartment?.name ?? contact.effectiveDepartment?.name ?? "-"
                  );
                case "native:tags":
                  return contact.tags.map((tag) => tag.nome).join(", ") || "-";
                case "native:managementLevel":
                  return contact.nivel_gerencia ?? "-";
                default: {
                  const value = raw(contact);
                  if (field && customFieldFormat(field) === "city")
                    return cityLabels.get(String(value ?? "")) ?? "-";
                  if (value != null && value !== "" && field?.type === "number")
                    return Number.isFinite(Number(value)) ? Number(value) : String(value);
                  if (value && field?.type === "date")
                    return Number.isFinite(Date.parse(String(value)))
                      ? Date.parse(String(value))
                      : String(value);
                  return formatContactGridValue(value, field);
                }
              }
            },
          );
          if (version !== contactLoadVersion.current) return;
          const pages = Math.max(1, Math.ceil(all.length / pageSize));
          setContacts(
            ordered.slice((Math.min(page, pages) - 1) * pageSize, Math.min(page, pages) * pageSize),
          );
          setTotal(all.length);
          setTotalPages(pages);
          return;
        }
        const contactResponse = await crmApi.listContacts({
          ...currentContactFilters,
          sortBy: sortMode,
          sortDirection,
          page,
          pageSize,
        });
        if (version !== contactLoadVersion.current) return;
        setContacts(contactResponse.items);
        setTotal(contactResponse.total);
        setTotalPages(contactResponse.totalPages);
      } catch (e) {
        if (version !== contactLoadVersion.current) return;
        setLoadError(true);
        toast.error("Falha ao carregar", { description: (e as Error).message });
        if (preserveContent) throw e;
      } finally {
        if (version === contactLoadVersion.current && !preserveContent) setLoading(false);
      }
    },
    [
      currentContactFilters,
      page,
      pageSize,
      sortMode,
      sortDirection,
      localSortField,
      eligibleGridCustomFields,
      queryClient,
    ],
  );

  React.useEffect(() => {
    void load();
    return () => {
      contactLoadVersion.current += 1;
    };
  }, [load, user?.empresaId, user?.id]);
  React.useEffect(() => {
    let active = true;
    setCustomFieldsLoaded(false);
    void Promise.all([
      crmApi.listCustomers({ pageSize: 100 }),
      crmApi.contactOptions(),
      canReadAdditionalFields ? crmApi.listContactCustomFields() : Promise.resolve([]),
    ])
      .then(([customerResponse, options, customFields]) => {
        if (!active) return;
        setCustomers(sortByOptionLabel(customerResponse.items, (customer) => customer.nome));
        setTags(sortByOptionLabel(options.tags, (tag) => tag.nome));
        setDepartments(sortByOptionLabel(options.departments, (department) => department.nome));
        setProfiles(sortByOptionLabel(options.profiles, (profile) => profile.nome));
        setInstances(sortByOptionLabel(options.instances, (instance) => instance.name));
        setCustomFieldDefinitions(customFields);
      })
      .catch((error) =>
        toast.error("Falha ao carregar opções", { description: (error as Error).message }),
      )
      .finally(() => {
        if (active) setCustomFieldsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [canReadAdditionalFields]);
  React.useEffect(() => {
    setPage(1);
    setSelectedIds([]);
    setAllFilteredSelected(false);
  }, [currentContactFilters, pageSize, sortMode, sortDirection, sharedFiltersUnavailable]);
  const hasContactFilters = Boolean(
    statusFilter !== "all" ||
    query.trim() ||
    (sharedFilters.instances && instanciaFilter) ||
    (sharedFilters.customers && clienteFilter) ||
    configuredContactFilters.serialized,
  );
  const clearContactFilters = () => {
    configuredContactFilters.clear();
    setStatusFilter("all");
    setQuery("");
    setInstanciaFilter("");
    setDepartamentoFilter("");
    setClienteFilter("");
    setTagFilter("");
    setPage(1);
    setAllFilteredSelected(false);
  };
  React.useEffect(() => {
    if (allFilteredSelected) return;
    setSelectedIds((current) =>
      current.filter((id) => contacts.some((contact) => contact.id === id)),
    );
  }, [allFilteredSelected, contacts]);
  React.useEffect(() => {
    if (!exportMenu.open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) exportMenu.hide();
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [exportMenu]);
  const pageSafe = Math.min(page, totalPages);
  const allVisibleSelected =
    contacts.length > 0 &&
    (allFilteredSelected || contacts.every((contact) => selectedIds.includes(contact.id)));
  const selectedBulkCount = allFilteredSelected ? total : selectedIds.length;
  const contactAnchorLetters = React.useMemo(() => {
    const seen = new Set<string>();
    const anchors = new Map<string, string>();
    for (const contact of contacts) {
      const letter = contactAlphabetKey(contact.nome);
      if (!letter || seen.has(letter)) continue;
      seen.add(letter);
      anchors.set(contact.id, letter);
    }
    return anchors;
  }, [contacts]);
  const availableContactLetters = React.useMemo(
    () => new Set(contactAnchorLetters.values()),
    [contactAnchorLetters],
  );
  const exportableSelectedCount = React.useMemo(
    () =>
      contacts.filter((contact) => selectedIds.includes(contact.id) && isExportableContact(contact))
        .length,
    [contacts, selectedIds],
  );
  const exportableContactCount = exportAllRecords ? total : exportableSelectedCount;
  const resetBulkSelection = () => {
    setSelectedIds([]);
    setAllFilteredSelected(false);
  };
  const toggleVisibleSelection = () => {
    if (allFilteredSelected) {
      resetBulkSelection();
      return;
    }
    setSelectedIds(allVisibleSelected ? [] : contacts.map((contact) => contact.id));
  };
  const toggleContactSelection = (contactId: string) => {
    if (allFilteredSelected) {
      setAllFilteredSelected(false);
      setSelectedIds(
        contacts.filter((contact) => contact.id !== contactId).map((contact) => contact.id),
      );
      return;
    }
    setSelectedIds((current) =>
      current.includes(contactId)
        ? current.filter((id) => id !== contactId)
        : [...current, contactId],
    );
  };
  const scrollToContactLetter = (letter: string) => {
    const anchors = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-contact-letter-anchor="${letter}"]`),
    );
    const visibleAnchor = anchors.find((anchor) => anchor.offsetParent !== null) ?? anchors[0];
    visibleAnchor?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const scrollToContactsFooter = () => {
    const footer = document.querySelector<HTMLElement>("[data-contacts-list-footer]");
    footer?.scrollIntoView({ behavior: "smooth", block: "end" });
  };
  const toggleGridColumn = (key: ContactGridColumnKey) => {
    setVisibleGridColumns((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  const selectedBulkCustomField = bulkMode.startsWith("custom:")
    ? customFieldDefinitions.find((field) => field.id === bulkMode.slice("custom:".length))
    : undefined;

  const openConversation = (contact: Contact) => {
    if (!canStartConversation) {
      toast.error("Você não possui permissão para iniciar conversas.");
      return;
    }
    conversationRequestKey.current += 1;
    setConversationRequest({ key: conversationRequestKey.current, contact });
  };

  const exportContacts = async (format: "csv" | "xlsx" = "csv", screenOnly = false) => {
    if (screenOnly && (!canViewContacts || loading || loadError || contacts.length === 0)) return;
    if (!screenOnly && !exportAllRecords && selectedIds.length === 0) {
      toast.error("Selecione algum registro p/ prosseguir com a exportação");
      return;
    }
    const sourceRows = screenOnly
      ? contacts
      : exportAllRecords
        ? await loadContactsForExport()
        : contacts.filter((contact) => selectedIds.includes(contact.id));
    const rows = screenOnly ? sourceRows : sourceRows.filter(isExportableContact);
    if (rows.length === 0) {
      toast.error("Nenhum contato válido para exportar", {
        description: "Grupos não entram na exportação de contatos.",
      });
      return;
    }
    const rowsForExport = [
      [
        "Contato",
        "WhatsApp",
        "E-mail",
        "Empresa",
        "Departamento",
        "Perfil",
        "Instâncias",
        "Etiquetas",
      ],
      ...rows.map((contact) => [
        contact.nome,
        formatPhoneWithDdi(contact.telefone),
        contact.email ?? "",
        contact.customer?.nome ?? "",
        contact.customerDepartment?.name ?? contact.effectiveDepartment?.name ?? "",
        contact.contactProfile?.nome ?? "",
        (contact.instanceIds ?? []).map((id) => connectionLabelByValue.get(id) ?? id).join(", "),
        contact.tags.map((tag) => tag.nome).join(", "),
      ]),
    ];
    const filename = `contatos-${new Date().toISOString().slice(0, 10)}.${format}`;
    if (format === "xlsx") {
      const worksheet = XLSX.utils.aoa_to_sheet(rowsForExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Contatos");
      XLSX.writeFile(workbook, filename);
    } else {
      downloadTextFile(filename, toCsv(rowsForExport), "text/csv;charset=utf-8");
    }
    toast.success("Exportação gerada", {
      description: `${rows.length} contato(s) exportado(s).`,
    });
    exportMenu.hide();
    exportModal.hide();
  };

  const loadContactsForExport = async () => {
    const all: Contact[] = [];
    let nextPage = 1;
    let pages = 1;
    do {
      const response = await crmApi.listContacts({
        ...currentContactFilters,
        page: nextPage,
        pageSize: 1000,
      });
      all.push(...response.items);
      pages = response.totalPages;
      nextPage += 1;
    } while (nextPage <= pages);
    return all;
  };

  const reopenImportProgress = () => {
    if (importProgress.status === "idle") return false;
    setImportProgress((current) => ({ ...current, open: true }));
    exportMenu.hide();
    return true;
  };

  const openExcelImport = () => {
    if (!canCreateContacts) return;
    if (reopenImportProgress()) return;
    exportMenu.hide();
    importModal.show();
  };

  const ensureImportCatalogs = async (records: string[][], index: Map<string, number>) => {
    const [customerResponse, options] = await Promise.all([
      crmApi.listCustomers({ pageSize: 10000 }),
      crmApi.contactOptions(),
    ]);
    const importedCustomers = [...customerResponse.items];
    const importedDepartments = [...options.departments];
    const importedProfiles = [...options.profiles];
    const importedTags = [...options.tags];

    const ensureCustomer = async (name: string) => {
      const cleanName = cleanImportName(name);
      if (!cleanName || findByImportedName(importedCustomers, cleanName)) return;
      try {
        importedCustomers.push(await crmApi.createCustomer({ name: cleanName }));
      } catch {
        const refreshed = await crmApi.listCustomers({ pageSize: 10000 });
        const existing = findByImportedName(refreshed.items, cleanName);
        if (existing) importedCustomers.push(existing);
      }
    };

    const ensureProfile = async (name: string) => {
      const cleanName = cleanImportName(name);
      if (!cleanName || findByImportedName(importedProfiles, cleanName)) return;
      try {
        importedProfiles.push(await crmApi.createContactProfile({ name: cleanName }));
      } catch {
        const refreshed = await crmApi.listContactProfiles();
        const existing = findByImportedName(refreshed, cleanName);
        if (existing) importedProfiles.push(existing);
      }
    };

    const ensureTag = async (name: string) => {
      const cleanName = cleanImportName(name);
      if (!cleanName || findByImportedName(importedTags, cleanName)) return;
      try {
        importedTags.push(await crmApi.createTag({ name: cleanName }));
      } catch {
        const refreshed = await crmApi.listTags();
        const existing = findByImportedName(refreshed, cleanName);
        if (existing) importedTags.push(existing);
      }
    };

    const customerNames = uniqueLabels(records.map((row) => valueAt(row, index, ["empresa"])));
    const profileNames = uniqueLabels(records.map((row) => valueAt(row, index, ["perfil"])));
    const tagNames = uniqueLabels(
      records.flatMap((row) => splitImportList(valueAt(row, index, ["etiquetas"]))),
    );

    for (const name of customerNames) await ensureCustomer(name);
    for (const row of records) {
      const customerName = valueAt(row, index, ["empresa"]);
      const departmentName = cleanImportName(valueAt(row, index, ["departamento"]));
      const customer = findByImportedName(importedCustomers, customerName);
      if (!customer || !departmentName) continue;
      const existing = importedDepartments.find(
        (department) =>
          department.customerId === customer.id &&
          normalizeImportName(department.nome) === normalizeImportName(departmentName),
      );
      if (existing) continue;
      try {
        const created = await crmApi.createCustomerDepartment(customer.id, {
          name: departmentName,
        });
        importedDepartments.push({
          ...customerDepartmentCatalog(created),
          customerName: customer.nome,
        });
      } catch {
        const refreshed = await crmApi.listCustomerDepartments(customer.id);
        const matched = refreshed.find(
          (department) =>
            normalizeImportName(department.name) === normalizeImportName(departmentName),
        );
        if (matched) {
          importedDepartments.push({
            ...customerDepartmentCatalog(matched),
            customerName: customer.nome,
          });
        }
      }
    }
    for (const name of profileNames) await ensureProfile(name);
    for (const name of tagNames) await ensureTag(name);

    setCustomers(importedCustomers);
    setDepartments(importedDepartments);
    setProfiles(importedProfiles);
    setTags(importedTags);

    return {
      customers: importedCustomers,
      departments: importedDepartments,
      profiles: importedProfiles,
      tags: importedTags,
    };
  };

  const importContactsRows = async (rows: string[][], source: ImportSource = "excel") => {
    const [header, ...records] = rows;
    if (!header?.length) return;
    const index = new Map(header.map((item, i) => [normalizeHeader(item), i]));
    const validRecords = records.filter((row) => {
      const name = valueAt(row, index, ["contato", "nome", "name"]);
      const phone = valueAt(row, index, [
        "whatsapp",
        "telefone",
        "phone",
        "celular",
        "numero",
        "número",
      ]);
      return Boolean(name && phone);
    });
    if (!validRecords.length) {
      toast.error("Nenhum contato válido encontrado.");
      return;
    }
    const departmentWithoutCustomer = validRecords.find((row) => {
      const department = cleanImportName(valueAt(row, index, ["departamento"]));
      const customer = cleanImportName(valueAt(row, index, ["empresa"]));
      return Boolean(department && !customer);
    });
    if (departmentWithoutCustomer) {
      toast.error("Empresa obrigatória para o departamento", {
        description:
          "Informe a empresa em todas as linhas que possuem departamento antes de importar.",
      });
      return;
    }
    let importCatalogs: Awaited<ReturnType<typeof ensureImportCatalogs>>;
    try {
      importCatalogs = await ensureImportCatalogs(validRecords, index);
    } catch (error) {
      toast.error("Falha ao preparar cadastros da importação", {
        description: (error as Error).message,
      });
      return;
    }
    cancelImportRef.current = false;
    setImportProgress({
      open: true,
      source,
      current: 0,
      total: validRecords.length,
      imported: 0,
      status: "running",
    });
    let created = 0;
    let processed = 0;
    for (const row of validRecords) {
      if (cancelImportRef.current) {
        setImportProgress((current) => ({ ...current, status: "cancelled" }));
        break;
      }
      const name = valueAt(row, index, ["contato", "nome", "name"]);
      const phone = valueAt(row, index, [
        "whatsapp",
        "telefone",
        "phone",
        "celular",
        "numero",
        "número",
      ]);
      if (!name || !phone) continue;
      const customerName = valueAt(row, index, ["empresa"]);
      const departmentName = valueAt(row, index, ["departamento"]);
      const profileName = valueAt(row, index, ["perfil"]);
      const tagNames = splitImportList(valueAt(row, index, ["etiquetas"]));
      const instanceNames = splitImportList(valueAt(row, index, ["instancias", "instâncias"]));
      const customer = findByImportedName(importCatalogs.customers, customerName);
      const department = importCatalogs.departments.find(
        (item) =>
          item.customerId === customer?.id &&
          normalizeImportName(item.nome) === normalizeImportName(departmentName),
      );
      const profile = findByImportedName(importCatalogs.profiles, profileName);
      const importedTags = tagNames
        .map((item) => findByImportedName(importCatalogs.tags, item))
        .filter(Boolean) as Tag[];
      const importedInstances = instanceNames
        .map((item) => findImportedInstance(instances, item))
        .filter(Boolean) as ContactInstanceOption[];
      try {
        await crmApi.createContact(
          contactPayload({
            nome: name,
            telefone: phone,
            customer_id: customer?.id ?? null,
            email: valueAt(row, index, ["email", "e-mail"]) || null,
            customerDepartmentId: department?.id ?? null,
            contactProfileId: profile?.id ?? null,
            instanceIds: importedInstances.map((instance) => instance.value),
            tag_ids: importedTags.map((tag) => tag.id),
          }),
        );
        created += 1;
      } catch {
        // Mantem a importacao rodando quando encontra duplicados ou linhas invalidas.
      }
      processed += 1;
      setImportProgress((current) => ({
        ...current,
        current: processed,
        imported: created,
      }));
    }
    if (!cancelImportRef.current) {
      setImportProgress((current) => ({
        ...current,
        current: current.total,
        imported: created,
        status: "completed",
      }));
    } else {
      setImportProgress((current) => ({
        ...current,
        imported: created,
      }));
    }
    await load();
  };

  const importFromAgenda = async () => {
    if (!canCreateContacts) return;
    if (reopenImportProgress()) return;
    exportMenu.hide();
    if (!connectedAgendaInstances.length) {
      toast.error("Nenhuma instância WhatsApp conectada para importar agenda.");
      return;
    }
    const singleConnectionId =
      connectedAgendaInstances.length === 1 ? connectedAgendaInstances[0]?.id : "";
    setAgendaImportPreview({
      open: true,
      loading: Boolean(singleConnectionId),
      busy: false,
      previewLoaded: false,
      capacity: undefined,
      connectionId: singleConnectionId,
      total: 0,
      skipped: 0,
      items: [],
      ignoredItems: [],
      selectedPhones: [],
    });
    if (!singleConnectionId) return;
    await loadAgendaImportPreview(singleConnectionId);
  };

  const loadAgendaImportPreview = async (connectionId: string) => {
    if (!connectionId) {
      toast.error("Selecione uma instância WhatsApp para importar agenda.");
      return;
    }
    setAgendaImportPreview((current) => ({
      ...current,
      loading: true,
      busy: false,
      previewLoaded: false,
      capacity: undefined,
      connectionId,
      total: 0,
      skipped: 0,
      items: [],
      ignoredItems: [],
      selectedPhones: [],
    }));
    try {
      const result = await crmApi.previewContactsFromAgenda({
        connectionId,
      });
      setAgendaImportPreview({
        open: true,
        loading: false,
        busy: false,
        previewLoaded: true,
        connectionId,
        total: result.total,
        capacity: result.capacity,
        skipped: result.skipped,
        items: result.items,
        ignoredItems: result.ignoredItems ?? [],
        selectedPhones: result.items.map((item) => item.normalizedPhone),
      });
    } catch (error) {
      setAgendaImportPreview({
        open: false,
        loading: false,
        busy: false,
        previewLoaded: false,
        capacity: undefined,
        connectionId: "",
        total: 0,
        skipped: 0,
        items: [],
        ignoredItems: [],
        selectedPhones: [],
      });
      toast.error("Falha ao importar agenda", { description: (error as Error).message });
    }
  };

  const closeAgendaImportPreview = () => {
    if (agendaImportPreview.busy) return;
    setAgendaImportPreview({
      open: false,
      loading: false,
      busy: false,
      previewLoaded: false,
      capacity: undefined,
      connectionId: "",
      total: 0,
      skipped: 0,
      items: [],
      ignoredItems: [],
      selectedPhones: [],
    });
  };

  const confirmAgendaImport = async () => {
    const importablePhones = new Set(
      agendaImportPreview.items.map((item) => item.normalizedPhone).filter(Boolean),
    );
    const selectedPhones = agendaImportPreview.selectedPhones.filter((phone) =>
      importablePhones.has(phone),
    );
    const progressTotal = selectedPhones.length;
    if (!progressTotal) {
      toast.error("Selecione ao menos um contato para importar.");
      return;
    }
    setAgendaImportPreview((current) => ({ ...current, busy: true }));
    cancelImportRef.current = false;
    setImportProgress({
      open: true,
      source: "agenda",
      current: 0,
      total: progressTotal,
      imported: 0,
      status: "running",
    });
    const progressTimer = window.setInterval(() => {
      setImportProgress((current) => {
        if (current.source !== "agenda" || current.status !== "running") return current;
        const nextCurrent = Math.min(current.current + 1, Math.max(current.total - 1, 0));
        return { ...current, current: nextCurrent };
      });
    }, 250);
    try {
      const result = await crmApi.importContactsFromAgenda({
        connectionId: agendaImportPreview.connectionId || undefined,
        selectedPhones,
      });
      window.clearInterval(progressTimer);
      setAgendaImportPreview({
        open: false,
        loading: false,
        busy: false,
        previewLoaded: false,
        capacity: undefined,
        connectionId: "",
        total: 0,
        skipped: 0,
        items: [],
        ignoredItems: [],
        selectedPhones: [],
      });
      const feedback = agendaImportFeedback(result);
      setImportProgress({
        open: true,
        source: "agenda",
        current: result.total,
        total: result.total,
        imported: result.imported,
        status: feedback.partial ? "partial" : "completed",
      });
      const notify = feedback.partial ? toast.warning : toast.success;
      notify(feedback.title, { description: feedback.description });
      await load();
    } catch (error) {
      window.clearInterval(progressTimer);
      setAgendaImportPreview((current) => ({ ...current, busy: false }));
      setImportProgress({
        open: false,
        source: null,
        current: 0,
        total: 0,
        imported: 0,
        status: "idle",
      });
      toast.error("Falha ao importar agenda", { description: (error as Error).message });
    }
  };

  const closeImportProgress = () =>
    setImportProgress((current) =>
      current.status === "running"
        ? { ...current, open: false }
        : {
            open: false,
            source: null,
            current: 0,
            total: 0,
            imported: 0,
            status: "idle",
          },
    );

  const applyBulkAction = async () => {
    if (allFilteredSelected && sharedFiltersUnavailable) {
      toast.error("Recarregue a configuração dos filtros antes de alterar todos os resultados.");
      return;
    }
    if (!selectedBulkCount || !bulkMode) return;
    if (bulkMode === "delete" && !canDeleteContacts) {
      toast.error("Você não possui permissão para excluir contatos.");
      return;
    }
    if (bulkMode !== "delete" && !canUpdateContacts) {
      toast.error("Você não possui permissão para alterar contatos.");
      return;
    }
    const target = allFilteredSelected
      ? { allFiltered: true, filters: currentContactFilters }
      : { contactIds: selectedIds };
    if (bulkMode === "delete") {
      if (
        !window.confirm(
          `Deseja realmente excluir ${formatIntegerPtBr(selectedBulkCount)} contato(s)?`,
        )
      )
        return;
      await crmApi.bulkUpdateContacts({ ...target, delete: true });
    } else if (bulkMode === "tags") {
      await crmApi.bulkUpdateContacts({ ...target, tagIds: bulkTags });
    } else if (bulkMode === "instances") {
      await crmApi.bulkUpdateContacts({
        ...target,
        instanceIds: bulkValue ? bulkValue.split(",").filter(Boolean) : [],
      });
    } else if (bulkMode === "email") {
      await crmApi.bulkUpdateContacts({ ...target, email: bulkValue || null });
    } else if (selectedBulkCustomField) {
      await crmApi.bulkUpdateContacts({
        ...target,
        customFields: { [selectedBulkCustomField.id]: bulkCustomValue },
      });
    } else {
      await crmApi.bulkUpdateContacts({
        ...target,
        customerId:
          bulkMode === "department"
            ? bulkCustomerId || null
            : bulkMode === "customer"
              ? bulkValue || null
              : undefined,
        customerDepartmentId: bulkMode === "department" ? bulkValue || null : undefined,
        contactProfileId: bulkMode === "profile" ? bulkValue || null : undefined,
      });
    }
    toast.success("Contatos atualizados");
    resetBulkSelection();
    setBulkAction("");
    setBulkMode("");
    setBulkValue("");
    setBulkCustomerId("");
    setBulkTags([]);
    setBulkCustomValue("");
    await load();
  };

  return (
    <AppShell>
      <PageContainer compensateScrollbar>
        <SectionHeader
          title="Contatos"
          stackActionsOnMobile
          subtitle={recordCountLabel(total)}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div ref={exportMenuRef} className="relative">
                <Button variant="secondary" size="sm" onClick={exportMenu.toggle}>
                  Importar / Exportar
                </Button>
                {exportMenu.open && (
                  <div className="absolute left-0 z-[80] mt-2 w-64 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl">
                    {canCreateContacts && (
                      <>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-1"
                          onClick={() => void importFromAgenda()}
                        >
                          <Phone className="h-4 w-4" /> Importar Agenda Telefônica
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-1"
                          onClick={openExcelImport}
                        >
                          <FileSpreadsheet className="h-4 w-4" /> Importar via Excel/CSV
                        </button>
                        <div className="mt-1 border-t border-border"></div>
                      </>
                    )}
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-1"
                      onClick={() => {
                        exportMenu.hide();
                        exportModal.show();
                      }}
                    >
                      <Download className="h-4 w-4" /> Exportar
                    </button>
                  </div>
                )}
              </div>
              {canCreateContacts && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setDuplicateDraft(undefined);
                    create.show();
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Novo Contato
                </Button>
              )}
            </div>
          }
        />

        <Card className="mb-3 p-4">
          <FilterGrid
            clearFilters={{ active: hasContactFilters, onClear: clearContactFilters }}
            data-contact-search-tags={
              (configuredContactFilters.fields.length === 1 &&
                /^etiquetas?$/i.test(configuredContactFilters.fields[0].label) &&
                !sharedFilters.instances &&
                !sharedFilters.customers) ||
              undefined
            }
            className={`grid grid-cols-2 gap-3 ${hasContactFilters ? "xl:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(140px,0.7fr))_auto]" : "xl:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(140px,0.7fr))]"}`}
          >
            <div className="col-span-2 xl:col-span-1">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Busca</label>
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Buscar por nome, WhatsApp ou empresa..."
              />
            </div>
            {sharedFilters.instances && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-muted-foreground">
                    Instância
                  </span>
                  <InstanceFilterSelect
                    value={instanciaFilter}
                    onChange={setInstanciaFilter}
                    extraOptions={[
                      { value: EMPTY_FILTER_VALUE, label: "- Sem instância -", color: "#9ca3af" },
                    ]}
                    options={visibleInstances.map((option) => ({
                      value: option.value,
                      label: option.name,
                      color: option.color,
                    }))}
                  />
                </label>
              </>
            )}
            {sharedFilters.customers && (
              <>
                <FilterSelect
                  label="Empresa"
                  value={clienteFilter}
                  onChange={(value) => {
                    setClienteFilter(value);
                    setDepartamentoFilter("");
                  }}
                >
                  {[
                    <option key="all" value="">
                      Todas
                    </option>,
                    <option key="empty" value={EMPTY_FILTER_VALUE}>
                      - Sem empresa -
                    </option>,
                    ...customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.nome}
                      </option>
                    )),
                  ]}
                </FilterSelect>
              </>
            )}
            {configuredContactFilters.fields.map((field) => (
              <ContactListFilter
                key={field.id}
                field={field}
                value={configuredContactFilters.values[field.id] ?? ""}
                onChange={(value) => configuredContactFilters.setValue(field.id, value)}
              />
            ))}
            <RecordStatusFilter allLabel="Todos" value={statusFilter} onChange={setStatusFilter} />
            {(sharedFilterSettings.isError || configuredContactFilters.catalog.isError) && (
              <p role="alert" className="col-span-full text-xs text-destructive">
                Não foi possível carregar a configuração dos filtros. Recarregue antes de selecionar
                todos os resultados.
              </p>
            )}
          </FilterGrid>
        </Card>

        <div
          data-listing-toolbar
          className="mb-3 flex flex-wrap items-center justify-end gap-1"
          aria-label="Visualização de contatos"
        >
          <ContactGridConfiguration
            visibleColumns={visibleGridColumnSet}
            customFields={eligibleGridCustomFields}
            onToggle={toggleGridColumn}
            onRestore={() => {
              setVisibleGridColumns([...DEFAULT_CONTACT_GRID_COLUMNS]);
              toast.success(settingsRestoredMessage("Grade de Contatos"));
            }}
            onHideAll={() => setVisibleGridColumns([])}
            onShowAll={() => setVisibleGridColumns(allEligibleGridColumnKeys)}
          />
          {canViewContacts && contacts.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              disabled={loading || loadError}
              aria-label="Exportar Excel"
              title="Exportar Excel"
              onClick={() =>
                void exportContacts("xlsx", true).catch(() =>
                  toast.error("Não foi possível gerar o Excel. Tente novamente."),
                )
              }
            >
              <Download className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <PresentationToggleButton
            mode="cards"
            data-presentation-toggle
            type="button"
            variant={viewMode === "cards" ? "primary" : "secondary"}
            size="icon"
            onClick={() => setViewMode("cards")}
            aria-pressed={viewMode === "cards"}
            aria-label="Visualizar contatos em cards"
            title="Cards"
          />
          <PresentationToggleButton
            mode="list"
            data-presentation-toggle
            type="button"
            variant={viewMode === "list" ? "primary" : "secondary"}
            size="icon"
            onClick={() => setViewMode("list")}
            aria-pressed={viewMode === "list"}
            aria-label="Visualizar contatos em lista"
            title="Lista"
          />
        </div>

        {selectedBulkCount > 0 && (canUpdateContacts || canDeleteContacts) && (
          <Card className="mb-3 hidden p-3 md:block">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-2 text-sm font-medium">
                {formatIntegerPtBr(selectedBulkCount)} selecionado(s)
              </span>
              <label className="flex min-h-9 items-center gap-2 rounded-lg border border-border bg-surface-1 px-3 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0"
                  checked={allFilteredSelected}
                  disabled={sharedFiltersUnavailable}
                  onChange={(event) => {
                    setAllFilteredSelected(event.target.checked);
                    setSelectedIds(
                      event.target.checked ? contacts.map((contact) => contact.id) : [],
                    );
                  }}
                />
                <span className="font-medium">Marcar todos os registros</span>
              </label>
              <Select
                value={bulkAction}
                onChange={(event) => {
                  const nextAction = event.target.value;
                  setBulkAction(nextAction);
                  setBulkMode(nextAction === "delete" ? "delete" : "");
                  setBulkValue("");
                  setBulkCustomerId("");
                  setBulkTags([]);
                  setBulkCustomValue("");
                }}
                className="w-60"
              >
                <option value="">Ações</option>
                {canUpdateContacts && <option value="update">Atualizar em massa</option>}
                {canDeleteContacts && <option value="delete">Excluir em massa</option>}
              </Select>
              {bulkAction === "update" && (
                <Select
                  value={bulkMode}
                  onChange={(event) => {
                    setBulkMode(event.target.value as typeof bulkMode);
                    setBulkValue("");
                    setBulkCustomerId("");
                    setBulkTags([]);
                    setBulkCustomValue("");
                  }}
                  className="w-60"
                >
                  <option value="">- Selecione o campo -</option>
                  <option value="customer">Empresa do contato</option>
                  <option value="department">Departamento</option>
                  <option value="profile">Perfil do contato</option>
                  <option value="email">E-mail</option>
                  <option value="instances">Instâncias</option>
                  <option value="tags">Etiquetas</option>
                  {customFieldDefinitions.length > 0 && (
                    <optgroup label="Campos adicionais">
                      {customFieldDefinitions.map((field) => (
                        <option key={field.id} value={`custom:${field.id}`}>
                          {field.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              )}
              {bulkMode === "customer" && (
                <Select
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value)}
                  className="w-60"
                >
                  <option value="">- Sem empresa -</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.nome}
                    </option>
                  ))}
                </Select>
              )}
              {bulkMode === "department" && (
                <>
                  <Select
                    value={bulkCustomerId}
                    onChange={(event) => {
                      setBulkCustomerId(event.target.value);
                      setBulkValue("");
                    }}
                    className="w-60"
                  >
                    <option value="">- Selecione a empresa -</option>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.nome}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={bulkValue}
                    onChange={(event) => setBulkValue(event.target.value)}
                    disabled={!bulkCustomerId || bulkCustomerDepartments.isLoading}
                    className="w-60"
                  >
                    <option value="">- Sem departamento -</option>
                    {(bulkCustomerDepartments.data ?? [])
                      .filter((department) => department.active)
                      .map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                  </Select>
                </>
              )}
              {bulkMode === "profile" && (
                <Select
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value)}
                  className="w-60"
                >
                  <option value="">- Sem perfil -</option>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.nome}
                    </option>
                  ))}
                </Select>
              )}
              {bulkMode === "tags" && (
                <div className="min-w-72">
                  <TagMultiSelect
                    tags={tags}
                    selectedIds={bulkTags}
                    onChange={setBulkTags}
                    placement="down"
                    flow
                  />
                </div>
              )}
              {bulkMode === "email" && (
                <Input
                  type="email"
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value.toLocaleLowerCase("en-US"))}
                  placeholder="email@exemplo.com"
                  className="w-72"
                />
              )}
              {bulkMode === "instances" && (
                <div className="min-w-72">
                  <InstanceMultiSelect
                    instances={visibleInstances}
                    selectedIds={bulkValue ? bulkValue.split(",").filter(Boolean) : []}
                    onChange={(ids) => setBulkValue(ids.join(","))}
                  />
                </div>
              )}
              {selectedBulkCustomField && (
                <div className="min-w-72">
                  <CustomContactFieldInput
                    field={selectedBulkCustomField}
                    value={bulkCustomValue}
                    onChange={setBulkCustomValue}
                  />
                </div>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={
                  !bulkAction ||
                  (bulkAction === "update" && !bulkMode) ||
                  (bulkMode === "department" && !bulkCustomerId)
                }
                onClick={() => void applyBulkAction()}
              >
                <Check className="h-3.5 w-3.5" /> Aplicar
              </Button>
            </div>
          </Card>
        )}

        {(canUpdateContacts || canDeleteContacts) && (
          <div className="mb-3 md:hidden">
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0"
                checked={allVisibleSelected}
                onChange={toggleVisibleSelection}
                aria-label="Selecionar registros"
              />
              <span className="min-w-0 flex-1 truncate text-xs font-medium">
                Selecionar registros
              </span>
            </label>
            {selectedBulkCount > 0 && (
              <div className="mt-3 rounded-lg border border-border bg-card p-3">
                <span className="mb-2 block text-xs font-semibold">
                  {formatIntegerPtBr(selectedBulkCount)} selecionado(s)
                </span>
                <div className="grid gap-2">
                  <label className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2">
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0"
                      checked={allFilteredSelected}
                      disabled={sharedFiltersUnavailable}
                      onChange={(event) => {
                        setAllFilteredSelected(event.target.checked);
                        setSelectedIds(
                          event.target.checked ? contacts.map((contact) => contact.id) : [],
                        );
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      Marcar todos os registros
                    </span>
                  </label>
                  <Select
                    value={bulkAction}
                    onChange={(event) => {
                      const nextAction = event.target.value;
                      setBulkAction(nextAction);
                      setBulkMode(nextAction === "delete" ? "delete" : "");
                      setBulkValue("");
                      setBulkCustomerId("");
                      setBulkTags([]);
                      setBulkCustomValue("");
                    }}
                    className="w-full"
                  >
                    <option value="">Ações</option>
                    {canUpdateContacts && <option value="update">Atualizar em massa</option>}
                    {canDeleteContacts && <option value="delete">Excluir em massa</option>}
                  </Select>
                  {bulkAction === "update" && (
                    <Select
                      value={bulkMode}
                      onChange={(event) => {
                        setBulkMode(event.target.value as typeof bulkMode);
                        setBulkValue("");
                        setBulkCustomerId("");
                        setBulkTags([]);
                        setBulkCustomValue("");
                      }}
                      className="w-full"
                    >
                      <option value="">- Selecione o campo -</option>
                      <option value="customer">Empresa do contato</option>
                      <option value="department">Departamento</option>
                      <option value="profile">Perfil do contato</option>
                      <option value="email">E-mail</option>
                      <option value="instances">Instâncias</option>
                      <option value="tags">Etiquetas</option>
                      {customFieldDefinitions.length > 0 && (
                        <optgroup label="Campos adicionais">
                          {customFieldDefinitions.map((field) => (
                            <option key={field.id} value={`custom:${field.id}`}>
                              {field.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </Select>
                  )}
                  {bulkMode === "customer" && (
                    <Select
                      value={bulkValue}
                      onChange={(event) => setBulkValue(event.target.value)}
                    >
                      <option value="">- Sem empresa -</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.nome}
                        </option>
                      ))}
                    </Select>
                  )}
                  {bulkMode === "department" && (
                    <>
                      <Select
                        value={bulkCustomerId}
                        onChange={(event) => {
                          setBulkCustomerId(event.target.value);
                          setBulkValue("");
                        }}
                      >
                        <option value="">- Selecione a empresa -</option>
                        {customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.nome}
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={bulkValue}
                        onChange={(event) => setBulkValue(event.target.value)}
                        disabled={!bulkCustomerId || bulkCustomerDepartments.isLoading}
                      >
                        <option value="">- Sem departamento -</option>
                        {(bulkCustomerDepartments.data ?? [])
                          .filter((department) => department.active)
                          .map((department) => (
                            <option key={department.id} value={department.id}>
                              {department.name}
                            </option>
                          ))}
                      </Select>
                    </>
                  )}
                  {bulkMode === "profile" && (
                    <Select
                      value={bulkValue}
                      onChange={(event) => setBulkValue(event.target.value)}
                    >
                      <option value="">- Sem perfil -</option>
                      {profiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.nome}
                        </option>
                      ))}
                    </Select>
                  )}
                  {bulkMode === "tags" && (
                    <TagMultiSelect
                      tags={tags}
                      selectedIds={bulkTags}
                      onChange={setBulkTags}
                      placement="down"
                      flow
                    />
                  )}
                  {bulkMode === "email" && (
                    <Input
                      type="email"
                      value={bulkValue}
                      onChange={(event) =>
                        setBulkValue(event.target.value.toLocaleLowerCase("en-US"))
                      }
                      placeholder="email@exemplo.com"
                    />
                  )}
                  {bulkMode === "instances" && (
                    <InstanceMultiSelect
                      instances={visibleInstances}
                      selectedIds={bulkValue ? bulkValue.split(",").filter(Boolean) : []}
                      onChange={(ids) => setBulkValue(ids.join(","))}
                    />
                  )}
                  {selectedBulkCustomField && (
                    <CustomContactFieldInput
                      field={selectedBulkCustomField}
                      value={bulkCustomValue}
                      onChange={setBulkCustomValue}
                    />
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={
                      !bulkAction ||
                      (bulkAction === "update" && !bulkMode) ||
                      (bulkMode === "department" && !bulkCustomerId)
                    }
                    onClick={() => void applyBulkAction()}
                  >
                    <Check className="h-3.5 w-3.5" /> Aplicar
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {loadError && (
          <div role="alert" className="mb-3 rounded-xl border border-border bg-card p-4">
            <p className="text-sm">Não foi possível atualizar os contatos.</p>
            <Button variant="secondary" className="mt-3" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}
        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div className="relative">
            <AlphabetFloatingNav
              availableLetters={availableContactLetters}
              onLetterClick={scrollToContactLetter}
              onFooterClick={scrollToContactsFooter}
            />
            {!loading && !loadError && contacts.length === 0 ? (
              <EmptyState
                icon={<Building2 className="h-5 w-5" />}
                title="Nenhum contato encontrado."
                description="Ajuste os filtros ou cadastre um novo contato."
              />
            ) : (
              <Card
                padding={false}
                className={
                  viewMode === "cards"
                    ? "overflow-visible !rounded-none border-0 bg-transparent shadow-none"
                    : "overflow-visible rounded-none border-0 bg-transparent p-0 shadow-none md:overflow-hidden md:rounded-lg md:border md:border-border md:bg-card md:shadow-card"
                }
              >
                <div className="space-y-3 md:hidden">
                  {loading && (
                    <Card className="p-8 text-center text-sm text-muted-foreground">
                      Carregando...
                    </Card>
                  )}
                  {!loading &&
                    contacts.map((contact) => (
                      <ContactListingCard
                        key={contact.id}
                        contact={contact}
                        anchor={contactAnchorLetters.get(contact.id)}
                        selectable={canUpdateContacts || canDeleteContacts}
                        selected={allFilteredSelected || selectedIds.includes(contact.id)}
                        onSelect={() => toggleContactSelection(contact.id)}
                        actions={
                          <ContactActions
                            contact={contact}
                            canViewContacts={canViewContacts}
                            canStartConversation={canStartConversation}
                            canUpdateContacts={canUpdateContacts}
                            canDeleteContacts={canDeleteContacts}
                            canDuplicateContacts={canCreateContacts}
                            onDuplicate={duplicateContact}
                            onOpenConversation={openConversation}
                            onView={setViewing}
                            onEdit={setEditing}
                            onDelete={setDeleting}
                          />
                        }
                      />
                    ))}
                  {!loading && !loadError && contacts.length === 0 && (
                    <Card className="p-8 text-center text-sm text-muted-foreground">
                      Nenhum contato encontrado.
                    </Card>
                  )}
                </div>
                {viewMode === "list" ? (
                  <div className="hidden overflow-x-auto md:block">
                    <DataTable className="w-full table-fixed text-xs [&_td]:overflow-hidden [&_td]:text-ellipsis">
                      <DataTableHead className="border-b border-border bg-surface-2 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                        <DataTableRow>
                          <DataTableHeaderCell className="w-9 rounded-tl-lg px-2 py-3 font-semibold">
                            {(canUpdateContacts || canDeleteContacts) && (
                              <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={allVisibleSelected}
                                onChange={toggleVisibleSelection}
                                aria-label="Selecionar contatos visíveis"
                              />
                            )}
                          </DataTableHeaderCell>
                          {displayedGridColumns.map((columnKey) => (
                            <DataTableHeaderCell
                              key={columnKey}
                              aria-sort={
                                columnSort?.field === columnKey
                                  ? columnSort.direction === "asc"
                                    ? "ascending"
                                    : "descending"
                                  : "none"
                              }
                              className="min-w-0 px-2 py-3 font-semibold"
                              style={{
                                width: `calc((100% - 248px) / ${displayedGridColumns.length + 1})`,
                              }}
                            >
                              {
                                <ColumnSortButton
                                  label={contactGridColumnLabel(
                                    columnKey,
                                    eligibleGridCustomFields,
                                  )}
                                  direction={
                                    columnSort?.field === columnKey
                                      ? columnSort.direction
                                      : undefined
                                  }
                                  onClick={() => toggleColumnSort(columnKey)}
                                />
                              }
                            </DataTableHeaderCell>
                          ))}
                          <DataTableHeaderCell
                            aria-sort={
                              columnSort?.field === "active"
                                ? columnSort.direction === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                            className="px-2 py-3 font-semibold"
                            style={{
                              width: `calc((100% - 248px) / ${displayedGridColumns.length + 1})`,
                            }}
                          >
                            <ColumnSortButton
                              label="Situação"
                              direction={
                                columnSort?.field === "active" ? columnSort.direction : undefined
                              }
                              onClick={() => toggleColumnSort("active")}
                            />
                          </DataTableHeaderCell>
                          <RecordActionsHeader className="sticky right-0 w-[212px] min-w-9 rounded-tr-lg bg-surface-2 px-2 py-2 text-center font-semibold">
                            Ações
                          </RecordActionsHeader>
                        </DataTableRow>
                      </DataTableHead>
                      <DataTableBody className="divide-y divide-border">
                        {loading && (
                          <DataTableRow>
                            <DataTableCell
                              colSpan={displayedGridColumns.length + 3}
                              className="px-2 py-12 text-center text-sm text-muted-foreground"
                            >
                              Carregando...
                            </DataTableCell>
                          </DataTableRow>
                        )}
                        {!loading &&
                          contacts.map((contact) => (
                            <DataTableRow
                              key={contact.id}
                              data-contact-letter-anchor={
                                contactAnchorLetters.get(contact.id) ?? undefined
                              }
                              className="group transition hover:bg-surface-1/70 scroll-mt-4"
                            >
                              <DataTableCell className="px-2 py-3">
                                {(canUpdateContacts || canDeleteContacts) && (
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4"
                                    checked={
                                      allFilteredSelected || selectedIds.includes(contact.id)
                                    }
                                    onChange={() => toggleContactSelection(contact.id)}
                                    aria-label={`Selecionar ${contact.nome}`}
                                  />
                                )}
                              </DataTableCell>
                              {displayedGridColumns.map((columnKey) => (
                                <DataTableCell key={columnKey} className="max-w-72 px-2 py-3">
                                  <ContactGridValue
                                    columnKey={columnKey}
                                    contact={contact}
                                    customFields={eligibleGridCustomFields}
                                    connectionLabelByValue={connectionLabelByValue}
                                  />
                                </DataTableCell>
                              ))}
                              <DataTableCell className="px-3 py-3">
                                <Badge tone={contact.active === false ? "destructive" : "success"}>
                                  {contact.active === false ? "Inativo" : "Ativo"}
                                </Badge>
                              </DataTableCell>
                              <DataTableCell className="sticky right-0 bg-card px-2 py-3 group-hover:bg-surface-1">
                                <ContactActions
                                  contact={contact}
                                  canDuplicateContacts={canCreateContacts}
                                  onDuplicate={duplicateContact}
                                  canViewContacts={canViewContacts}
                                  canStartConversation={canStartConversation}
                                  canUpdateContacts={canUpdateContacts}
                                  canDeleteContacts={canDeleteContacts}
                                  onOpenConversation={openConversation}
                                  onView={setViewing}
                                  onEdit={setEditing}
                                  onDelete={setDeleting}
                                />
                              </DataTableCell>
                            </DataTableRow>
                          ))}
                        {!loading && !loadError && contacts.length === 0 && (
                          <DataTableRow>
                            <DataTableCell
                              colSpan={displayedGridColumns.length + 3}
                              className="px-2 py-12 text-center text-sm text-muted-foreground"
                            >
                              Nenhum contato encontrado.
                            </DataTableCell>
                          </DataTableRow>
                        )}
                      </DataTableBody>
                    </DataTable>
                  </div>
                ) : (
                  <div className="hidden gap-3 md:grid md:grid-cols-3 2xl:grid-cols-4">
                    {loading && (
                      <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
                        Carregando...
                      </Card>
                    )}
                    {!loading &&
                      contacts.map((contact) => (
                        <ContactListingCard
                          key={contact.id}
                          contact={contact}
                          anchor={contactAnchorLetters.get(contact.id)}
                          selectable={canUpdateContacts || canDeleteContacts}
                          selected={allFilteredSelected || selectedIds.includes(contact.id)}
                          onSelect={() => toggleContactSelection(contact.id)}
                          actions={
                            <ContactActions
                              contact={contact}
                              canViewContacts={canViewContacts}
                              canStartConversation={canStartConversation}
                              canUpdateContacts={canUpdateContacts}
                              canDeleteContacts={canDeleteContacts}
                              canDuplicateContacts={canCreateContacts}
                              onDuplicate={duplicateContact}
                              onOpenConversation={openConversation}
                              onView={setViewing}
                              onEdit={setEditing}
                              onDelete={setDeleting}
                            />
                          }
                        />
                      ))}
                    {!loading && !loadError && contacts.length === 0 && (
                      <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
                        Nenhum contato encontrado.
                      </Card>
                    )}
                  </div>
                )}
                {!loading && contacts.length > 0 && (
                  <div
                    data-contacts-list-footer
                    className={
                      viewMode === "cards"
                        ? "mt-3 overflow-hidden rounded-xl border border-border"
                        : "mt-3 overflow-hidden rounded-xl border border-border md:mt-0 md:rounded-none md:border-0"
                    }
                  >
                    <GridPaginationFooter
                      visible={formatIntegerPtBr(contacts.length)}
                      total={formatIntegerPtBr(total)}
                      page={pageSafe}
                      totalPages={totalPages}
                      pageSize={pageSize}
                      onPage={setPage}
                      onPageSize={setPageSize}
                      pageSizeOptions={PAGE_SIZE_OPTIONS}
                      ariaLabelPrefix="contatos"
                    />
                  </div>
                )}
              </Card>
            )}
          </div>
        </RefreshContent>
        {canCreateContacts && (
          <ContactFormModal
            showRoutingRules
            open={create.open}
            draft={duplicateDraft}
            onClose={() => {
              create.hide();
              setDuplicateDraft(undefined);
            }}
            customers={customers}
            tags={tags}
            departments={departments}
            profiles={profiles}
            instances={visibleInstances}
            onCustomerCreated={(customer) =>
              setCustomers((current) => upsertCustomer(current, customer))
            }
            onDepartmentSaved={(department) =>
              setDepartments((current) => upsertCatalog(current, department))
            }
            onProfileSaved={(profile) => setProfiles((current) => upsertCatalog(current, profile))}
            onSubmit={async (data) => {
              try {
                const contact = await crmApi.createContact(contactPayload(data));
                toast.success(
                  contact.lifecycle === "restored" ? "Contato restaurado" : "Contato criado",
                );
                create.hide();
                setDuplicateDraft(undefined);
                await load();
              } catch (e) {
                toast.error("Falha ao criar", { description: (e as Error).message });
              }
            }}
          />
        )}
        {canUpdateContacts && (
          <ContactFormModal
            showRoutingRules
            open={!!editing}
            initial={editing ?? undefined}
            customers={customers}
            tags={tags}
            departments={departments}
            profiles={profiles}
            instances={visibleInstances}
            onCustomerCreated={(customer) =>
              setCustomers((current) => upsertCustomer(current, customer))
            }
            onDepartmentSaved={(department) =>
              setDepartments((current) => upsertCatalog(current, department))
            }
            onProfileSaved={(profile) => setProfiles((current) => upsertCatalog(current, profile))}
            onClose={() => setEditing(null)}
            onSubmit={async (data) => {
              if (!editing) return;
              try {
                await crmApi.updateContact(editing.id, contactPayload(data));
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ["operations", "history"] }),
                  queryClient.invalidateQueries({ queryKey: ["trixus", "contacts"] }),
                  queryClient.invalidateQueries({ queryKey: ["trixus", "conversations"] }),
                ]);
                toast.success("Contato atualizado");
                setEditing(null);
                await load();
              } catch (e) {
                toast.error("Falha ao salvar", { description: (e as Error).message });
              }
            }}
          />
        )}
        {canViewContacts && (
          <ContactFormModal
            showRoutingRules
            open={!!viewing}
            initial={viewing ?? undefined}
            readOnly
            customers={customers}
            tags={tags}
            departments={departments}
            profiles={profiles}
            instances={visibleInstances}
            onCustomerCreated={() => undefined}
            onDepartmentSaved={() => undefined}
            onProfileSaved={() => undefined}
            onClose={() => setViewing(null)}
            onSubmit={() => undefined}
          />
        )}
        <ActiveConversationOrchestrator
          request={conversationRequest}
          onCancel={() => setConversationRequest(null)}
        />
        {canCreateContacts && (
          <ImportContactsModal
            open={importModal.open}
            onClose={importModal.hide}
            onImport={importContactsRows}
          />
        )}
        {canCreateContacts && (
          <AgendaImportPreviewModal
            open={agendaImportPreview.open}
            loading={agendaImportPreview.loading}
            busy={agendaImportPreview.busy}
            previewLoaded={agendaImportPreview.previewLoaded}
            instances={connectedAgendaInstances}
            connectionId={agendaImportPreview.connectionId}
            total={agendaImportPreview.total}
            skipped={agendaImportPreview.skipped}
            capacity={agendaImportPreview.capacity}
            items={agendaImportPreview.items}
            ignoredItems={agendaImportPreview.ignoredItems}
            selectedPhones={agendaImportPreview.selectedPhones}
            onConnectionIdChange={(connectionId) =>
              setAgendaImportPreview((current) => ({
                ...current,
                connectionId,
                previewLoaded: false,
                capacity: undefined,
                total: 0,
                skipped: 0,
                items: [],
                ignoredItems: [],
                selectedPhones: [],
              }))
            }
            onLoadPreview={loadAgendaImportPreview}
            onSelectedPhonesChange={(selectedPhones) =>
              setAgendaImportPreview((current) => ({ ...current, selectedPhones }))
            }
            onClose={closeAgendaImportPreview}
            onConfirm={confirmAgendaImport}
          />
        )}
        <ExportContactsModal
          open={exportModal.open}
          contactCount={exportableContactCount}
          exportAllRecords={exportAllRecords}
          onExportAllRecordsChange={setExportAllRecords}
          onClose={exportModal.hide}
          onExport={exportContacts}
        />
        {canCreateContacts && (
          <ImportProgressModal
            open={importProgress.open}
            source={importProgress.source}
            current={importProgress.current}
            total={importProgress.total}
            imported={importProgress.imported}
            status={importProgress.status}
            onClose={closeImportProgress}
          />
        )}
        {canDeleteContacts && (
          <DeletionConfirmDialog
            deferInitialOpen
            dependencyOrder={["active-conversations", "conversation-history"]}
            open={!!deleting}
            resourceKey={`contact:${deleting?.id ?? "none"}`}
            onOpenChange={(open) => !open && setDeleting(null)}
            loadImpact={(signal) => crmApi.contactDeletionImpact(deleting!.id, signal)}
            onConfirm={({ snapshotToken, signal }) =>
              crmApi.deleteContact(deleting!.id, snapshotToken, signal)
            }
            onDeleted={() => {
              setDeleting(null);
              void load();
              void queryClient.invalidateQueries({ queryKey: ["operations", "history"] });
            }}
            formatError={(error) => (error as Error).message}
          />
        )}
      </PageContainer>
    </AppShell>
  );
}

function ContactListingCard({
  contact,
  anchor,
  selectable,
  selected,
  onSelect,
  actions,
}: {
  contact: Contact;
  anchor?: string;
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
  actions: React.ReactNode;
}) {
  return (
    <div data-contact-letter-anchor={anchor} className="min-w-0 scroll-mt-4">
      <RecordCard padding={false} className="min-w-0 overflow-hidden">
        <RecordCardSection className="space-y-2 p-4">
          <div className="flex min-w-0 items-center gap-3">
            {selectable && (
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0"
                checked={selected}
                onChange={onSelect}
                aria-label={`Selecionar ${contact.nome}`}
              />
            )}
            <Avatar name={contact.nome} src={contact.avatar_url ?? undefined} size={36} />
            <p title={contact.nome} className="min-w-0 flex-1 truncate text-sm font-semibold">
              {contact.nome}
            </p>
            <Badge tone={contact.active === false ? "destructive" : "success"}>
              {contact.active === false ? "Inativo" : "Ativo"}
            </Badge>
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Phone className="h-3.5 w-3.5 shrink-0" />
            {formatPhoneWithDdi(contact.telefone)}
          </p>
          <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{contact.email || "Sem e-mail"}</span>
          </p>
          <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{contact.customer?.nome || "Sem empresa"}</span>
          </p>
          <div className="border-t border-border pt-2">{actions}</div>
        </RecordCardSection>
      </RecordCard>
    </div>
  );
}

function ContactActions({
  contact,
  canDuplicateContacts,
  onDuplicate,
  canViewContacts,
  canStartConversation,
  canUpdateContacts,
  canDeleteContacts,
  onOpenConversation,
  onView,
  onEdit,
  onDelete,
}: {
  contact: Contact;
  canDuplicateContacts: boolean;
  onDuplicate: (contact: Contact) => void;
  canViewContacts: boolean;
  canStartConversation: boolean;
  canUpdateContacts: boolean;
  canDeleteContacts: boolean;
  onOpenConversation: (contact: Contact) => void;
  onView: (contact: Contact) => void;
  onEdit: (contact: Contact) => void;
  onDelete: (contact: Contact) => void;
}) {
  return (
    <div
      data-record-actions
      data-contact-actions
      className="ml-auto flex min-w-0 w-full max-w-[196px] justify-end gap-1"
    >
      <RecordActionGroup>
        {canViewContacts && (
          <RecordAction
            icon={<Eye />}
            label="Visualizar"
            ariaLabel={`Visualizar ${contact.nome}`}
            onClick={() => onView(contact)}
          />
        )}
        {canDuplicateContacts && (
          <RecordAction
            icon={<Copy />}
            label="Duplicar"
            ariaLabel={`Duplicar ${contact.nome}`}
            onClick={() => onDuplicate(contact)}
          />
        )}
        {canStartConversation && (
          <RecordAction
            data-new-conversation
            icon={<MessageSquarePlus />}
            label="Abrir conversa"
            title={
              contact.active === false
                ? "Contato inativo — reative para abrir uma conversa"
                : "Abrir conversa"
            }
            ariaLabel={`Abrir conversa com ${contact.nome}`}
            disabled={contact.active === false}
            className="record-action-button hover:!border-primary hover:!bg-primary hover:!text-primary-foreground focus-visible:!border-primary focus-visible:!bg-primary focus-visible:!text-primary-foreground"
            onClick={() => onOpenConversation(contact)}
          />
        )}
        {canUpdateContacts && (
          <RecordAction
            icon={<Pencil />}
            label="Editar"
            ariaLabel={`Editar ${contact.nome}`}
            onClick={() => onEdit(contact)}
          />
        )}
        {canDeleteContacts && (
          <RecordAction
            icon={<Trash2 />}
            label="Excluir"
            ariaLabel={`Excluir ${contact.nome}`}
            danger
            className="trash-action"
            onClick={() => onDelete(contact)}
          />
        )}
      </RecordActionGroup>
    </div>
  );
}

function ContactGridConfiguration({
  visibleColumns,
  customFields,
  onToggle,
  onRestore,
  onHideAll,
  onShowAll,
}: {
  visibleColumns: ReadonlySet<ContactGridColumnKey>;
  customFields: ContactCustomField[];
  onToggle: (key: ContactGridColumnKey) => void;
  onRestore: () => void;
  onHideAll: () => void;
  onShowAll: () => void;
}) {
  const [query, setQuery] = React.useState("");
  const normalizedQuery = normalizeGridSearch(query);
  const nativeColumns = CONTACT_GRID_NATIVE_COLUMNS.filter((column) =>
    searchTextMatches(normalizeGridSearch(column.label), normalizedQuery),
  );
  const filteredCustomFields = customFields.filter((field) =>
    searchTextMatches(normalizeGridSearch(field.label), normalizedQuery),
  );

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hidden h-8 w-8 md:inline-flex"
          data-grid-configuration
          aria-label="Configuração de grade"
          title="Configuração de grade"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 normal-case tracking-normal">
        <div className="border-b border-border p-3">
          <p className="mb-2 text-sm font-semibold text-foreground">Configuração de grade</p>
          <SearchInput value={query} onChange={setQuery} placeholder="Buscar campo..." />
        </div>
        <div className="max-h-[min(28rem,60vh)] overflow-y-auto p-3">
          <ContactGridColumnGroup
            title="Campos Nativos"
            items={nativeColumns}
            visibleColumns={visibleColumns}
            onToggle={onToggle}
          />
          {filteredCustomFields.length > 0 && (
            <ContactGridColumnGroup
              title="Campos Adicionais"
              items={filteredCustomFields.map((field) => ({
                key: `custom:${field.id}` as ContactGridColumnKey,
                label: field.label,
              }))}
              visibleColumns={visibleColumns}
              onToggle={onToggle}
              className="mt-3 border-t border-border pt-3"
            />
          )}
          {nativeColumns.length === 0 && filteredCustomFields.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Nenhum campo encontrado.
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1 border-t border-border p-2">
          <Button variant="secondary" size="sm" onClick={onRestore}>
            Restaurar grade
          </Button>
          <Button variant="secondary" size="sm" onClick={onHideAll}>
            Ocultar todas
          </Button>
          <Button variant="secondary" size="sm" onClick={onShowAll}>
            Mostrar todas
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ContactGridColumnGroup({
  title,
  items,
  visibleColumns,
  onToggle,
  className = "",
}: {
  title: string;
  items: ReadonlyArray<{ key: ContactGridColumnKey; label: string }>;
  visibleColumns: ReadonlySet<ContactGridColumnKey>;
  onToggle: (key: ContactGridColumnKey) => void;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <section className={className}>
      <p className="mb-1 text-xs font-semibold text-foreground">{title}</p>
      <div className="space-y-0.5">
        {items.map((item) => (
          <label
            key={item.key}
            className="flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-xs font-normal text-foreground hover:bg-surface-1"
          >
            <span className="truncate">{item.label}</span>
            <Switch
              checked={visibleColumns.has(item.key)}
              onCheckedChange={() => onToggle(item.key)}
              aria-label={`Exibir coluna ${item.label}`}
            />
          </label>
        ))}
      </div>
    </section>
  );
}

function contactGridColumnLabel(key: ContactGridColumnKey, customFields: ContactCustomField[]) {
  if (key.startsWith("custom:")) {
    return customFields.find((field) => field.id === key.slice("custom:".length))?.label ?? "Campo";
  }
  return CONTACT_GRID_NATIVE_COLUMNS.find((column) => column.key === key)?.label ?? "Campo";
}

function ContactGridValue({
  columnKey,
  contact,
  customFields,
  connectionLabelByValue,
}: {
  columnKey: ContactGridColumnKey;
  contact: Contact;
  customFields: ContactCustomField[];
  connectionLabelByValue: Map<string, string>;
}) {
  if (columnKey.startsWith("custom:")) {
    const fieldId = columnKey.slice("custom:".length);
    const field = customFields.find((item) => item.id === fieldId);
    const value =
      contact.customFields?.[fieldId] ??
      contact.customFieldValues?.find((item) => item.fieldId === fieldId)?.value;
    if (field && customFieldFormat(field) === "city") {
      return <CityReferenceLabel cityId={String(value ?? "")} />;
    }
    return <span className="block truncate text-xs">{formatContactGridValue(value, field)}</span>;
  }

  switch (columnKey) {
    case "native:name":
      return (
        <div className="flex min-w-44 items-center gap-3">
          <Avatar name={contact.nome} src={contact.avatar_url ?? undefined} size={30} />
          <span className="truncate font-medium">{contact.nome}</span>
        </div>
      );
    case "native:whatsapp":
      return (
        <span className="whitespace-nowrap font-mono text-xs">
          {formatPhoneWithDdi(contact.telefone)}
        </span>
      );
    case "native:email":
      return <span className="block max-w-64 truncate text-xs">{contact.email || "-"}</span>;
    case "native:instances": {
      const values =
        contact.instanceIds.length > 0 ? contact.instanceIds : [contact.instancia].filter(Boolean);
      const labels = values
        .map((value) => connectionLabelByValue.get(value!) ?? value)
        .filter(Boolean);
      return <span className="block max-w-64 truncate text-xs">{labels.join(", ") || "-"}</span>;
    }
    case "native:customer":
      return contact.customer ? (
        <span
          className="inline-flex max-w-56 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: `${contact.customer.cor ?? "#3B82F6"}1f`,
            borderColor: `${contact.customer.cor ?? "#3B82F6"}66`,
            color: contact.customer.cor ?? "#3B82F6",
          }}
        >
          <Link2 className="h-3 w-3 shrink-0" />
          <span className="truncate">{contact.customer.nome}</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">Não vinculado</span>
      );
    case "native:department":
      return (
        <span className="text-xs">
          {contact.customerDepartment?.name ?? contact.effectiveDepartment?.name ?? "-"}
        </span>
      );
    case "native:profile":
      return <span className="text-xs">{contact.contactProfile?.nome ?? "-"}</span>;
    case "native:tags":
      return (
        <span className="block max-w-64 truncate text-xs">
          {contact.tags.map((tag) => tag.nome).join(", ") || "-"}
        </span>
      );
    case "native:managementLevel":
      return <span className="text-xs">{contact.nivel_gerencia ?? "-"}</span>;
    case "native:createdAt":
      return (
        <span className="whitespace-nowrap text-xs">
          {formatContactGridDate(contact.createdAt)}
        </span>
      );
    case "native:updatedAt":
      return (
        <span className="whitespace-nowrap text-xs">
          {formatContactGridDate(contact.updatedAt)}
        </span>
      );
  }
}

function formatContactGridValue(value: unknown, field?: ContactCustomField) {
  if (value == null || value === "") return "-";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (field?.type === "date") return formatContactGridDate(String(value));
  if (Array.isArray(value)) return value.join(", ") || "-";
  return String(value);
}

function CityReferenceLabel({ cityId }: { cityId: string }) {
  const city = useQuery({
    queryKey: ["locations", "city", cityId],
    queryFn: () => locationApi.city(cityId),
    enabled: Boolean(cityId),
    staleTime: 60 * 60 * 1000,
  });
  if (!cityId) return <span className="text-xs">-</span>;
  if (city.isPending) return <span className="text-xs text-muted-foreground">Carregando...</span>;
  if (!city.data) return <span className="text-xs text-destructive">Cidade indisponível</span>;
  return (
    <span className="block truncate text-xs">
      {[city.data.name, city.data.divisionName || city.data.divisionCode, city.data.countryName]
        .filter(Boolean)
        .join(" — ")}
    </span>
  );
}

function formatContactGridDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  return displayDateTime(date, undefined, value);
}

function normalizeGridSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function AlphabetFloatingNav({
  availableLetters,
  onLetterClick,
  onFooterClick,
}: {
  availableLetters: Set<string>;
  onLetterClick: (letter: string) => void;
  onFooterClick: () => void;
}) {
  return (
    <div className="pointer-events-none absolute bottom-14 right-[-2.75rem] top-2 z-10 hidden items-start xl:flex">
      <div className="pointer-events-auto sticky top-24 flex max-h-[calc(100dvh-8rem)] flex-col items-center gap-0.5 rounded-full border border-border bg-card/95 p-1 shadow-card backdrop-blur">
        {CONTACT_ALPHABET.map((letter) => {
          const available = availableLetters.has(letter);
          return (
            <button
              key={letter}
              type="button"
              disabled={!available}
              onClick={() => onLetterClick(letter)}
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold transition ${
                available
                  ? "text-muted-foreground hover:bg-primary hover:text-primary-foreground"
                  : "cursor-not-allowed text-muted-foreground/30"
              }`}
              title={available ? `Ir para contatos com ${letter}` : undefined}
            >
              {letter}
            </button>
          );
        })}
        <div className="my-0.5 h-px w-4 bg-border" />
        <button
          type="button"
          onClick={onFooterClick}
          className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition hover:bg-primary hover:text-primary-foreground"
          title="Ir para o rodapé"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
function AgendaImportPreviewModal({
  open,
  loading,
  busy,
  previewLoaded,
  instances,
  connectionId,
  total,
  skipped,
  capacity,
  items,
  ignoredItems,
  selectedPhones,
  onConnectionIdChange,
  onLoadPreview,
  onSelectedPhonesChange,
  onClose,
  onConfirm,
}: {
  open: boolean;
  loading: boolean;
  busy: boolean;
  previewLoaded: boolean;
  instances: ContactInstanceOption[];
  connectionId: string;
  total: number;
  skipped: number;
  items: ApiAgendaImportContact[];
  capacity?: { limit: number | null; active: number; available: number | null };
  ignoredItems: ApiAgendaImportIgnoredContact[];
  selectedPhones: string[];
  onConnectionIdChange: (connectionId: string) => void;
  onLoadPreview: (connectionId: string) => void | Promise<void>;
  onSelectedPhonesChange: (phones: string[]) => void;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const [query, setQuery] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<"available" | "ignored">("available");
  const [availableStatusFilter, setAvailableStatusFilter] = React.useState<
    "all" | "new" | "registered"
  >("all");
  const [ignoredReasonFilter, setIgnoredReasonFilter] = React.useState("all");
  const [listScrolling, setListScrolling] = React.useState(false);
  const listScrollTimerRef = React.useRef<number | null>(null);
  const requiresConnectionSelection = instances.length > 1;
  const hasPreviewLoaded = loading || previewLoaded;
  const selectedSet = React.useMemo(() => new Set(selectedPhones), [selectedPhones]);
  const ignoredFilterOptions = React.useMemo(
    () => [
      {
        key: "missing_name",
        label: "Nome indisponível",
        reasons: ["Nome indisponivel"],
      },
      {
        key: "invalid_phone",
        label: "Telefone inválido",
        reasons: ["Telefone inválido"],
      },
    ],
    [],
  );
  const ignoredFilterCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const option of ignoredFilterOptions) {
      counts.set(
        option.key,
        ignoredItems.filter((item) => option.reasons.includes(item.reason)).length,
      );
    }
    return counts;
  }, [ignoredFilterOptions, ignoredItems]);

  const allIgnoredFilterOption = React.useMemo(
    () => ({
      key: "all",
      label: "Todos",
      reasons: ignoredFilterOptions.flatMap((option) => option.reasons),
    }),
    [ignoredFilterOptions],
  );
  const visibleIgnoredFilterOptions = React.useMemo(
    () => [allIgnoredFilterOption, ...ignoredFilterOptions],
    [allIgnoredFilterOption, ignoredFilterOptions],
  );
  const selectedIgnoredFilter =
    visibleIgnoredFilterOptions.find((option) => option.key === ignoredReasonFilter) ??
    allIgnoredFilterOption;
  const alreadyRegisteredItems = React.useMemo(
    () =>
      ignoredItems
        .filter((item) =>
          ["Contato já cadastrado ativo", "Contato já cadastrado ativo"].includes(item.reason),
        )
        .filter((item) => item.normalizedPhone)
        .map((item) => ({
          name: item.name || "Sem nome",
          phone: item.phone || item.normalizedPhone || "",
          normalizedPhone: item.normalizedPhone || item.phone,
          avatarUrl: null as string | null,
          registered: true as const,
        })),
    [ignoredItems],
  );
  const alreadyRegisteredCount = alreadyRegisteredItems.length;
  const ignoredCount = React.useMemo(
    () =>
      ignoredFilterOptions.reduce(
        (sum, option) => sum + (ignoredFilterCounts.get(option.key) ?? 0),
        0,
      ),
    [ignoredFilterCounts, ignoredFilterOptions],
  );

  const ignoredExportItems = React.useMemo(
    () =>
      ignoredItems.filter((item) =>
        ignoredFilterOptions.some((option) => option.reasons.includes(item.reason)),
      ),
    [ignoredFilterOptions, ignoredItems],
  );
  const phoneContactsCount = items.length + ignoredCount + alreadyRegisteredCount;
  const importablePhoneSet = React.useMemo(
    () => new Set(items.map((item) => item.normalizedPhone).filter(Boolean)),
    [items],
  );
  const agendaImportCount = selectedPhones.filter((phone) => importablePhoneSet.has(phone)).length;
  const ignoredReasonLabel = (reason: string) =>
    ignoredFilterOptions.find((option) => option.reasons.includes(reason))?.label ?? reason;
  const availableItems = React.useMemo(
    () => [
      ...items.map((item) => ({ ...item, registered: false as const })),
      ...alreadyRegisteredItems,
    ],
    [alreadyRegisteredItems, items],
  );
  const filteredAvailableItems = React.useMemo(() => {
    const search = normalizeHeader(query);
    return availableItems.filter((item) => {
      const matchesStatus =
        availableStatusFilter === "all" ||
        (availableStatusFilter === "registered" ? item.registered : !item.registered);
      const matchesSearch =
        !search ||
        searchTextMatches(
          normalizeHeader(`${item.name} ${item.phone} ${item.normalizedPhone}`),
          search,
        );
      return matchesStatus && matchesSearch;
    });
  }, [availableItems, availableStatusFilter, query]);
  const filteredIgnoredItems = React.useMemo(() => {
    const search = normalizeHeader(query);
    return ignoredItems.filter((item) => {
      const matchesReason = selectedIgnoredFilter.reasons.includes(item.reason);
      const matchesSearch =
        !search ||
        searchTextMatches(normalizeHeader(`${item.name} ${item.phone} ${item.reason}`), search);
      return matchesReason && matchesSearch;
    });
  }, [ignoredItems, query, selectedIgnoredFilter]);
  const allSelected = items.length > 0 && selectedPhones.length === items.length;

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveTab("available");
      setAvailableStatusFilter("all");
      setIgnoredReasonFilter("all");
      setListScrolling(false);
    }
  }, [open]);

  React.useEffect(
    () => () => {
      if (listScrollTimerRef.current) window.clearTimeout(listScrollTimerRef.current);
    },
    [],
  );

  const toggleAll = () => {
    onSelectedPhonesChange(allSelected ? [] : items.map((item) => item.normalizedPhone));
  };
  const toggleItem = (phone: string) => {
    onSelectedPhonesChange(
      selectedSet.has(phone)
        ? selectedPhones.filter((item) => item !== phone)
        : [...selectedPhones, phone],
    );
  };
  const handleListScroll = () => {
    setListScrolling(true);
    if (listScrollTimerRef.current) window.clearTimeout(listScrollTimerRef.current);
    listScrollTimerRef.current = window.setTimeout(() => setListScrolling(false), 800);
  };

  const primaryAction = requiresConnectionSelection && !hasPreviewLoaded;
  const canShowPreviewControls = previewLoaded && !loading;
  const capacityMessage = agendaCapacityMessage(capacity);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importar Agenda Telefônica"
      size="xl"
      footer={
        <>
          {!previewLoaded && (
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
          )}
          {(primaryAction || activeTab === "available") && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void (primaryAction ? onLoadPreview(connectionId) : onConfirm())}
              disabled={
                busy || loading || (primaryAction ? !connectionId : agendaImportCount === 0)
              }
            >
              {busy
                ? "Importando..."
                : primaryAction
                  ? "Buscar contatos"
                  : `Importar ${formatIntegerPtBr(agendaImportCount)} contato(s)`}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        {requiresConnectionSelection && (
          <Field label="Instância WhatsApp *">
            <Select
              value={connectionId}
              onChange={(event) => onConnectionIdChange(event.target.value)}
              disabled={busy || loading}
            >
              <option value="">- Selecione -</option>
              {instances.map((instance) => (
                <option key={instance.id} value={instance.id}>
                  {instance.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="min-w-0 rounded-lg border border-border bg-surface-1 px-3 py-2">
            <p className="truncate whitespace-nowrap text-xs text-muted-foreground">
              Contatos do Telefone
            </p>
            <p className="text-base font-semibold text-foreground">
              {formatIntegerPtBr(phoneContactsCount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-surface-1 px-3 py-2">
            <p className="truncate whitespace-nowrap text-xs text-muted-foreground">
              Já cadastrados
            </p>
            <p className="text-base font-semibold text-foreground">
              {formatIntegerPtBr(alreadyRegisteredCount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-surface-1 px-3 py-2">
            <p className="truncate whitespace-nowrap text-xs text-muted-foreground">Ignorados</p>
            <p className="text-base font-semibold text-foreground">
              {formatIntegerPtBr(ignoredCount)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-border bg-surface-1 px-3 py-2">
            <p className="truncate whitespace-nowrap text-xs text-muted-foreground">Disponíveis</p>
            <p className="text-base font-semibold text-foreground">
              {formatIntegerPtBr(items.length)}
            </p>
          </div>
        </div>

        {canShowPreviewControls && capacityMessage && (
          <p
            role="status"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
          >
            {capacityMessage}
          </p>
        )}

        {hasPreviewLoaded && (
          <div className="flex gap-2 border-b border-border">
            <button
              type="button"
              onClick={() => setActiveTab("available")}
              className={`border-b-2 px-3 py-2 text-sm font-medium transition ${
                activeTab === "available"
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              Disponíveis
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("ignored")}
              className={`border-b-2 px-3 py-2 text-sm font-medium transition ${
                activeTab === "ignored"
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              Ignorados
            </button>
          </div>
        )}

        {canShowPreviewControls && (
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Buscar por nome ou WhatsApp..."
          />
        )}

        {canShowPreviewControls &&
          (activeTab === "available" ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-surface-1 p-3 text-sm">
                <Field label="Tipo">
                  <Select
                    value={availableStatusFilter}
                    onChange={(event) =>
                      setAvailableStatusFilter(event.target.value as "all" | "new" | "registered")
                    }
                    disabled={loading || busy}
                  >
                    <option value="all">Todos ({formatIntegerPtBr(availableItems.length)})</option>
                    <option value="new">
                      Contatos não cadastrados ({formatIntegerPtBr(items.length)})
                    </option>
                    <option value="registered">
                      Cadastrados ({formatIntegerPtBr(alreadyRegisteredCount)})
                    </option>
                  </Select>
                </Field>
              </div>
              {availableStatusFilter !== "registered" && (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={loading || busy || !items.length}
                    onChange={toggleAll}
                    className="h-4 w-4 accent-primary"
                  />
                  Selecionar todos os contatos disponíveis
                </label>
              )}
            </div>
          ) : (
            <div className="grid gap-3 rounded-lg border border-border bg-surface-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
              <Field label="Tipo">
                <Select
                  value={ignoredReasonFilter}
                  onChange={(event) => setIgnoredReasonFilter(event.target.value)}
                  disabled={loading || busy}
                >
                  {visibleIgnoredFilterOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label} (
                      {formatIntegerPtBr(
                        option.key === "all"
                          ? ignoredCount
                          : (ignoredFilterCounts.get(option.key) ?? 0),
                      )}
                      )
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => downloadAgendaIgnoredTemplate(ignoredExportItems)}
                  disabled={loading || busy || ignoredExportItems.length === 0}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Gerar Excel
                </Button>
              </div>
            </div>
          ))}

        <div
          onScroll={handleListScroll}
          className={`agenda-import-scroll max-h-[46vh] space-y-2 pr-1 ${listScrolling ? "is-scrolling" : ""}`}
        >
          {loading ? (
            <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
              Buscando contatos na instância WhatsApp...
            </div>
          ) : activeTab === "ignored" ? (
            filteredIgnoredItems.length ? (
              filteredIgnoredItems.map((item, index) => (
                <label
                  key={`${item.phone}-${index}`}
                  className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2"
                >
                  <Avatar name={item.name || item.phone || "Contato"} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {item.name || "Sem nome"}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.phone || "Sem telefone"}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full border border-border bg-surface-1 px-2 py-0.5 text-xs text-muted-foreground">
                    {ignoredReasonLabel(item.reason)}
                  </span>
                </label>
              ))
            ) : (
              <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
                Nenhum contato ignorado encontrado.
              </div>
            )
          ) : filteredAvailableItems.length ? (
            filteredAvailableItems.map((item) => (
              <label
                key={`${item.registered ? "registered" : "new"}-${item.normalizedPhone}`}
                className={`flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 ${
                  item.registered
                    ? "cursor-not-allowed"
                    : "cursor-pointer transition hover:border-primary/60"
                }`}
              >
                <input
                  type="checkbox"
                  checked={!item.registered && selectedSet.has(item.normalizedPhone)}
                  disabled={busy || item.registered}
                  onChange={() => {
                    if (!item.registered) toggleItem(item.normalizedPhone);
                  }}
                  className="h-4 w-4 accent-primary disabled:cursor-not-allowed disabled:opacity-60"
                />
                <Avatar name={item.name} src={item.avatarUrl} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {item.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {formatPhoneWithDdi(item.phone)}
                  </span>
                </span>
                {item.registered && (
                  <span className="shrink-0 rounded-full border border-border bg-surface-1 px-2 py-0.5 text-xs text-muted-foreground">
                    Contato já cadastrado
                  </span>
                )}
              </label>
            ))
          ) : (
            <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
              {availableStatusFilter === "registered"
                ? "Nenhum contato cadastrado encontrado."
                : availableStatusFilter === "new"
                  ? "Nenhum contato não cadastrado encontrado."
                  : "Nenhum contato disponível para importação."}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ImportContactsModal({
  open,
  onClose,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (rows: string[][]) => Promise<void>;
}) {
  const [file, setFile] = React.useState<File | null>(null);
  const [validRows, setValidRows] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setFile(null);
    setValidRows(0);
    setBusy(false);
  }, [open]);

  const selectFile = (selected: File | null) => {
    setFile(selected);
    setValidRows(0);
  };

  const confirm = async () => {
    if (!file) {
      toast.error("Selecione um arquivo para importar.");
      return;
    }
    setBusy(true);
    try {
      const rows = await parseSpreadsheetFile(file);
      const valid = countValidImportRows(rows);
      setValidRows(valid);
      if (!valid) {
        toast.error("Nenhum contato válido encontrado.");
        return;
      }
      await onImport(rows);
      onClose();
    } catch (error) {
      toast.error("Falha ao importar arquivo", { description: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importar Contatos"
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" onClick={confirm} disabled={busy || !file}>
            {busy ? "Importando..." : "Confirmar importação"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-destructive">Templates Modelo</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-normal text-muted-foreground underline transition hover:text-primary"
              onClick={() => downloadImportTemplate("csv")}
            >
              <Download className="h-3.5 w-3.5" /> Modelo CSV
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-normal text-muted-foreground underline transition hover:text-primary"
              onClick={() => downloadImportTemplate("xls")}
            >
              <Download className="h-3.5 w-3.5" /> Modelo XLS
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-normal text-muted-foreground underline transition hover:text-primary"
              onClick={() => downloadImportTemplate("xlsx")}
            >
              <Download className="h-3.5 w-3.5" /> Modelo XLSX
            </button>
          </div>
        </div>
        <div className="border-t border-border" />
        <Field label="Arquivo *">
          <label className="flex min-h-20 cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface-1 px-5 py-4 text-sm transition hover:border-primary">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-card text-muted-foreground">
              <FileUp className="h-5 w-5" />
            </span>
            <span className="min-w-0 truncate text-base">
              {file ? file.name : "Clique aqui para selecionar o arquivo"}
            </span>
            <input
              type="file"
              accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <p className="mt-2 text-xs italic text-muted-foreground">
            Arquivos aceitos: XLSX, XLS e CSV. O modelo deve conter ao menos as colunas Contato e
            WhatsApp.
          </p>
        </Field>
        {file && validRows > 0 && (
          <div className="rounded-lg border border-border p-3 text-sm">
            <p className="font-medium">{file.name}</p>
            <p className="text-xs text-muted-foreground">
              {validRows} contato(s) válido(s) pronto(s) para importação.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ExportContactsModal({
  open,
  contactCount,
  exportAllRecords,
  onExportAllRecordsChange,
  onClose,
  onExport,
}: {
  open: boolean;
  contactCount: number;
  exportAllRecords: boolean;
  onExportAllRecordsChange: (value: boolean) => void;
  onClose: () => void;
  onExport: (format: "csv" | "xlsx") => void | Promise<void>;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Exportar Contatos" size="sm">
      <div className="space-y-3">
        <div className="rounded-lg border border-border bg-surface-1 px-4 py-3">
          <p className="text-sm font-semibold text-foreground">
            {contactCount} contato(s) para exportar
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Grupos não entram na exportação de contatos.
          </p>
        </div>

        <div className="grid gap-2">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm transition hover:bg-surface-1"
            onClick={() => void onExport("csv")}
          >
            <Download className="h-4 w-4" /> Exportar CSV
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm transition hover:bg-surface-1"
            onClick={() => void onExport("xlsx")}
          >
            <FileSpreadsheet className="h-4 w-4" /> Exportar Excel
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={exportAllRecords}
            onChange={(event) => onExportAllRecordsChange(event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Exportar todos os Registros
        </label>
      </div>
    </Modal>
  );
}

function ImportProgressModal({
  open,
  source,
  current,
  total,
  imported,
  status,
  onClose,
}: {
  open: boolean;
  source: ImportSource | null;
  current: number;
  total: number;
  imported: number;
  status: ImportProgressStatus;
  onClose: () => void;
}) {
  const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
  const sourceLabel = source === "agenda" ? "agenda" : "Excel/CSV";
  const done = status !== "running";
  const statusText =
    status === "completed"
      ? "Importação concluída"
      : status === "partial"
        ? "Importação parcial"
        : status === "cancelled"
          ? "Importação cancelada"
          : "Importando contatos";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Importação de Contatos"
      size="sm"
      footer={
        done ? (
          <Button variant="primary" size="sm" onClick={onClose}>
            Concluir
          </Button>
        ) : null
      }
    >
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-foreground">{statusText}</p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-foreground">
              {source === "agenda" && !done
                ? "Aguardando confirmação da importação"
                : `${formatIntegerPtBr(imported)} de ${formatIntegerPtBr(total)} contatos importados`}
            </span>
            <span className="text-muted-foreground">
              {source === "agenda" && !done ? `${percent}% estimado` : `${percent}%`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ContactFormModal({
  open,
  onClose,
  onSubmit,
  initial,
  draft,
  defaultInstanceId,
  defaultCustomerId,
  lockCustomer = false,
  customers,
  tags,
  profiles,
  instances,
  onCustomerCreated,
  onProfileSaved,
  readOnly = false,
  showRoutingRules = false,
}: {
  showRoutingRules?: boolean;
  open: boolean;
  onClose: () => void;
  customers: Customer[];
  tags: Tag[];
  departments: ContactCatalog[];
  profiles: ContactCatalog[];
  instances: ContactInstanceOption[];
  onCustomerCreated: (customer: Customer) => void;
  onDepartmentSaved: (department: ContactCatalog) => void;
  onProfileSaved: (profile: ContactCatalog) => void;
  onSubmit: (data: {
    routing?: ApiContactRoutingDraft;
    active: boolean;
    nome: string;
    telefone: string;
    countryCode?: string;
    customer_id: string | null;
    customerBranchId: string | null;
    customerDepartmentId: string | null;
    email: string | null;
    contactProfileId: string | null;
    instanceIds: string[];
    tag_ids: string[];
    customFields: Record<string, string | boolean>;
    avatarUrl: string | null;
  }) => void | Promise<void>;
  initial?: Contact;
  draft?: Contact;
  defaultInstanceId?: string;
  defaultCustomerId?: string;
  lockCustomer?: boolean;
  readOnly?: boolean;
}) {
  const canReadAdditionalFields = useSession(
    (state) => state.user?.permissions?.includes("contacts.additional_fields.read") ?? false,
  );
  const canCreateTags = useSession(
    (state) => state.user?.permissions?.includes("chat.tags.create") ?? false,
  );
  const [nome, setNome] = React.useState("");
  const [active, setActive] = React.useState(true);
  const [telefone, setTelefone] = React.useState("");
  const [countryCode, setCountryCode] = React.useState("55");
  const [customerId, setCustomerId] = React.useState("");
  const [corporateEnabled, setCorporateEnabled] = React.useState(false);
  const [customerBranchId, setCustomerBranchId] = React.useState("");
  const [customerDepartmentId, setCustomerDepartmentId] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);
  const [contactProfileId, setContactProfileId] = React.useState("");
  const [instanceIds, setInstanceIds] = React.useState<string[]>([]);
  const [tagIds, setTagIds] = React.useState<string[]>([]);
  const [availableTags, setAvailableTags] = React.useState<Tag[]>(tags);
  const [customFields, setCustomFields] = React.useState<Record<string, string | boolean>>({});
  const [customFieldDefinitions, setCustomFieldDefinitions] = React.useState<ContactCustomField[]>(
    [],
  );
  const [activeContactTab, setActiveContactTab] = React.useState("Geral");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [photoPreviewOpen, setPhotoPreviewOpen] = React.useState(false);
  const customersManager = useDisclosure();
  const departmentsManager = useDisclosure();
  const profilesManager = useDisclosure();
  const tagsManager = useDisclosure();
  const initializedFormSession = React.useRef<string | null>(null);
  const customerBranches = useQuery({
    queryKey: ["trixus", "customer-branches", "contact-form", customerId],
    queryFn: () => crmApi.listCustomerBranches(customerId),
    enabled: open && Boolean(customerId),
  });
  const customerDepartments = useQuery({
    queryKey: ["trixus", "customer-departments", "contact-form", customerId],
    queryFn: () => crmApi.listCustomerDepartments(customerId),
    enabled: open && Boolean(customerId),
  });

  React.useEffect(() => {
    if (!open) {
      initializedFormSession.current = null;
      return;
    }
    const source = initial ?? draft;
    const sessionKey = initial?.id ?? (draft ? "duplicate:" + draft.id : "new-contact");
    if (initializedFormSession.current === sessionKey) return;
    initializedFormSession.current = sessionKey;
    setActive(source?.active ?? true);
    setNome(source?.nome ?? "");
    const initialPhone = splitPhoneByCountry(source?.telefone ?? "");
    setCountryCode(initialPhone.countryCode);
    setTelefone(
      initialPhone.localPhone
        ? formatPhoneDraftOnBlur(initialPhone.localPhone, initialPhone.countryCode)
        : "",
    );
    setCustomerId(source?.customer_id ?? defaultCustomerId ?? "");
    setCorporateEnabled(
      Boolean(
        source?.customer_id ||
        defaultCustomerId ||
        source?.customerBranchId ||
        source?.customerDepartmentId ||
        source?.contactProfileId,
      ),
    );
    setCustomerBranchId(source?.customerBranchId ?? "");
    setCustomerDepartmentId(source?.customerDepartmentId ?? "");
    setEmail((source?.email ?? "").toLocaleLowerCase("en-US"));
    setAvatarUrl(source?.avatar_url ?? null);
    setContactProfileId(source?.contactProfileId ?? "");
    setInstanceIds(
      canonicalContactInstanceIds(
        source?.instanceIds ??
          (source?.instancia ? [source.instancia] : defaultInstanceId ? [defaultInstanceId] : []),
        instances,
      ),
    );
    setTagIds(source?.tags.map((tag) => tag.id) ?? []);
    setAvailableTags(tags);
    setCustomFields(source?.customFields ?? {});
    setActiveContactTab("Geral");
    setErrors({});
    setPhotoPreviewOpen(false);
    if (canReadAdditionalFields) {
      void crmApi
        .listContactCustomFields()
        .then(setCustomFieldDefinitions)
        .catch(() => setCustomFieldDefinitions([]));
    } else {
      setCustomFieldDefinitions([]);
    }
  }, [
    canReadAdditionalFields,
    defaultCustomerId,
    defaultInstanceId,
    initial,
    draft,
    instances,
    open,
    tags,
  ]);

  React.useEffect(() => {
    setErrors((current) => {
      const next = { ...current };
      if (nome.trim().length >= 2) delete next.nome;
      if (isValidPhoneForCountry(telefone, countryCode)) delete next.telefone;
      if (!email.trim() || /^\S+@\S+\.\S+$/.test(email.trim())) delete next.email;
      for (const field of customFieldDefinitions) {
        const errorKey = `custom_${field.id}`;
        const value = String(customFields[field.id] ?? "");
        const format = customFieldFormat(field);
        if ((!field.required || value.trim()) && (!format || !customFieldError(value, format))) {
          delete next[errorKey];
        }
      }
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [countryCode, customFieldDefinitions, customFields, email, nome, telefone]);

  const contactTabs = React.useMemo(
    () => uniqueLabels(["Geral", ...customFieldDefinitions.map(normalizeContactCustomFieldTab)]),
    [customFieldDefinitions],
  );
  const showContactTabs = customFieldDefinitions.length > 0 || contactTabs.length > 1;
  const groupedCustomFields = React.useMemo(() => {
    const groups = new Map<string, ContactCustomField[]>();
    for (const field of customFieldDefinitions) {
      if (normalizeContactCustomFieldTab(field) !== activeContactTab) continue;
      const group = normalizeContactCustomFieldGroup(field);
      groups.set(group, [...(groups.get(group) ?? []), field]);
    }
    return Array.from(groups.entries());
  }, [activeContactTab, customFieldDefinitions]);

  const handleCountryCodeChange = (nextCode: string) => {
    setCountryCode(nextCode);
    setTelefone((current) => formatPhoneDraftOnBlur(current, nextCode));
  };

  const handlePhoneChange = (value: string) => {
    const parsed = parsePhoneDraftInput(value, countryCode);
    if (parsed.countryCode !== countryCode) setCountryCode(parsed.countryCode);
    setTelefone(phoneDraftByCountry(parsed.localPhone, parsed.countryCode));
  };

  const handlePhoneBlur = () => {
    setTelefone((current) => formatPhoneDraftOnBlur(current, countryCode));
  };

  const [routingDraft, setRoutingDraft] = React.useState<ApiContactRoutingDraft | undefined>();
  const routingEntitlements = useTenantEntitlements(open);
  React.useEffect(() => {
    setRoutingDraft(undefined);
  }, [open, initial?.id]);

  const handle = () => {
    const errs: Record<string, string> = {};
    const requiredFields: string[] = [];
    if (!nome.trim() || nome.trim().length < 2) {
      errs.nome = "Informe o nome.";
      requiredFields.push("Nome");
    }
    if (!isValidPhoneForCountry(telefone, countryCode)) {
      errs.telefone = "WhatsApp inválido.";
      requiredFields.push("WhatsApp");
    }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = "E-mail inválido.";
    const normalizedCustomFields = normalizeCustomFieldValues(customFields, customFieldDefinitions);
    for (const field of customFieldDefinitions) {
      const format = customFieldFormat(field);
      const formatError = format
        ? customFieldError(String(normalizedCustomFields[field.id] ?? ""), format)
        : null;
      if (formatError) errs[`custom_${field.id}`] = formatError;
      if (field.required && !String(normalizedCustomFields[field.id] ?? "").trim()) {
        errs[`custom_${field.id}`] = "Campo obrigatório.";
        requiredFields.push(field.label);
      }
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      if (requiredFields.length) showRequiredFieldsToast(requiredFields);
      else toast.error("Revise os campos inválidos.");
      return;
    }
    const validInstanceIds = canonicalContactInstanceIds(instanceIds, instances);
    if (validInstanceIds.length !== instanceIds.length) {
      setInstanceIds(validInstanceIds);
      toast.info("Referências antigas de instância foram removidas deste contato.");
    }
    void onSubmit({
      routing: routingDraft,
      active,
      nome: nome.trim(),
      telefone,
      countryCode,
      customer_id: customerId || null,
      customerBranchId: customerBranchId || null,
      customerDepartmentId: customerDepartmentId || null,
      email: email.trim() || null,
      contactProfileId: contactProfileId || null,
      instanceIds: validInstanceIds,
      tag_ids: tagIds,
      customFields: normalizedCustomFields,
      avatarUrl,
    });
  };

  if (readOnly)
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Visualizar Contato"
        size="lg"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <ContactFormLog contact={initial} />
            <Button size="sm" variant="secondary" onClick={onClose}>
              Fechar
            </Button>
          </div>
        }
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            ...(avatarUrl
              ? [
                  [
                    "Foto",
                    <img
                      key="photo"
                      src={avatarUrl}
                      alt={nome}
                      className="h-20 w-20 rounded-full object-cover"
                    />,
                  ],
                ]
              : []),
            ["Situação", active ? "Ativo" : "Inativo"],
            ["Nome", nome || "-"],
            ["WhatsApp", telefone ? `+${countryCode} ${telefone}` : "-"],
            ["E-mail", email || "-"],
            ["Empresa do Contato", customers.find((row) => row.id === customerId)?.nome || "-"],
            [
              "Departamento",
              (customerDepartments.data ?? []).find((row) => row.id === customerDepartmentId)
                ?.name || (customerDepartmentId ? "Carregando..." : "-"),
            ],
            [
              "Filial",
              (customerBranches.data ?? []).find((row) => row.id === customerBranchId)?.name ||
                (customerBranchId ? "Carregando..." : "-"),
            ],
            ["Perfil do Contato", profiles.find((row) => row.id === contactProfileId)?.nome || "-"],
            [
              "Instâncias",
              instances
                .filter((row) =>
                  [row.id, row.value, row.externalReference].some(
                    (id) => id && instanceIds.includes(id),
                  ),
                )
                .map((row) => row.name)
                .join(", ") || "-",
            ],
            [
              "Etiquetas",
              availableTags
                .filter((row) => tagIds.includes(row.id))
                .map((row) => row.nome)
                .join(", ") || "-",
            ],
          ]}
        />
        {canReadAdditionalFields && customFieldDefinitions.length > 0 && (
          <ReadonlySection
            title="Dados adicionais"
            rows={customFieldDefinitions.map((field) => [
              field.label,
              formatContactGridValue(customFields[field.id], field),
            ])}
          />
        )}
      </Modal>
    );

  const saveLabel = registrationSaveLabel(Boolean(initial));

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={readOnly ? "Visualizar Contato" : initial ? "Editar Contato" : "Novo Contato"}
        description=""
        size="xl"
        className="sm:!max-w-[432px]"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <ContactFormLog contact={initial} />
            <div className="flex shrink-0 justify-end gap-1.5 sm:gap-2">
              <Button variant="ghost" size="sm" className="px-2 sm:px-2.5" onClick={onClose}>
                {readOnly ? "Fechar" : "Cancelar"}
              </Button>
              {!readOnly && (
                <Button
                  variant="primary"
                  size="sm"
                  className="save-action-button px-2.5 sm:px-2.5"
                  onClick={handle}
                >
                  {saveLabel}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          {showContactTabs && (
            <div className="flex flex-wrap gap-2 border-b border-border">
              {contactTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveContactTab(tab)}
                  className={`border-b-2 px-3 py-2 text-sm font-medium transition ${
                    activeContactTab === tab
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
          <fieldset disabled={readOnly} className="contents">
            {activeContactTab === "Geral" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3">
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3">
                      <div className="self-stretch">
                        <div className="flex items-center justify-center">
                          {avatarUrl ? (
                            <button
                              type="button"
                              aria-label="Mostrar foto"
                              onClick={() => setPhotoPreviewOpen(true)}
                              className="group relative inline-flex cursor-pointer rounded-full outline-none ring-offset-background transition focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                            >
                              <Avatar name={nome || "Contato"} src={avatarUrl} size={88} />
                              <span className="pointer-events-none absolute inset-x-1 bottom-1 rounded bg-foreground/80 px-1.5 py-0.5 text-[10px] font-medium text-background opacity-0 transition group-hover:opacity-100">
                                Mostrar foto
                              </span>
                            </button>
                          ) : (
                            <Avatar
                              name={nome || "Contato"}
                              src={avatarUrl ?? undefined}
                              size={88}
                            />
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          id="contact-active"
                          checked={active}
                          onCheckedChange={setActive}
                          aria-label={active ? "Contato ativo" : "Contato inativo"}
                        />
                        <label htmlFor="contact-active" className="text-sm text-foreground">
                          {active ? "Ativo" : "Inativo"}
                        </label>
                      </div>
                      <Field label="Nome *">
                        <Input
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                          aria-invalid={Boolean(errors.nome)}
                          className={requiredFieldClassName(Boolean(errors.nome))}
                        />
                      </Field>
                      <Field label="WhatsApp *">
                        <div
                          className={`flex h-9 overflow-hidden rounded-md border border-input bg-transparent transition-colors focus-within:border-primary ${requiredFieldClassName(Boolean(errors.telefone))}`}
                        >
                          <CountryCodeSelect
                            value={countryCode}
                            onChange={handleCountryCodeChange}
                            tabIndex={-1}
                            compact
                            embedded
                          />
                          <Input
                            value={telefone}
                            onChange={(e) => handlePhoneChange(e.target.value)}
                            onBlur={handlePhoneBlur}
                            placeholder={countryCode === "55" ? "(00) 00000-0000" : undefined}
                            className="!h-9 !min-h-0 rounded-none border-0 !py-0 !pl-0 leading-normal shadow-none focus-visible:ring-0"
                            aria-invalid={Boolean(errors.telefone)}
                          />
                        </div>
                      </Field>
                    </div>
                    <Field label="E-mail">
                      <Input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value.toLocaleLowerCase("en-US"))}
                        placeholder="email@exemplo.com"
                        aria-invalid={Boolean(errors.email)}
                        className={requiredFieldClassName(Boolean(errors.email))}
                      />
                    </Field>
                    <div className="block">
                      <Field label="Instâncias">
                        <InstanceMultiSelect
                          instances={instances}
                          selectedIds={instanceIds}
                          onChange={setInstanceIds}
                        />
                      </Field>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <Field label="Etiquetas">
                      <div className="flex min-w-0 gap-2">
                        <div className="min-w-0 flex-1">
                          <TagMultiSelect
                            tags={availableTags}
                            selectedIds={tagIds}
                            onChange={setTagIds}
                          />
                        </div>
                      </div>
                    </Field>

                    {showRoutingRules &&
                      initial &&
                      routingEntitlements.data?.features.chat === true && (
                        <ContactRoutingEditor
                          contactId={initial.id}
                          readOnly={readOnly}
                          initialDraft={routingDraft}
                          onChange={setRoutingDraft}
                        />
                      )}

                    <section
                      className="space-y-3 border-t border-border pt-3"
                      aria-labelledby="contact-corporate-title"
                    >
                      <label className="flex items-center gap-2">
                        <Switch
                          aria-label="Dados Corporativo"
                          checked={corporateEnabled}
                          onCheckedChange={setCorporateEnabled}
                        />
                        <span id="contact-corporate-title" className="text-sm font-semibold">
                          Dados Corporativo
                        </span>
                      </label>
                      {corporateEnabled && (
                        <div className="space-y-3">
                          <Field label="Empresa">
                            <div className="flex gap-2">
                              <Select
                                value={customerId}
                                disabled={lockCustomer}
                                onChange={(e) => {
                                  setCustomerId(e.target.value);
                                  setCustomerBranchId("");
                                  setCustomerDepartmentId("");
                                }}
                              >
                                <option value="">- Sem empresa -</option>
                                {customers.map((customer) => (
                                  <option key={customer.id} value={customer.id}>
                                    {customer.nome}
                                  </option>
                                ))}
                              </Select>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={customersManager.show}
                                title="Gerenciar empresas"
                                className={lockCustomer ? "hidden" : undefined}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </Field>
                          <Field label="Departamento">
                            <div className="space-y-1.5">
                              <div className="flex gap-2">
                                <Select
                                  value={customerDepartmentId}
                                  onChange={(e) => setCustomerDepartmentId(e.target.value)}
                                  disabled={!customerId || customerDepartments.isLoading}
                                >
                                  <option value="">- Sem departamento -</option>
                                  {(customerDepartments.data ?? [])
                                    .filter(
                                      (department) =>
                                        department.active || department.id === customerDepartmentId,
                                    )
                                    .map((department) => (
                                      <option key={department.id} value={department.id}>
                                        {department.name}
                                      </option>
                                    ))}
                                </Select>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={departmentsManager.show}
                                  title={
                                    customerId
                                      ? "Gerenciar departamentos"
                                      : "Selecione uma empresa primeiro"
                                  }
                                  disabled={!customerId}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          </Field>

                          <Field label="Perfil">
                            <div className="flex gap-2">
                              <Select
                                value={contactProfileId}
                                onChange={(e) => setContactProfileId(e.target.value)}
                              >
                                <option value="">- Sem perfil -</option>
                                {profiles.map((profile) => (
                                  <option key={profile.id} value={profile.id}>
                                    {profile.nome}
                                  </option>
                                ))}
                              </Select>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={profilesManager.show}
                                title="Gerenciar perfis"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </Field>
                        </div>
                      )}
                    </section>
                  </div>
                </div>
              </div>
            )}
            {groupedCustomFields.map(([group, fields]) => (
              <div key={group} className="space-y-3">
                {group && (
                  <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {group}
                  </h3>
                )}
                <div className="grid grid-cols-1 gap-3">
                  {fields.map((field) => {
                    const isHtmlField =
                      field.type === "text" && contactTextVariant(field) === "html";
                    const errorKey = `custom_${field.id}`;
                    const format = customFieldFormat(field);
                    const liveError = format
                      ? customFieldError(String(customFields[field.id] ?? ""), format)
                      : null;
                    const fieldError = liveError ?? errors[errorKey];
                    return (
                      <div key={field.id} className="min-w-0">
                        <div>
                          {field.type !== "checkbox" && format !== "city" && (
                            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium leading-none text-muted-foreground">
                              <span>
                                {field.label}
                                {field.required && <span className="text-destructive"> *</span>}
                              </span>
                              {field.note && (
                                <InfoTooltip label={field.label}>{field.note}</InfoTooltip>
                              )}
                            </div>
                          )}
                          <div
                            className={`flex gap-2 ${isHtmlField ? "items-start" : "items-center"}`}
                          >
                            <CustomContactFieldInput
                              field={field}
                              value={customFields[field.id]}
                              error={fieldError}
                              readOnly={readOnly}
                              onChange={(value) => {
                                setCustomFields((current) => ({ ...current, [field.id]: value }));
                                setErrors((current) => {
                                  if (!current[errorKey]) return current;
                                  const next = { ...current };
                                  delete next[errorKey];
                                  return next;
                                });
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </fieldset>
        </div>
        {!readOnly && (
          <CustomersManagerModal
            open={customersManager.open}
            onClose={customersManager.hide}
            onCustomerSelected={(customer) => {
              onCustomerCreated(customer);
              setCustomerId(customer.id);
              setCustomerBranchId("");
              setCustomerDepartmentId("");
              customersManager.hide();
            }}
          />
        )}
        {!readOnly && (
          <DepartmentsManagerModal
            open={departmentsManager.open}
            onClose={departmentsManager.hide}
            customerId={customerId}
            onDepartmentSelected={(department) => {
              setCustomerDepartmentId(department.id);
              void customerDepartments.refetch();
              departmentsManager.hide();
            }}
          />
        )}
        {!readOnly && (
          <ContactProfilesManagerModal
            open={profilesManager.open}
            onClose={profilesManager.hide}
            onProfileSelected={(profile) => {
              onProfileSaved(profile);
              setContactProfileId(profile.id);
              profilesManager.hide();
            }}
          />
        )}
        {!readOnly && (
          <React.Suspense fallback={null}>
            <OfficialTagForm
              open={tagsManager.open}
              onClose={tagsManager.hide}
              tags={availableTags}
              onSubmit={async (data) => {
                const created = await crmApi.createTag(data);
                setAvailableTags((current) =>
                  sortByOptionLabel([created, ...current], (item) => item.nome),
                );
                setTagIds((current) => [...new Set([...current, created.id])]);
                tagsManager.hide();
                toast.success("Etiqueta criada");
              }}
            />
          </React.Suspense>
        )}
      </Modal>
      {avatarUrl && (
        <Modal
          open={photoPreviewOpen}
          onClose={() => setPhotoPreviewOpen(false)}
          title="Foto do Contato"
          size="xl"
          footer={null}
        >
          <div className="flex min-h-[60vh] items-center justify-center">
            <img
              src={avatarUrl}
              alt={nome ? `Foto de ${nome}` : "Foto do contato"}
              className="max-h-[70vh] max-w-full rounded-lg object-contain"
            />
          </div>
        </Modal>
      )}
    </>
  );
}

function CustomersManagerModal({
  open,
  onClose,
  onCustomerSelected,
}: {
  open: boolean;
  onClose: () => void;
  onCustomerSelected: (customer: Customer) => void;
}) {
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(DEFAULT_CUSTOMER_PAGE_SIZE);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<Customer | null>(null);
  const [deleting, setDeleting] = React.useState<Customer | null>(null);
  const create = useDisclosure();
  const load = React.useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const response = await crmApi.listCustomers({ q: query, page, pageSize });
      setCustomers(response.items);
      setTotal(response.total);
      setTotalPages(response.totalPages);
    } catch (error) {
      toast.error("Falha ao carregar empresas", { description: (error as Error).message });
    } finally {
      setLoading(false);
    }
  }, [open, page, pageSize, query]);
  React.useEffect(() => {
    if (open) void load();
  }, [load, open]);
  React.useEffect(() => {
    setPage(1);
  }, [pageSize, query]);
  const pageSafe = Math.min(page, totalPages);
  const selectCustomer = (customer: Customer) => {
    onCustomerSelected(customer);
    onClose();
  };
  const saveCustomer = async (data: CustomerFormData) => {
    try {
      const customer = editing
        ? await crmApi.updateCustomer(editing.id, customerPayload(data))
        : await crmApi.createCustomer(customerPayload(data));
      toast.success(editing ? "Empresa atualizada" : "Empresa criada");
      create.hide();
      setEditing(null);
      await load();
      if (!editing) onCustomerSelected(customer);
    } catch (error) {
      toast.error("Falha ao salvar empresa", { description: (error as Error).message });
    }
  };
  const deleteCustomer = async () => {
    if (!deleting) return;
    try {
      await crmApi.deleteCustomer(deleting.id);
      await load();
    } catch (error) {
      toast.error("Falha ao excluir empresa", { description: (error as Error).message });
      throw error;
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Empresa do Contato"
      size="md"
      className="sm:!max-w-[432px]"
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <div></div>
          <Button variant="primary" size="sm" onClick={create.show}>
            <Plus className="h-3.5 w-3.5" /> Nova Empresa do Contato
          </Button>
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar por Empresa..." />
        <div className="space-y-3">
          {loading && (
            <div className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Carregando...
            </div>
          )}
          {!loading && (
            <div className="grid grid-cols-1 gap-3">
              {customers.map((customer) => (
                <div
                  key={customer.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-1 p-3 sm:gap-3"
                >
                  <div className="flex min-w-[9rem] flex-1 items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: customer.cor }}
                    >
                      <Building2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{customer.nome}</p>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="select-action-button"
                    onClick={() => selectCustomer(customer)}
                  >
                    Selecionar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Editar"
                    onClick={() => setEditing(customer)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="trash-action"
                    title="Excluir"
                    onClick={() => setDeleting(customer)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          {!loading && customers.length === 0 && (
            <div className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Nenhuma empresa encontrada.
            </div>
          )}
          <GridPaginationFooter
            visible={formatIntegerPtBr(customers.length)}
            total={formatIntegerPtBr(total)}
            page={pageSafe}
            totalPages={totalPages}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={setPageSize}
            pageSizeOptions={CUSTOMER_PAGE_SIZE_OPTIONS}
            ariaLabelPrefix="empresas do contato"
          />
        </div>
      </div>
      <CustomerFormModal
        open={create.open || !!editing}
        initial={editing ?? undefined}
        onClose={() => {
          create.hide();
          setEditing(null);
        }}
        onSubmit={saveCustomer}
      />
      <ConfirmDialog
        open={!!deleting}
        title="Excluir Empresa do Contato?"
        description={
          <DeleteLinkedContactCatalogMessage
            name={deleting?.nome}
            entityLabel="empresa"
            contactCount={deleting?.contactCount ?? 0}
          />
        }
        destructive
        confirmLabel="Excluir"
        onClose={() => setDeleting(null)}
        onConfirm={deleteCustomer}
      />
    </Modal>
  );
}
function DepartmentsManagerModal({
  open,
  onClose,
  customerId,
  onDepartmentSelected,
}: {
  open: boolean;
  onClose: () => void;
  customerId: string;
  onDepartmentSelected: (department: ContactCatalog) => void;
}) {
  const [departments, setDepartments] = React.useState<ContactCatalog[]>([]);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  React.useEffect(() => setPage(1), [query, pageSize, open]);
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<ContactCatalog | null>(null);
  const [deleting, setDeleting] = React.useState<ContactCatalog | null>(null);
  const create = useDisclosure();

  const load = React.useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      if (!customerId) {
        setDepartments([]);
        return;
      }
      const rows = await crmApi.listCustomerDepartments(customerId);
      setDepartments(rows.map(customerDepartmentCatalog));
    } catch (error) {
      toast.error("Falha ao carregar departamentos", { description: (error as Error).message });
    } finally {
      setLoading(false);
    }
  }, [customerId, open]);

  React.useEffect(() => {
    if (!open) return;
    void load();
  }, [load, open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return departments.filter((department) => {
      if (!q) return true;
      return searchTextMatches(`${department.nome} ${department.descricao ?? ""}`.toLowerCase(), q);
    });
  }, [departments, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const visibleRows = filtered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  const selectDepartment = (department: ContactCatalog) => {
    onDepartmentSelected(department);
    onClose();
  };

  const saveDepartment = async (data: DepartamentoFormData) => {
    try {
      if (!customerId) {
        toast.error("Selecione uma empresa antes de cadastrar o departamento.");
        return;
      }
      const saved = editing
        ? await crmApi.updateCustomerDepartment(customerId, editing.id, {
            name: data.name?.trim() ?? "",
          })
        : await crmApi.createCustomerDepartment(customerId, {
            name: data.name?.trim() ?? "",
          });
      const department = customerDepartmentCatalog(saved);
      toast.success(editing ? "Departamento atualizado" : "Departamento criado");
      create.hide();
      setEditing(null);
      await load();
      if (!editing) onDepartmentSelected(department);
    } catch (error) {
      toast.error("Falha ao salvar departamento", { description: (error as Error).message });
    }
  };

  const deleteDepartment = async () => {
    if (!deleting) return;
    try {
      await crmApi.deleteCustomerDepartment(customerId, deleting.id);
      await load();
    } catch (error) {
      toast.error("Falha ao excluir departamento", { description: (error as Error).message });
      throw error;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Departamento do Contato"
      size="md"
      className="sm:!max-w-[432px]"
      footer={
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="primary" size="sm" onClick={create.show}>
            <Plus className="h-3.5 w-3.5" /> Novo Departamento do Contato
          </Button>
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar departamento..." />
        <div className="grid grid-cols-1 gap-3">
          {loading && (
            <div className="col-span-full rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Carregando...
            </div>
          )}
          {!loading &&
            visibleRows.map((department) => (
              <div
                key={department.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface-1 p-3"
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: department.cor }}
                >
                  <Network className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{department.nome}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="select-action-button"
                  onClick={() => selectDepartment(department)}
                >
                  Selecionar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Editar"
                  onClick={() => setEditing(department)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="trash-action"
                  title="Excluir"
                  onClick={() => setDeleting(department)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          {!loading && filtered.length === 0 && (
            <div className="col-span-full rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Nenhum departamento encontrado.
            </div>
          )}
        </div>
        <GridPaginationFooter
          visible={formatIntegerPtBr(visibleRows.length)}
          total={formatIntegerPtBr(filtered.length)}
          page={pageSafe}
          totalPages={totalPages}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          pageSizeOptions={CUSTOMER_PAGE_SIZE_OPTIONS}
          ariaLabelPrefix="departamento do contato"
        />
      </div>
      <DepartmentFormModal
        open={create.open || !!editing}
        initial={editing ?? undefined}
        onClose={() => {
          create.hide();
          setEditing(null);
        }}
        onSubmit={saveDepartment}
        simple
      />
      <ConfirmDialog
        open={!!deleting}
        title="Excluir Departamento do Contato?"
        description={
          <DeleteLinkedContactCatalogMessage
            name={deleting?.nome}
            entityLabel="departamento"
            contactCount={deleting?.contactCount ?? 0}
          />
        }
        destructive
        confirmLabel="Excluir"
        onClose={() => setDeleting(null)}
        onConfirm={deleteDepartment}
      />
    </Modal>
  );
}

function DepartmentFormModal({
  open,
  onClose,
  onSubmit,
  initial,
  title,
  simple = false,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: DepartamentoFormData) => void | Promise<void>;
  initial?: ContactCatalog;
  title?: string;
  simple?: boolean;
}) {
  const [form, setForm] = React.useState<DepartamentoFormData>({});
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setForm(
      initial
        ? { name: initial.nome, description: initial.descricao, color: initial.cor }
        : { color: "#3B82F6" },
    );
    setError("");
  }, [initial, open]);

  const save = async () => {
    if (!form.name || form.name.trim().length < 2) {
      setError("Informe o nome.");
      showRequiredFieldsToast(["Nome"]);
      return;
    }
    await onSubmit({ ...form, name: form.name.trim() });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title ?? (initial ? "Editar Departamento do Contato" : "Novo Departamento do Contato")}
      size="md"
      className="sm:!max-w-[432px]"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <EntityFormLog
            show={!!initial}
            createdAt={initial?.createdAt}
            updatedAt={initial?.updatedAt}
          />
          <div className="flex shrink-0 justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" className="save-action-button" onClick={save}>
              {registrationSaveLabel(Boolean(initial))}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3">
          <Field label="Nome *">
            <Input
              value={form.name ?? ""}
              onChange={(event) => {
                setForm({ ...form, name: event.target.value });
                if (event.target.value.trim().length >= 2) setError("");
              }}
              aria-invalid={Boolean(error)}
              className={requiredFieldClassName(Boolean(error))}
            />
          </Field>
          {!simple && (
            <Field label="Cor">
              <ColorField
                value={form.color ?? "#3B82F6"}
                fallback="#3B82F6"
                onChange={(color) => setForm({ ...form, color })}
              />
            </Field>
          )}
        </div>
        {!simple && (
          <Field label="Nota">
            <Textarea
              rows={3}
              value={form.description ?? ""}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function ContactProfilesManagerModal({
  open,
  onClose,
  onProfileSelected,
}: {
  open: boolean;
  onClose: () => void;
  onProfileSelected: (profile: ContactCatalog) => void;
}) {
  const [profiles, setProfiles] = React.useState<ContactCatalog[]>([]);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  React.useEffect(() => setPage(1), [query, pageSize, open]);
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<ContactCatalog | null>(null);
  const [deleting, setDeleting] = React.useState<ContactCatalog | null>(null);
  const create = useDisclosure();

  const load = React.useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      setProfiles(await crmApi.listContactProfiles());
    } catch (error) {
      toast.error("Falha ao carregar perfis", { description: (error as Error).message });
    } finally {
      setLoading(false);
    }
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    void load();
  }, [load, open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return profiles.filter((profile) => {
      if (!q) return true;
      return searchTextMatches(`${profile.nome} ${profile.descricao ?? ""}`.toLowerCase(), q);
    });
  }, [profiles, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const visibleRows = filtered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  const selectProfile = (profile: ContactCatalog) => {
    onProfileSelected(profile);
    onClose();
  };

  const saveProfile = async (data: DepartamentoFormData) => {
    try {
      const profile = editing
        ? await crmApi.updateContactProfile(editing.id, departmentPayload(data))
        : await crmApi.createContactProfile(departmentPayload(data));
      toast.success(editing ? "Perfil atualizado" : "Perfil criado");
      create.hide();
      setEditing(null);
      await load();
      if (!editing) onProfileSelected(profile);
    } catch (error) {
      toast.error("Falha ao salvar perfil", { description: (error as Error).message });
    }
  };

  const deleteProfile = async () => {
    if (!deleting) return;
    try {
      await crmApi.deleteContactProfile(deleting.id);
      await load();
    } catch (error) {
      toast.error("Falha ao excluir perfil", { description: (error as Error).message });
      throw error;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Perfil do Contato"
      size="md"
      className="sm:!max-w-[432px]"
      footer={
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="primary" size="sm" onClick={create.show}>
            <Plus className="h-3.5 w-3.5" /> Novo Perfil do Contato
          </Button>
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar perfil..." />
        <div className="grid grid-cols-1 gap-3">
          {loading && (
            <div className="col-span-full rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Carregando...
            </div>
          )}
          {!loading &&
            visibleRows.map((profile) => (
              <div
                key={profile.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface-1 p-3"
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: profile.cor }}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <path d="M10 15H6a4 4 0 0 0-4 4v2" />
                    <path d="M22 17.5c0 2.499-1.75 3.749-3.83 4.474a.5.5 0 0 1-.335-.005c-2.085-.72-3.835-1.97-3.835-4.47V14a.5.5 0 0 1 .5-.499c1 0 2.25-.6 3.12-1.36a.6.6 0 0 1 .76-.001c.875.765 2.12 1.36 3.12 1.36a.5.5 0 0 1 .5.5z" />
                    <circle cx="9" cy="7" r="4" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{profile.nome}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="select-action-button"
                  onClick={() => selectProfile(profile)}
                >
                  Selecionar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Editar"
                  onClick={() => setEditing(profile)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="trash-action"
                  title="Excluir"
                  onClick={() => setDeleting(profile)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          {!loading && filtered.length === 0 && (
            <div className="col-span-full rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
              Nenhum perfil encontrado.
            </div>
          )}
        </div>
        <GridPaginationFooter
          visible={formatIntegerPtBr(visibleRows.length)}
          total={formatIntegerPtBr(filtered.length)}
          page={pageSafe}
          totalPages={totalPages}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          pageSizeOptions={CUSTOMER_PAGE_SIZE_OPTIONS}
          ariaLabelPrefix="perfil do contato"
        />
      </div>
      <DepartmentFormModal
        open={create.open || !!editing}
        initial={editing ?? undefined}
        title={editing ? "Editar Perfil do Contato" : "Novo Perfil do Contato"}
        onClose={() => {
          create.hide();
          setEditing(null);
        }}
        onSubmit={saveProfile}
      />
      <ConfirmDialog
        open={!!deleting}
        title="Excluir Perfil do Contato?"
        description={
          <DeleteLinkedContactCatalogMessage
            name={deleting?.nome}
            entityLabel="perfil"
            contactCount={deleting?.contactCount ?? 0}
          />
        }
        destructive
        confirmLabel="Excluir"
        onClose={() => setDeleting(null)}
        onConfirm={deleteProfile}
      />
    </Modal>
  );
}

function DeleteLinkedContactCatalogMessage({
  name,
  entityLabel,
  contactCount,
}: {
  name?: string | null;
  entityLabel: string;
  contactCount: number;
}) {
  const selectedName = name ?? `Sem ${entityLabel}`;
  const ImpactIcon = entityLabel === "empresa" ? Building2 : UserRound;

  return (
    <div className="space-y-3">
      <p>
        Deseja realmente excluir o cadastro de {entityLabel}{" "}
        <strong className="font-semibold text-foreground">"{selectedName}"</strong>?
      </p>
      <div className="flex items-center gap-3 rounded-lg border border-border bg-surface-1 px-4 py-3 text-foreground">
        <ImpactIcon aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
        <span className="flex-1 font-medium">Contatos vinculados</span>
        <span className="font-semibold tabular-nums">{contactCount}</span>
      </div>
      <ConfirmationWarning framed icon={AlertCircle}>
        <p>
          Ao excluir est{entityLabel === "empresa" ? "a" : "e"} {entityLabel}, o vínculo com todos
          os contatos será removido. Os contatos não serão excluídos.
        </p>
      </ConfirmationWarning>
    </div>
  );
}

function InstanceMultiSelect({
  instances,
  selectedIds,
  onChange,
}: {
  instances: ContactInstanceOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const selectedInstances = instances.filter((instance) =>
    [instance.value, instance.id, instance.externalReference].some(
      (key) => key && selectedIds.includes(key),
    ),
  );
  const count = selectedInstances.length;

  React.useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  const toggle = (id: string) => {
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id],
    );
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2 text-left text-sm outline-none transition hover:border-primary/50 focus:border-primary ${
          count > 0 ? "text-foreground" : "text-muted-foreground"
        }`}
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {count === 0 ? (
            <span className="text-muted-foreground">- Selecione -</span>
          ) : (
            selectedInstances.map((instance) => (
              <span
                key={instance.value}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: instance.color ?? "#22c55e" }}
                />
                <span className="truncate">{instance.name}</span>
              </span>
            ))
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {count > 0 && (
            <span
              role="button"
              tabIndex={0}
              onClick={(event) => {
                event.stopPropagation();
                onChange([]);
              }}
              className="rounded p-0.5 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              aria-label="Limpar seleção"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute bottom-full z-[90] mb-2 max-h-[min(22rem,calc(100vh-10rem))] w-full overflow-auto rounded-lg border border-border bg-card p-1 shadow-card"
        >
          {instances.map((instance) => {
            const active = [instance.value, instance.id, instance.externalReference].some(
              (key) => key && selectedIds.includes(key),
            );
            return (
              <button
                key={instance.value}
                type="button"
                onClick={() => toggle(instance.value)}
                role="option"
                aria-selected={active}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition hover:bg-surface-1 ${
                  active ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                <span
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-1"
                  }`}
                >
                  {active && <Check className="h-2.5 w-2.5" />}
                </span>
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: instance.color ?? "#22c55e" }}
                />
                <span className="truncate">{instance.name}</span>
              </button>
            );
          })}
          {instances.length === 0 && (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">
              Nenhuma instância cadastrada.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TagMultiSelect({
  tags,
  selectedIds,
  onChange,
  placement = "up",
  flow = false,
}: {
  tags: Tag[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placement?: "up" | "down";
  flow?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const selectedTags = tags.filter((tag) => selectedIds.includes(tag.id));
  const hasSelection = selectedIds.length > 0;

  React.useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  const toggle = (id: string) => {
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id],
    );
  };
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2 text-left text-sm text-foreground outline-none transition focus:border-primary"
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {selectedTags.length === 0 ? (
            <span className="text-foreground">- Selecione -</span>
          ) : (
            selectedTags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: `${tag.cor ?? "#3B82F6"}1f`,
                  borderColor: `${tag.cor ?? "#3B82F6"}66`,
                  color: tag.cor ?? "#3B82F6",
                }}
              >
                <Tag className="h-3 w-3 shrink-0" />
                {tag.nome}
              </span>
            ))
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div
          className={`${flow ? "relative z-[9999] mt-2" : `absolute right-0 z-[9999] ${placement === "down" ? "top-full mt-2" : "bottom-full mb-2"}`} flex max-h-[min(27rem,calc(100vh-8rem))] w-full max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl sm:max-h-[min(15rem,calc(100vh-8rem))]`}
        >
          <div className="grid max-h-[22rem] min-h-0 grid-cols-1 gap-1 overflow-y-auto overflow-x-hidden p-1 sm:max-h-[11.5rem] sm:grid-cols-2">
            {tags.map((tag) => {
              const active = selectedIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggle(tag.id)}
                  className="flex min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-foreground hover:bg-surface-1"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${active ? "border-primary bg-primary text-white" : "border-border"}`}
                  >
                    {active && <Check className="h-3 w-3" />}
                  </span>
                  <span
                    className="inline-flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: `${tag.cor ?? "#3B82F6"}1f`,
                      borderColor: `${tag.cor ?? "#3B82F6"}66`,
                      color: tag.cor ?? "#3B82F6",
                    }}
                  >
                    <Tag className="h-3 w-3 shrink-0" />
                    <span className="truncate">{tag.nome}</span>
                  </span>
                </button>
              );
            })}
            {tags.length === 0 && (
              <div className="col-span-full px-2 py-3 text-center text-xs text-muted-foreground">
                Nenhuma etiqueta cadastrada.
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border bg-popover p-2">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onChange(hasSelection ? [] : tags.map((tag) => tag.id));
              }}
              disabled={!hasSelection && tags.length === 0}
              className={
                "flex items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 " +
                (hasSelection
                  ? "border-destructive/30 text-destructive hover:border-destructive hover:bg-destructive/10"
                  : "border-success/30 text-success hover:border-success hover:bg-success/10")
              }
            >
              {hasSelection ? (
                <>
                  <X className="h-3 w-3" /> Limpar seleção
                </>
              ) : (
                <>
                  <Check className="h-3 w-3" /> Selecionar todos
                </>
              )}
            </button>
            <button
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
              }}
              className="flex items-center justify-center gap-1 rounded-md border border-primary/45 px-2 py-2 text-xs font-medium text-primary transition hover:border-primary hover:bg-primary/10"
            >
              <Check className="h-3 w-3" /> Confirmar seleção
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
function ContactFormLog({ contact }: { contact?: Contact }) {
  return (
    <EntityFormLog show={!!contact} createdAt={contact?.createdAt} updatedAt={contact?.updatedAt} />
  );
}

export function CustomContactFieldInput({
  field,
  value,
  onChange,
  error,
  readOnly = false,
}: {
  field: ContactCustomField;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
  error?: string | null;
  readOnly?: boolean;
}) {
  const format = customFieldFormat(field);
  if (format) {
    if (format === "city")
      return (
        <CityAutocomplete
          value={String(value ?? "")}
          onChange={(cityId) => onChange(cityId)}
          cityFieldLabel={
            <>
              <span>
                {field.label}
                {field.required && <span className="text-destructive"> *</span>}
              </span>
              {field.note && <InfoTooltip label={field.label}>{field.note}</InfoTooltip>}
            </>
          }
          disabled={readOnly}
          invalid={Boolean(error)}
        />
      );
    if (format === "phone")
      return (
        <CustomContactPhoneInput
          value={String(value ?? "")}
          onChange={(next) => onChange(next)}
          invalid={Boolean(error)}
        />
      );
    return (
      <Input
        type={format === "email" ? "email" : "text"}
        inputMode={format === "email" ? "email" : "numeric"}
        value={formatCustomField(String(value ?? ""), format)}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(formatCustomField(event.target.value, format))}
      />
    );
  }
  if (field.type === "checkbox") {
    const checked = value === true || value === "true";
    return (
      <div className="flex min-h-10 items-center gap-3 text-sm text-muted-foreground">
        <button
          type="button"
          role="switch"
          data-toggle-track
          aria-checked={checked}
          aria-label={field.label}
          onClick={() => onChange(!checked)}
          className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${checked ? "bg-blue-600" : "bg-slate-300"}`}
        >
          <span
            className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`}
          />
        </button>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">
            {field.label}
            {field.required && <span className="text-destructive"> *</span>}
          </span>
          {field.note && <InfoTooltip label={field.label}>{field.note}</InfoTooltip>}
        </span>
      </div>
    );
  }
  if (field.type === "list") {
    if (contactListVariant(field) === "multi") {
      return (
        <CustomListMultiSelect
          options={field.options}
          selectedValues={parseMultiListValue(String(value ?? ""))}
          onChange={(values) => onChange(JSON.stringify(values))}
        />
      );
    }
    return (
      <Select value={String(value ?? "")} onChange={(event) => onChange(event.target.value)}>
        <option value="">- Selecione -</option>
        {field.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </Select>
    );
  }

  if (field.type === "text") {
    const variant = contactTextVariant(field);
    const inputValue = String(value ?? "");
    if (variant === "long") {
      return (
        <Textarea rows={3} value={inputValue} onChange={(event) => onChange(event.target.value)} />
      );
    }
    if (variant === "html") {
      return (
        <HtmlTextEditor
          value={inputValue}
          onChange={(next) => onChange(next)}
          readOnly={readOnly}
        />
      );
    }
    return (
      <Input type="text" value={inputValue} onChange={(event) => onChange(event.target.value)} />
    );
  }

  if (field.type === "date") {
    const variant = contactDateVariant(field);
    return (
      <CustomDateInput
        value={String(value ?? "")}
        variant={variant}
        onChange={(next) => onChange(next)}
      />
    );
  }

  const numberConfig = contactNumberConfig(field);
  return (
    <Input
      type="text"
      inputMode="decimal"
      className="text-right"
      value={String(value ?? "")}
      onChange={(event) => onChange(maskAdditionalNumber(event.target.value, numberConfig))}
    />
  );
}

function CustomContactPhoneInput({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
}) {
  const [initial] = React.useState(() => customPhoneParts(value));
  const [countryCode, setCountryCode] = React.useState(initial.countryCode);
  const [draft, setDraft] = React.useState(() =>
    formatPhoneDraftOnBlur(initial.localPhone, initial.countryCode),
  );
  const lastEmitted = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (lastEmitted.current === value) {
      lastEmitted.current = null;
      return;
    }
    const next = customPhoneParts(value);
    setCountryCode(next.countryCode);
    setDraft(formatPhoneDraftOnBlur(next.localPhone, next.countryCode));
  }, [value]);

  const emit = (localPhone: string, code: string) => {
    const next = localPhone ? formatPhoneForSubmit(localPhone, code) : "";
    lastEmitted.current = next;
    onChange(next);
  };

  return (
    <div
      className={`flex h-9 w-full overflow-hidden rounded-md border bg-transparent transition-colors focus-within:border-primary ${
        invalid ? "border-destructive" : "border-input"
      }`}
    >
      <CountryCodeSelect
        value={countryCode}
        onChange={(nextCode) => {
          const nextDraft = formatPhoneDraftOnBlur(draft, nextCode);
          setCountryCode(nextCode);
          setDraft(nextDraft);
          emit(nextDraft, nextCode);
        }}
        compact
        embedded
      />
      <Input
        type="tel"
        inputMode="tel"
        value={draft}
        aria-invalid={invalid}
        onChange={(event) => {
          const parsed = parsePhoneDraftInput(event.target.value, countryCode);
          const nextDraft = phoneDraftByCountry(parsed.localPhone, parsed.countryCode);
          setCountryCode(parsed.countryCode);
          setDraft(nextDraft);
          emit(nextDraft, parsed.countryCode);
        }}
        onBlur={() => setDraft((current) => formatPhoneDraftOnBlur(current, countryCode))}
        className="!h-9 !min-h-0 rounded-none border-0 !py-0 !pl-0 leading-normal shadow-none focus-visible:ring-0"
      />
    </div>
  );
}

function customPhoneParts(value: string) {
  if (value.trim().startsWith("+")) return splitPhoneByCountry(value);
  return { countryCode: "55", localPhone: onlyDigits(value) };
}

function CustomListMultiSelect({
  options,
  selectedValues,
  onChange,
}: {
  options: string[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
}) {
  const selectedSet = new Set(selectedValues);

  const toggle = (option: string) => {
    onChange(
      selectedSet.has(option)
        ? selectedValues.filter((item) => item !== option)
        : [...selectedValues, option],
    );
  };

  if (!options.length) {
    return (
      <div className="flex min-h-10 w-full items-center rounded-lg border border-border bg-surface-1 px-3 py-2 text-sm text-muted-foreground">
        Nenhuma opção cadastrada.
      </div>
    );
  }

  return (
    <div className="max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-surface-1 p-2">
      <div className="grid grid-cols-2 gap-1">
        {options.map((option) => {
          const checked = selectedSet.has(option);
          return (
            <label
              key={option}
              className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground transition hover:bg-surface-2"
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(option)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-0 focus:outline-none"
              />
              <span className="min-w-0 flex-1 break-words">{option}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function HtmlTextEditor({
  value,
  onChange,
  expanded = false,
  readOnly = false,
}: {
  value: string;
  onChange: (value: string) => void;
  expanded?: boolean;
  readOnly?: boolean;
}) {
  const editorRef = React.useRef<HTMLDivElement>(null);
  const selectionRef = React.useRef<Range | null>(null);
  const lastCommandRef = React.useRef<{ name: string; at: number } | null>(null);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [alignmentCommand, setAlignmentCommand] = React.useState("justifyLeft");
  const [fontName, setFontName] = React.useState("Arial");
  const [fontSize, setFontSize] = React.useState("3");
  const [fontColor, setFontColor] = React.useState("#111827");
  const alignmentIcon =
    alignmentCommand === "justifyCenter" ? (
      <AlignCenter className="h-4 w-4 text-muted-foreground" />
    ) : alignmentCommand === "justifyRight" ? (
      <AlignRight className="h-4 w-4 text-muted-foreground" />
    ) : alignmentCommand === "justifyFull" ? (
      <AlignJustify className="h-4 w-4 text-muted-foreground" />
    ) : (
      <AlignLeft className="h-4 w-4 text-muted-foreground" />
    );

  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor || document.activeElement === editor) return;
    if (editor.innerHTML !== value) editor.innerHTML = value;
  }, [value]);

  const sync = () => onChange(editorRef.current?.innerHTML ?? "");
  const saveSelection = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      selectionRef.current = range.cloneRange();
    }
  };
  const restoreSelection = () => {
    const selection = window.getSelection();
    const range = selectionRef.current;
    if (!selection || !range) return;
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const placeCursorAtEnd = (element: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    selectionRef.current = range.cloneRange();
  };
  const command = (name: string, commandValue?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const now = Date.now();
    const commandKey = `${name}:${commandValue ?? ""}`;
    if (lastCommandRef.current?.name === commandKey && now - lastCommandRef.current.at < 700) {
      return;
    }
    lastCommandRef.current = { name: commandKey, at: now };
    editor.focus();
    restoreSelection();
    if (name === "insertUnorderedList" && !editor.textContent?.trim()) {
      editor.innerHTML = "<ul><li><br></li></ul>";
      const item = editor.querySelector("li");
      if (item instanceof HTMLElement) placeCursorAtEnd(item);
      sync();
      return;
    }
    document.execCommand(name, false, commandValue);
    saveSelection();
    sync();
  };

  const editor = (
    <div className="w-full overflow-hidden rounded-lg border border-border bg-surface-1">
      {!readOnly && (
        <div className="flex items-start justify-between gap-2 border-b border-border bg-card px-2 py-1.5">
          <div className="flex max-w-full flex-wrap items-center gap-0.5 rounded-xl bg-surface-2 px-2 py-1 shadow-sm">
            <ToolbarButton title="Desfazer" onClick={() => command("undo")}>
              <Undo2 className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Refazer" onClick={() => command("redo")}>
              <Redo2 className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarDivider />
            <ToolbarSelect
              title="Tipo da fonte"
              value={fontName}
              className="w-32"
              onMouseDown={saveSelection}
              onChange={(next) => {
                setFontName(next);
                command("fontName", next);
              }}
            >
              <option value="Arial">Sans Serif</option>
              <option value="Times New Roman">Serif</option>
              <option value="Courier New">Largura fixa</option>
              <option value="Arial Black">Largo</option>
              <option value="Arial Narrow">Estreito</option>
              <option value="Comic Sans MS">Comic Sans MS</option>
              <option value="Garamond">Garamond</option>
              <option value="Georgia">Georgia</option>
              <option value="Tahoma">Tahoma</option>
              <option value="Trebuchet MS">Trebuchet MS</option>
              <option value="Verdana">Verdana</option>
            </ToolbarSelect>
            <ToolbarDivider />
            <label
              className="relative inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-foreground transition hover:bg-card"
              title="Tamanho da fonte"
            >
              <Type className="h-4 w-4" />
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              <select
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 outline-none"
                value={fontSize}
                onMouseDown={saveSelection}
                onChange={(event) => {
                  setFontSize(event.target.value);
                  command("fontSize", event.target.value);
                }}
                aria-label="Tamanho da fonte"
              >
                <option value="2">Pequeno</option>
                <option value="3">Normal</option>
                <option value="5">Grande</option>
                <option value="7">Enorme</option>
              </select>
            </label>
            <ToolbarDivider />
            <ToolbarButton title="Negrito" onClick={() => command("bold")}>
              <Bold className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Itálico" onClick={() => command("italic")}>
              <Italic className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Sublinhado" onClick={() => command("underline")}>
              <Underline className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Riscado" onClick={() => command("strikeThrough")}>
              <Strikethrough className="h-4 w-4" />
            </ToolbarButton>
            <label
              className="relative inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs transition hover:bg-card"
              title="Cor do texto"
            >
              <span className="font-semibold">A</span>
              <span className="h-1 w-4 rounded-sm" style={{ backgroundColor: fontColor }} />
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="color"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                value={fontColor}
                onMouseDown={saveSelection}
                onChange={(event) => {
                  setFontColor(event.target.value);
                  command("foreColor", event.target.value);
                }}
              />
            </label>
            <ToolbarDivider />
            <label
              className="relative inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs transition hover:bg-card"
              title="Alinhamento"
            >
              {alignmentIcon}
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              <select
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 outline-none"
                value={alignmentCommand}
                onMouseDown={saveSelection}
                onChange={(event) => {
                  setAlignmentCommand(event.target.value);
                  command(event.target.value);
                }}
                aria-label="Alinhamento"
              >
                <option value="justifyLeft">Esquerda</option>
                <option value="justifyCenter">Centro</option>
                <option value="justifyRight">Direita</option>
                <option value="justifyFull">Justificado</option>
              </select>
            </label>
            <ToolbarButton title="Lista numerada" onClick={() => command("insertOrderedList")}>
              <ListOrdered className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Marcadores" onClick={() => command("insertUnorderedList")}>
              <List className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Diminuir recuo" onClick={() => command("outdent")}>
              <ListIndentDecrease className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton title="Aumentar recuo" onClick={() => command("indent")}>
              <ListIndentIncrease className="h-4 w-4" />
            </ToolbarButton>
            {!expanded && (
              <>
                <ToolbarDivider />
                <ToolbarButton title="Maximizar" onClick={() => setFullscreen(true)}>
                  <Expand className="h-4 w-4" />
                </ToolbarButton>
              </>
            )}
          </div>
        </div>
      )}
      <div
        ref={editorRef}
        contentEditable={!readOnly}
        suppressContentEditableWarning
        className={`w-full overflow-y-auto px-3 py-2 text-base outline-none sm:text-sm [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 ${
          expanded ? "h-[62vh]" : "h-44"
        }`}
        onBlur={saveSelection}
        onInput={
          readOnly
            ? undefined
            : () => {
                saveSelection();
                sync();
              }
        }
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
      />
    </div>
  );

  return (
    <>
      {editor}
      {!readOnly && (
        <Modal
          open={fullscreen}
          onClose={() => setFullscreen(false)}
          title="Editar Texto HTML"
          size="xl"
          footer={
            <Button variant="primary" size="sm" onClick={() => setFullscreen(false)}>
              Concluir
            </Button>
          }
        >
          <HtmlTextEditor value={value} onChange={onChange} expanded />
        </Modal>
      )}
    </>
  );
}

function ToolbarButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-card hover:text-foreground"
    >
      {children}
    </button>
  );
}

function ToolbarDivider() {
  return <span className="mx-1 h-5 w-px bg-border" />;
}

function ToolbarSelect({
  title,
  value,
  className = "",
  onMouseDown,
  onChange,
  children,
}: {
  title: string;
  value: string;
  className?: string;
  onMouseDown: () => void;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`relative inline-flex h-8 items-center rounded-md px-2 text-xs transition hover:bg-card ${className}`}
      title={title}
    >
      <select
        className="w-full appearance-none bg-transparent pr-5 text-xs outline-none"
        value={value}
        onMouseDown={onMouseDown}
        onChange={(event) => onChange(event.target.value)}
        aria-label={title}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    </label>
  );
}

function CustomDateInput({
  value,
  variant,
  onChange,
}: {
  value: string;
  variant: ContactDateVariant;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      type={variant === "datetime" ? "datetime-local" : "date"}
      value={nativeDateInputValue(value, variant)}
      onChange={(event) => {
        if (!event.target.value) {
          onChange("");
          return;
        }
        const date = new Date(
          variant === "date" ? `${event.target.value}T00:00:00` : event.target.value,
        );
        if (!Number.isNaN(date.getTime())) onChange(dateDraftFromDate(date, variant).iso);
      }}
    />
  );
}

function nativeDateInputValue(value: string, variant: ContactDateVariant) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  const base = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return variant === "datetime"
    ? `${base}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    : base;
}

function dateDraftFromDate(date: Date, variant: ContactDateVariant) {
  const pad = (part: number) => String(part).padStart(2, "0");
  const displayDate = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  return {
    display:
      variant === "datetime"
        ? `${displayDate} ${pad(date.getHours())}:${pad(date.getMinutes())}`
        : displayDate,
    iso: date.toISOString(),
  };
}

function contactTextVariant(field: ContactCustomField): ContactTextVariant {
  return parseContactFieldConfig(field.mask).text?.variant ?? "short";
}

function contactNumberConfig(field: ContactCustomField) {
  const config = parseContactFieldConfig(field.mask).number;
  return {
    decimals: clampInteger(config?.decimals ?? 2, 0, 6),
    thousands: config?.thousands ?? true,
    symbol: (config?.symbol ?? "") as ContactNumberSymbol,
  };
}

function contactListVariant(field: ContactCustomField): ContactListVariant {
  return parseContactFieldConfig(field.mask).list?.variant ?? "single";
}

function parseMultiListValue(value: string) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function formatDateForDisplay(value: string, variant: ContactDateVariant) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    const parsed = parseDateDraft(value, variant);
    return parsed?.display ?? value;
  }
  const pad = (part: number) => String(part).padStart(2, "0");
  const base = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  if (variant === "date") return base;
  return `${base} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function maskAdditionalNumber(value: string, config: ReturnType<typeof contactNumberConfig>) {
  const digits = onlyDigits(value);
  if (!digits) return "";
  const decimals = clampInteger(config.decimals, 0, 6);
  const padded = decimals > 0 ? digits.padStart(decimals + 1, "0") : digits;
  const integerRaw = decimals > 0 ? padded.slice(0, -decimals) : padded;
  const decimalRaw = decimals > 0 ? padded.slice(-decimals) : "";
  const integer = (integerRaw.replace(/^0+(?=\d)/, "") || "0").replace(
    config.thousands ? /\B(?=(\d{3})+(?!\d))/g : /$^/g,
    ".",
  );
  const formatted = decimals > 0 ? `${integer},${decimalRaw}` : integer;
  if (!config.symbol) return formatted;
  return config.symbol === "%" ? `${formatted}%` : `${config.symbol} ${formatted}`;
}

function clampInteger(value: string | number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", "");
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      <Select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        {children}
      </Select>
    </label>
  );
}

function toCsv(rows: Array<Array<string | number | null | undefined>>) {
  return rows
    .map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

function toExcelHtml(rows: Array<Array<string | number | null | undefined>>) {
  const body = rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (cell) =>
              `<td>${String(cell ?? "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");
  return `<html><head><meta charset="utf-8" /></head><body><table>${body}</table></body></html>`;
}
function downloadTextFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const IMPORT_TEMPLATE_ROWS = [
  ["Contato", "WhatsApp", "E-mail", "Empresa", "Departamento", "Perfil", "Instâncias", "Etiquetas"],
  [
    "Maria Exemplo",
    "+55 (11) 90000-0000",
    "maria@empresa.com",
    "Empresa Exemplo",
    "Financeiro",
    "Gerente",
    "SMCLICK",
    "VIP",
  ],
];

async function parseSpreadsheetFile(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "csv") return parseCsv(await file.text());
  if (extension === "xls" || extension === "xlsx") {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!firstSheet) return [];
    return XLSX.utils.sheet_to_json<string[]>(firstSheet, {
      header: 1,
      blankrows: false,
      defval: "",
    });
  }
  throw new Error("Formato inválido. Use XLSX, XLS ou CSV.");
}

function countValidImportRows(rows: string[][]) {
  const [header, ...records] = rows;
  if (!header?.length) return 0;
  const index = new Map(header.map((item, i) => [normalizeHeader(item), i]));
  return records.filter((row) => {
    const name = valueAt(row, index, ["contato", "nome", "name"]);
    const phone = valueAt(row, index, [
      "whatsapp",
      "telefone",
      "phone",
      "celular",
      "numero",
      "número",
    ]);
    return Boolean(name && phone);
  }).length;
}

function downloadImportTemplate(format: "csv" | "xls" | "xlsx") {
  const filename = `modelo-importacao-contatos-${format}.${format}`;
  if (format === "xlsx") {
    const worksheet = XLSX.utils.aoa_to_sheet(IMPORT_TEMPLATE_ROWS);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Contatos");
    XLSX.writeFile(workbook, filename);
    return;
  }
  if (format === "xls") {
    downloadTextFile(filename, toExcelHtml(IMPORT_TEMPLATE_ROWS), "application/vnd.ms-excel");
    return;
  }
  downloadTextFile(filename, toCsv(IMPORT_TEMPLATE_ROWS), "text/csv;charset=utf-8");
}

function downloadAgendaIgnoredTemplate(items: ApiAgendaImportIgnoredContact[]) {
  const rows = [
    [...IMPORT_TEMPLATE_ROWS[0], "Motivo"],
    ...items.map((item) => [item.name, item.phone, "", "", "", "", "", "", item.reason]),
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Contatos ignorados");
  XLSX.writeFile(
    workbook,
    `contatos-ignorados-agenda-${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

function formatIntegerPtBr(value: number) {
  return new Intl.NumberFormat("pt-BR").format(value);
}

function contactAlphabetKey(name: string) {
  const normalized = normalizeHeader(name);
  const firstLetter = normalized.match(/[a-z]/)?.[0];
  return firstLetter ? firstLetter.toUpperCase() : null;
}

function parseCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if ((char === "," || char === ";") && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function normalizeHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function valueAt(row: string[], index: Map<string, number>, names: string[]) {
  for (const name of names) {
    const position = index.get(normalizeHeader(name));
    if (position !== undefined) return row[position]?.trim() ?? "";
  }
  return "";
}

function splitImportList(value: string) {
  return value
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function cleanImportName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeImportName(value: string) {
  return normalizeHeader(cleanImportName(value)).replace(/\s+/g, " ");
}

function findByImportedName<T extends { nome: string }>(items: T[], value: string) {
  const normalized = normalizeImportName(value);
  if (!normalized) return undefined;
  return items.find((item) => normalizeImportName(item.nome) === normalized);
}

function findImportedInstance(instances: ContactInstanceOption[], value: string) {
  const normalized = normalizeImportName(value);
  if (!normalized) return undefined;
  return instances.find((instance) =>
    [instance.name, instance.id, instance.value, instance.externalReference ?? ""].some(
      (candidate) => normalizeImportName(candidate) === normalized,
    ),
  );
}
function splitPhoneByCountry(value: string) {
  const digits = onlyDigits(value);
  const phone = parsePhoneNumberFromString(value.trim().startsWith("+") ? value : `+${digits}`);
  const match = phone
    ? COUNTRY_CODES.find(
        (country) =>
          country.code === phone.countryCallingCode || country.id.toUpperCase() === phone.country,
      )
    : COUNTRY_CODES.slice()
        .sort((a, b) => b.code.length - a.code.length)
        .find((country) => digits.startsWith(country.code) && digits.length > country.code.length);
  return {
    countryCode: match?.code ?? "55",
    localPhone: phone?.nationalNumber
      ? String(phone.nationalNumber)
      : match
        ? digits.slice(match.code.length)
        : digits,
  };
}

function phoneDraftByCountry(value: string, countryCode = "55") {
  const code = onlyDigits(countryCode) || "55";
  const maxLength = code === "55" ? 11 : 15;
  const parsed = parsePhoneDraftInput(value, code);
  return onlyDigits(parsed.localPhone).slice(0, maxLength);
}

function parsePhoneDraftInput(value: string, currentCountryCode = "55") {
  const currentCode = onlyDigits(currentCountryCode) || "55";
  const digits = onlyDigits(value);
  if (!digits) return { countryCode: currentCode, localPhone: "" };

  const explicit = value.trim().startsWith("+")
    ? splitPhoneByCountry(value)
    : currentCode === "55"
      ? inferPhoneCountryWithoutPlus(value, currentCode)
      : null;
  return explicit ?? { countryCode: currentCode, localPhone: digits };
}

function inferPhoneCountryWithoutPlus(value: string, currentCountryCode: string) {
  const digits = onlyDigits(value);
  if (digits.startsWith("55")) {
    const local = normalizeBrazilMobileDigits(digits.slice(2), "55");
    if (local.length === 11 && local[2] === "9") return { countryCode: "55", localPhone: local };
  }

  if (/^\s*1[\s().-]+/.test(value) && digits.length === 11) {
    return { countryCode: "1", localPhone: digits.slice(1) };
  }

  if (currentCountryCode !== "55") {
    const phone = parsePhoneNumberFromString(`+${digits}`);
    const match = phone
      ? COUNTRY_CODES.find(
          (country) =>
            country.code === phone.countryCallingCode || country.id.toUpperCase() === phone.country,
        )
      : null;
    if (match) return { countryCode: match.code, localPhone: digits.slice(match.code.length) };
  }

  return null;
}

function formatPhoneDraftOnBlur(value: string, countryCode = "55") {
  const code = onlyDigits(countryCode) || "55";
  const digits = onlyDigits(value);
  if (code !== "55") return formatInternationalPhoneDraft(digits, code);
  return maskBrazilPhone(normalizeBrazilMobileDigits(digits, code));
}

function maskPhoneByCountry(value: string, countryCode = "55") {
  const digits = onlyDigits(value);
  const code = onlyDigits(countryCode) || "55";
  if (code === "55") return formatPhoneDraftOnBlur(digits, code);
  return digits;
}

function isValidPhoneForCountry(value: string, countryCode = "55") {
  const code = onlyDigits(countryCode) || "55";
  const digits = onlyDigits(value);
  const fullDigits = digits.startsWith(code) ? digits : `${code}${digits}`;
  if (isWhatsAppGroupPhone(fullDigits)) return true;
  const local = normalizeBrazilMobileDigits(digits, code);
  if (code === "55") {
    if (local.length !== 11 || local[2] !== "9") return false;
    const subscriber = local.slice(3);
    return !/^(\d)\1+$/.test(subscriber);
  }
  const phone = parsePhoneNumberFromString(`+${code}${digits}`);
  if (!phone) return false;
  const subscriber = String(phone.nationalNumber);
  return phone.isPossible() && !/^(\d)\1+$/.test(subscriber);
}

function isWhatsAppGroupPhone(digits: string) {
  return digits.startsWith("120363") && digits.length >= 16 && digits.length <= 30;
}

function isExportableContact(contact: Pick<Contact, "normalizedPhone" | "telefone">) {
  const normalized = contact.normalizedPhone ?? "";
  if (normalized.startsWith("group:")) return false;
  if (String(contact.telefone ?? "").includes("@g.us")) return false;
  return !isWhatsAppGroupPhone(onlyDigits(contact.telefone));
}

function formatInternationalPhoneDraft(digits: string, countryCode = "55") {
  const code = onlyDigits(countryCode) || "55";
  if (!digits) return "";
  const iso = countryCodeToIso(code);
  const localDigits = digits.startsWith(code) ? digits.slice(code.length) : digits;
  if (!iso) return localDigits.slice(0, 15);
  try {
    const formatted = new AsYouType(iso).input(localDigits);
    return formatted || localDigits;
  } catch {
    return localDigits.slice(0, 15);
  }
}

function countryCodeToIso(countryCode: string): CountryCode | undefined {
  const code = onlyDigits(countryCode);
  const country = COUNTRY_CODES.find((item) => item.code === code);
  if (!country) return undefined;
  const iso = country.id.toUpperCase() as CountryCode;
  try {
    return getCountryCallingCode(iso) === code ? iso : undefined;
  } catch {
    return undefined;
  }
}

function formatPhoneWithDdi(value: string) {
  const parsed = splitPhoneByCountry(value);
  const local = maskPhoneByCountry(parsed.localPhone, parsed.countryCode);
  return `+${parsed.countryCode} ${local}`.trim();
}

function compareCountriesByName(
  a: (typeof COUNTRY_CODES)[number],
  b: (typeof COUNTRY_CODES)[number],
) {
  return normalizeCountrySort(a.country).localeCompare(normalizeCountrySort(b.country), "pt-BR");
}

function normalizeCountrySort(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function CountryCodeSelect({
  value,
  onChange,
  compact = false,
  embedded = false,
  persistFavorites = true,
  tabIndex = -1,
}: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
  embedded?: boolean;
  persistFavorites?: boolean;
  tabIndex?: number;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [favoriteCodes, setFavoriteCodes] = React.useState<string[]>([]);
  const [menuRect, setMenuRect] = React.useState<DOMRect | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  // Tab enters the number; Alt+ArrowDown keeps country selection keyboard-accessible.
  React.useEffect(() => {
    const group = rootRef.current?.parentElement;
    if (!group) return;
    const openCountry = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "ArrowDown" && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        setOpen(true);
      }
    };
    group.addEventListener("keydown", openCountry);
    return () => group.removeEventListener("keydown", openCountry);
  }, []);
  const selected = COUNTRY_CODES.find((country) => country.code === value) ?? COUNTRY_CODES[0];
  const filtered = SORTED_COUNTRY_CODES.filter((country) =>
    searchTextMatches(
      `${country.country} ${country.code} ${country.flag}`.toLowerCase(),
      query.toLowerCase(),
    ),
  );
  const favoriteCountries = favoriteCodes
    .map((code) => COUNTRY_CODES.find((country) => country.code === code))
    .filter((country): country is (typeof COUNTRY_CODES)[number] => Boolean(country))
    .sort(compareCountriesByName) as typeof COUNTRY_CODES;

  const loadFavoriteCodes = React.useCallback(() => {
    if (!persistFavorites) return;
    try {
      const stored = JSON.parse(localStorage.getItem(FAVORITE_COUNTRY_CODES_KEY) ?? "[]");
      if (Array.isArray(stored)) {
        setFavoriteCodes(stored.filter((code) => typeof code === "string").slice(0, 5));
      }
    } catch {
      setFavoriteCodes([]);
    }
  }, [persistFavorites]);

  React.useEffect(() => {
    if (!persistFavorites) return;
    loadFavoriteCodes();
    const onStorage = (event: StorageEvent) => {
      if (event.key === FAVORITE_COUNTRY_CODES_KEY) loadFavoriteCodes();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", loadFavoriteCodes);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", loadFavoriteCodes);
    };
  }, [loadFavoriteCodes, persistFavorites]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const updateRect = () => setMenuRect(rootRef.current?.getBoundingClientRect() ?? null);
    updateRect();
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  const persistFavoriteCodes = (codes: string[]) => {
    setFavoriteCodes(codes);
    if (persistFavorites) localStorage.setItem(FAVORITE_COUNTRY_CODES_KEY, JSON.stringify(codes));
  };

  const toggleFavorite = (code: string) => {
    const exists = favoriteCodes.includes(code);
    const next = exists ? favoriteCodes.filter((item) => item !== code) : [...favoriteCodes, code];
    persistFavoriteCodes(next.slice(-5));
  };

  const selectCountryCode = (code: string) => {
    onChange(code);
    setOpen(false);
    setQuery("");
  };

  return (
    <div
      ref={rootRef}
      className={`relative shrink-0 ${embedded ? "w-[76px]" : compact ? "w-20 sm:w-32" : "w-32"}`}
    >
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => setOpen((current) => !current)}
        className={`flex w-full items-center justify-between gap-2 px-3 text-sm outline-none transition ${
          embedded
            ? "h-full rounded-none border-0 bg-surface-1"
            : "h-10 rounded-lg border border-border bg-surface-1 focus:border-primary"
        }`}
      >
        <span>+{selected.code}</span>
        <ChevronDown className="h-4 w-4 text-muted-foreground" />
      </button>
      {open &&
        menuRect &&
        createPortal(
          <div
            className="fixed z-[300] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"
            style={countryCodeMenuStyle(menuRect)}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="border-b border-border p-2">
              <div className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-1 px-3 transition focus-within:border-primary">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar país ou DDI..."
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 border-0 bg-transparent py-2 text-sm outline-none ring-0 placeholder:text-muted-foreground focus:border-0 focus:outline-none focus:ring-0"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground transition hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Limpar busca"
                    title="Limpar busca"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            {favoriteCountries.length > 0 && (
              <div className="border-b border-border p-1">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Favoritos
                </p>
                {favoriteCountries.map((country) => (
                  <CountryCodeOption
                    key={`favorite-${country.code}`}
                    country={country}
                    favorite={favoriteCodes.includes(country.code)}
                    onSelect={() => selectCountryCode(country.code)}
                    onToggleFavorite={() => toggleFavorite(country.code)}
                  />
                ))}
              </div>
            )}
            <div className="max-h-56 overflow-auto p-1">
              {filtered.map((country) => (
                <CountryCodeOption
                  key={country.id}
                  country={country}
                  favorite={favoriteCodes.includes(country.code)}
                  onSelect={() => selectCountryCode(country.code)}
                  onToggleFavorite={() => toggleFavorite(country.code)}
                />
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function countryCodeMenuStyle(rect: DOMRect): React.CSSProperties {
  const viewportWidth = window.innerWidth;
  const width = Math.min(320, viewportWidth - 24);
  const left = Math.min(Math.max(12, rect.left), viewportWidth - width - 12);
  return { top: rect.bottom + 8, left, width };
}

function CountryCodeOption({
  country,
  favorite,
  onSelect,
  onToggleFavorite,
}: {
  country: (typeof COUNTRY_CODES)[number];
  favorite: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-surface-1"
    >
      <span className="min-w-0 flex-1 truncate">
        {country.flag} {country.country}
      </span>
      <span className="font-mono text-xs text-muted-foreground">+{country.code}</span>
      <span
        role="button"
        tabIndex={0}
        aria-label={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        title={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onToggleFavorite();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onToggleFavorite();
        }}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
          favorite ? "text-amber-500" : "text-muted-foreground opacity-70 group-hover:opacity-100"
        }`}
      >
        <Star className={`h-3.5 w-3.5 ${favorite ? "fill-current" : ""}`} />
      </span>
    </button>
  );
}
function isSelectableInstanceStatus(status?: string | null) {
  return (
    status === "CONNECTED" ||
    status === "DISCONNECTED" ||
    status === "connected" ||
    status === "disconnected"
  );
}

function isConnectedInstanceStatus(status?: string | null) {
  return status?.toUpperCase() === "CONNECTED";
}

function uniqueLabels(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean) as string[]));
}

function normalizeContactCustomFieldTab(field: ContactCustomField) {
  const tab = field.tabName?.trim();
  return !tab || tab.toLowerCase() === "geral" || tab.toLowerCase() === "campos adicionais"
    ? "Dados Adicionais"
    : tab;
}

function normalizeContactCustomFieldGroup(field: ContactCustomField) {
  const group = field.groupName?.trim();
  return !group || group.toLowerCase() === "dados do contato" ? "" : group;
}

type CustomerFormData = Partial<Customer> & { nome: string };

function CustomerFormModal({
  open,
  onClose,
  onSubmit,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: CustomerFormData) => void | Promise<void>;
  initial?: Customer;
}) {
  const [form, setForm] = React.useState<Partial<Customer>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (!open) return;
    setForm(
      initial
        ? {
            ...initial,
            email: initial.email?.toLocaleLowerCase("en-US"),
            telefone: initial.telefone ? maskBrazilPhone(initial.telefone) : initial.telefone,
          }
        : {},
    );
    setErrors({});
  }, [initial, open]);

  React.useEffect(() => {
    setErrors((current) => {
      const next = { ...current };
      if ((form.nome?.trim().length ?? 0) >= 2) delete next.nome;
      if (!form.email?.trim() || isValidEmail(form.email)) delete next.email;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [form.email, form.nome]);

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.nome || form.nome.trim().length < 2) errs.nome = "Informe o nome.";
    if (form.email?.trim() && !isValidEmail(form.email)) errs.email = "E-mail inválido.";
    if (Object.keys(errs).length) {
      setErrors(errs);
      if (errs.nome) showRequiredFieldsToast(["Nome"]);
      else toast.error("Revise os campos inválidos.");
      return;
    }
    void onSubmit({ ...form, nome: form.nome!.trim() });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Editar Empresa do Contato" : "Nova Empresa do Contato"}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <EntityFormLog
            show={!!initial}
            createdAt={initial?.createdAt}
            updatedAt={initial?.updatedAt}
          />
          <div className="flex shrink-0 justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" className="save-action-button" onClick={save}>
              {registrationSaveLabel(Boolean(initial))}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-[minmax(7rem,1fr)_8.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <Field label="Nome *">
            <Input
              value={form.nome ?? ""}
              onChange={(event) => setForm({ ...form, nome: event.target.value })}
              aria-invalid={Boolean(errors.nome)}
              className={requiredFieldClassName(Boolean(errors.nome))}
            />
          </Field>
          <Field label="Cor">
            <ColorField
              value={form.cor ?? "#3B82F6"}
              fallback="#3B82F6"
              onChange={(cor) => setForm({ ...form, cor })}
            />
          </Field>
        </div>
        <Field label="Contato Responsável">
          <Input
            value={form.contato_responsavel ?? ""}
            onChange={(event) => setForm({ ...form, contato_responsavel: event.target.value })}
          />
        </Field>
        <Field label="WhatsApp">
          <Input
            value={form.telefone ?? ""}
            onChange={(event) =>
              setForm({ ...form, telefone: maskBrazilPhone(event.target.value) })
            }
            placeholder="(00) 00000-0000"
          />
        </Field>
        <Field label="E-mail">
          <Input
            type="email"
            value={form.email ?? ""}
            onChange={(event) =>
              setForm({ ...form, email: event.target.value.toLocaleLowerCase("en-US") })
            }
            placeholder="email@exemplo.com"
            aria-invalid={Boolean(errors.email)}
            className={requiredFieldClassName(Boolean(errors.email))}
          />
        </Field>
        <Field label="Notas">
          <Textarea
            rows={4}
            value={form.notas ?? ""}
            onChange={(event) => setForm({ ...form, notas: event.target.value })}
          />
        </Field>
      </div>
    </Modal>
  );
}

function normalizeHexColor(value?: string | null, _fallback = "#3B82F6") {
  const digits = String(value ?? "")
    .replace(/[^0-9a-fA-F]/g, "")
    .slice(0, 6);
  return `#${digits.toUpperCase()}`;
}

function completeHexColor(value?: string | null, fallback = "#3B82F6") {
  const normalized = normalizeHexColor(value);
  return normalized.length === 7 ? normalized : normalizeHexColor(fallback);
}

function ColorField({
  value,
  fallback,
  onChange,
}: {
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-h-10 items-center gap-1 rounded-lg border border-border bg-surface-1 px-1.5 transition focus-within:border-primary">
      <input
        type="color"
        value={completeHexColor(value, fallback)}
        onChange={(event) => onChange(normalizeHexColor(event.target.value, fallback))}
        className="h-6 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0"
        aria-label="Selecionar cor"
      />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(normalizeHexColor(event.target.value, fallback))}
        placeholder={completeHexColor(fallback, fallback)}
        maxLength={7}
        className="min-w-0 flex-1 border-0 bg-transparent font-mono text-xs uppercase outline-none ring-0 focus:border-0 focus:outline-none focus:ring-0 max-sm:p-0"
      />
    </div>
  );
}

function customerPayload(data: CustomerFormData) {
  return {
    name: data.nome,
    responsibleContactName: data.contato_responsavel?.trim() || null,
    phone: data.telefone?.trim() || null,
    email: data.email?.trim() || null,
    color: completeHexColor(data.cor, "#3B82F6"),
    notes: data.notas?.trim() || null,
  };
}

function upsertCustomer(customers: Customer[], customer: Customer) {
  const exists = customers.some((item) => item.id === customer.id);
  return exists
    ? sortByOptionLabel(
        customers.map((item) => (item.id === customer.id ? customer : item)),
        (item) => item.nome,
      )
    : sortByOptionLabel([customer, ...customers], (item) => item.nome);
}

function upsertCatalog(items: ContactCatalog[], value: ContactCatalog) {
  const exists = items.some((item) => item.id === value.id);
  return exists
    ? sortByOptionLabel(
        items.map((item) => (item.id === value.id ? value : item)),
        (item) => item.nome,
      )
    : sortByOptionLabel([value, ...items], (item) => item.nome);
}

function departmentPayload(data: DepartamentoFormData) {
  return {
    name: data.name ?? "",
    description: data.description?.trim() || null,
    color: completeHexColor(data.color, "#3B82F6"),
  };
}

function customerDepartmentCatalog(department: ApiCustomerDepartment): ContactCatalog {
  return {
    id: department.id,
    tenantId: department.tenantId,
    nome: department.name,
    descricao: null,
    cor: "#3B82F6",
    customerId: department.customerId,
    active: department.active,
    contactCount: department.contactCount,
    createdAt: department.createdAt,
    updatedAt: department.updatedAt,
  };
}

function resolveContactInstances(values: string[] | undefined, instances: ContactInstanceOption[]) {
  const byKey = new Map<string, ContactInstanceOption>();
  for (const instance of instances) {
    for (const key of [instance.id, instance.value, instance.externalReference, instance.name]) {
      if (key) byKey.set(key, instance);
    }
  }
  return Array.from(
    new Map(
      (values ?? [])
        .map((value) => byKey.get(value))
        .filter((instance): instance is ContactInstanceOption => Boolean(instance))
        .map((instance) => [instance.id, instance]),
    ).values(),
  );
}

function canonicalContactInstanceIds(
  values: string[] | undefined,
  instances: ContactInstanceOption[],
) {
  return resolveContactInstances(values, instances).map((instance) => instance.id);
}

// eslint-disable-next-line react-refresh/only-export-components
export { contactPayload } from "@/lib/contact-payload";
