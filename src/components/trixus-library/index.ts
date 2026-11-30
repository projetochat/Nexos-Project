export { RecordActionGroup } from "./record-action-group";
/** Public entry for the existing shared components. Keep legacy imports compatible during migration. */
export {
  Button,
  CloseButton,
  Card,
  Badge,
  Input,
  SearchInput,
  Textarea,
  Select,
  Field,
  Avatar,
  Skeleton,
  Alert,
  KPI,
  SectionHeader,
  EmptyState,
  InstanceFilterSelect,
  LogoMark,
} from "../ui-kit";
export { RefreshButton, RefreshLoading, RefreshContent } from "../refresh-button";
export { useManualRefresh } from "@/hooks/use-manual-refresh";
export { ClearFiltersButton } from "../clear-filters-button";
export { ExportExcelButton } from "../export-excel-button";
export { GridPaginationFooter } from "../grid-pagination-footer";
export { RecordActionsHeader } from "../record-actions-header";
export { FilterGrid } from "../filter-grid";
export { FilterPeriodDateFields } from "../filter-period-date-fields";
export { IndicatorCard, ResponsiveIndicatorLabel } from "../indicator-card";
export { Modal, ConfirmDialog } from "../modal";
export { DeletionConfirmDialog } from "../deletion-confirm-dialog";
export { ConfirmationWarning } from "./confirmation-warning";
export type { FilterDateSelection } from "../filter-period-date-fields";
export { RecordAction } from "./record-action";
export {
  DataTable,
  DataTableHead,
  DataTableBody,
  DataTableFoot,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "./table";
export { PresentationToggleButton } from "./presentation-toggle";
export { PANEL_SECTION_GAP, PANEL_GRID_GAP } from "./layout";
export { DateInput } from "./date-input";
export { DateTimeInput } from "./date-time-input";
export { ReadonlySection } from "./readonly-section";
export { SectionStack } from "./section-stack";
export { RecordCard, RecordCardSection, RecordCardFooter } from "./record-card";

export { deletionDependencyIcon } from "./deletion-dependency-icon";

export { ColorInput } from "./color-input";

export { ChoiceIndicator } from "./choice-indicator";

export {
  SHELL_COLUMN_CLASS,
  SHELL_SCROLL_CONTENT_CLASS,
  SHELL_FULL_CONTENT_CLASS,
} from "./shell-layout";

export { CompactFinancialTable } from "./compact-financial-table";

export { displayDateTime } from "@/lib/format";
export { permissionControlDisabled } from "@/lib/access-profile-permission-tree";

export { ColumnSortButton } from "./column-sort";
export {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
} from "@/components/trixus-library/column-sort-state";

export type { ColumnSortState } from "@/components/trixus-library/column-sort-state";

export { loadSortedTablePage } from "./sorted-table-page";

export { RecordStatusFilter } from "../record-status-filter";
export { matchesRecordStatus, type RecordStatusFilterValue } from "@/lib/record-status-filter";

export { RecordAuditFooter } from "./record-audit-footer";
export { QUEUE_ICON_COLOR } from "@/lib/queue-prefs";
export {
  DashboardComponentRenderer,
  type DashboardVisualDatum,
} from "../dashboard-component-renderer";
export { DashboardMaximizeFrame } from "../dashboard-maximize-frame";

export { DashboardDrillScroll } from "./dashboard-drill-scroll";
export { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";

export { DashboardGrid } from "./dashboard-grid";

export { PasswordVisibilityInput } from "./password-input";
export { settingsRestoredMessage } from "@/lib/settings-restored-message";
export { ReadonlyRecordModal } from "./readonly-record-modal";
export { ReadonlyAttachment } from "./readonly-attachment";

export {
  InteractiveMessageFooter,
  interactiveMessageActionClassName,
} from "./interactive-message-footer";

export { NativeColorInput } from "./native-color-input";

export { NumberInput, EmailInput, PhoneInput, PostalCodeInput } from "./typed-inputs";

export { TagMultiSelect } from "./tag-multi-select";
export { useSelectorDismiss } from "./use-selector-dismiss";

export { useModalSelectorBoundary } from "./use-modal-selector-boundary";

export { CallDevices } from "./call-devices";
export type { CallDeviceKind, CallDeviceState } from "./call-devices";

export { CallInvitationPreview } from "./call-invitation-preview";
export { CallRoomLayout, CallRoomPanel, CallVideoTile, CallVideoGrid } from "./call-room-layout";
