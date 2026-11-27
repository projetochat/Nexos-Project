import { RequiredIndicator } from "./required-indicator";
import {
  WIZARD_CARD_SURFACE,
  WIZARD_CLOSE_BUTTON,
  wizardButtonClassName,
} from "./wizard-library/styles";
import { WizardAppearanceContext } from "./wizard-library/context";
import { guardNativeRequiredSave } from "@/lib/native-required-save-guard";
import { guardMaskedDateSave } from "@/lib/masked-date-save-guard";
import { MaskedDateControl } from "./masked-date-control";
import { isZeroIndicatorValue } from "@/lib/indicator-value";
import { FilterGrid } from "@/components/filter-grid";
import { isRegistrationButton, registrationButtonText } from "@/lib/registration-button";
import { publicAssetUrl } from "@/lib/public-runtime-config";
import { avatarInitials } from "@/lib/avatar-initials";
import * as React from "react";
import {
  setNativeInputValue,
  shouldFillTodayFromShortcut,
  todayValueForInput,
} from "@/lib/date-shortcuts";
import {
  CalendarDays,
  ChevronDown,
  Search,
  X,
  ChartNoAxesCombined,
  AlertTriangle,
  Info,
} from "lucide-react";

/* ============================================================
   Trixus · UI Kit
   Primitivos visuais compartilhados. Usa os tokens definidos em
   src/styles.css. Nenhum estilo hardcoded.
   ============================================================ */

export const cardSurfaceClassName =
  "rounded-lg border border-border bg-card shadow-card sm:rounded-xl";

export function Card({
  children,
  className = "",
  padding = true,
  filterLayout = false,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & {
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
  filterLayout?: boolean;
}) {
  const wizardAppearance = React.useContext(WizardAppearanceContext);
  const Container = filterLayout ? FilterGrid : "div";
  return (
    <Container
      {...rest}
      data-ui-card
      className={`${wizardAppearance ? WIZARD_CARD_SURFACE : cardSurfaceClassName} ${padding ? "p-4" : ""} ${className}`}
    >
      {children}
    </Container>
  );
}

export type InstanceFilterOption = {
  value: string;
  label: string;
  color?: string | null;
};

export function InstanceFilterSelect({
  value,
  onChange,
  options,
  extraOptions = [],
  allLabel = "Todas",
  showAllOption = true,
  className = "",
  invalid = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: InstanceFilterOption[];
  extraOptions?: InstanceFilterOption[];
  allLabel?: string;
  showAllOption?: boolean;
  className?: string;
  invalid?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const allOptions = [...extraOptions, ...options];
  const selected = allOptions.find((option) => option.value === value);

  React.useEffect(() => {
    if (!open) return;
    const onDocumentPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocumentPointerDown);
    return () => document.removeEventListener("mousedown", onDocumentPointerDown);
  }, [open]);

  const choose = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid}
        className={`flex min-h-10 min-w-0 max-w-full w-full items-center justify-between gap-2 rounded-lg border bg-control px-3 py-2 text-left text-sm text-foreground transition hover:border-primary/50 focus:border-primary focus:outline-none ${invalid ? "border-destructive hover:border-destructive focus:border-destructive" : "border-border"}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selected.color ?? "#22c55e" }}
            />
          )}
          <span className="truncate">{selected?.label ?? allLabel}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-64 overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-card"
        >
          {showAllOption && (
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => choose("")}
              className={`flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm transition hover:bg-surface-1 ${
                !value ? "bg-surface-1 text-foreground" : "text-muted-foreground"
              }`}
            >
              {allLabel}
            </button>
          )}
          {allOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={value === option.value}
              onClick={() => choose(option.value)}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition hover:bg-surface-1 ${
                value === option.value ? "bg-surface-1 text-foreground" : "text-muted-foreground"
              }`}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: option.color ?? "#22c55e" }}
              />
              <span className="truncate">{option.label}</span>
            </button>
          ))}
          {allOptions.length === 0 && (
            <p className="px-2.5 py-3 text-sm text-muted-foreground">
              Nenhuma instância disponível.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...rest
}: {
  variant?: "primary" | "secondary" | "ghost" | "outline" | "destructive";
  size?: "sm" | "md" | "lg" | "icon";
  className?: string;
  children: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const wizardAppearance = React.useContext(WizardAppearanceContext);
  const registrationAction =
    !wizardAppearance &&
    size !== "icon" &&
    !["combobox", "tab", "menuitem"].includes(rest.role ?? "") &&
    (isRegistrationButton(children) ||
      className.includes("save-action-button") ||
      "data-registration-action" in rest);
  const saveAction =
    /^salv(?:ar|ando)\b/i.test(registrationButtonText(children).trim()) ||
    className.includes("save-action-button") ||
    "data-save-action" in rest;
  const cancelAction =
    !wizardAppearance &&
    size !== "icon" &&
    variant !== "destructive" &&
    typeof children === "string" &&
    children.trim() === "Cancelar";
  const standardRecordAction =
    !wizardAppearance &&
    !("data-confirm-action" in rest) &&
    typeof children === "string" &&
    ["Visualizar", "Duplicar", "Editar", "Excluir", "Sair", "Desligar"].includes(children.trim());
  const actionLabel = String(
    rest.title ?? rest["aria-label"] ?? registrationButtonText(children),
  ).trim();
  const normalSurfaceControl =
    !wizardAppearance &&
    /^(?:Atualizar|Atualizando\.{3}|Config\. Dashboard|Conf\. Dashboard|Config\. Menu|Conf\. Menu|Configuração de Menu|Ações das conversas|Exportar|Exportar Excel|Importar\s*[/]\s*Exportar)$/i.test(
      actionLabel,
    );
  const mobileRefreshIcon =
    !wizardAppearance &&
    /^(?:Atualizar|Atualizando\.{3})$/i.test(actionLabel) &&
    typeof window !== "undefined" &&
    !/^\/(?:dashboard[^/]*|dashboards)(?:\/|$)/.test(window.location.pathname) &&
    window.location.pathname !== "/";
  const recordControl =
    !wizardAppearance &&
    (size === "icon" || !registrationButtonText(children).trim()) &&
    !("data-confirm-action" in rest) &&
    !/foto|senha|resposta/i.test(actionLabel) &&
    /^(?:visualizar|ver|duplicar|editar|excluir|arquivar|sair|desligar|desconectar|abrir conversa|nova conversa)(?:\b|$)/i.test(
      actionLabel,
    );
  const base =
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:border-primary";
  const sizes: Record<string, string> = {
    sm: "min-h-8 px-2.5 py-1.5 text-xs",
    md: "min-h-10 px-3 py-2 text-sm sm:px-4",
    lg: "min-h-11 px-4 py-2.5 text-sm sm:px-5 sm:text-base",
    icon: "h-9 w-9 text-sm",
  };
  const variants: Record<string, string> = {
    primary: "bg-gradient-brand text-white shadow-glow hover:brightness-110 active:brightness-95",
    secondary: "bg-control text-secondary-foreground border border-border hover:bg-surface-3",
    ghost: "border border-border bg-control text-foreground hover:bg-surface-3",
    outline: "border border-border bg-control text-foreground hover:bg-surface-2",
    destructive: "bg-destructive text-destructive-foreground hover:brightness-110",
  };
  return (
    <button
      data-mobile-refresh-icon={mobileRefreshIcon || undefined}
      aria-label={mobileRefreshIcon ? "Atualizar" : undefined}
      title={mobileRefreshIcon ? "Atualizar" : undefined}
      data-normal-surface-control={normalSurfaceControl || undefined}
      data-save-action={(!wizardAppearance && saveAction) || undefined}
      data-record-control={recordControl || undefined}
      data-icon-only={size === "icon" || !registrationButtonText(children).trim() || undefined}
      data-cancel-action={cancelAction || undefined}
      data-ui-variant={variant}
      className={`${wizardAppearance ? wizardButtonClassName(variant, size) : `${base} ${sizes[registrationAction ? "sm" : size]} ${variants[variant]}`} ${registrationAction ? "registration-action-button" : ""} ${standardRecordAction ? "record-action-button" : ""} ${className}`}
      {...rest}
      onClick={(event) => {
        if ((saveAction || rest.type === "submit") && !guardMaskedDateSave(event.currentTarget)) {
          event.preventDefault();
          return;
        }
        if (
          event.currentTarget.type === "submit" &&
          !rest.onClick &&
          !guardNativeRequiredSave(event.currentTarget)
        ) {
          event.preventDefault();
          return;
        }
        rest.onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}

export const closeButtonClassName =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-control p-0 text-muted-foreground transition hover:bg-surface-3 hover:text-foreground focus:outline-none focus-visible:border-primary disabled:pointer-events-none disabled:opacity-50";

export function CloseButton({
  className = "",
  type = "button",
  "aria-label": ariaLabel = "Fechar",
  ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const wizardAppearance = React.useContext(WizardAppearanceContext);
  return (
    <button
      type={type}
      aria-label={ariaLabel}
      className={`${wizardAppearance ? WIZARD_CLOSE_BUTTON : closeButtonClassName} ${className}`}
      {...rest}
    >
      <X aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

export type BadgeTone = "default" | "success" | "warning" | "info" | "destructive" | "brand";

export function Badge({
  tone = "default",
  children,
  dot = true,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
  dot?: boolean;
}) {
  const tones: Record<BadgeTone, string> = {
    default: "bg-surface-2 text-foreground border-border",
    success: "bg-success/15 text-success border-success/30",
    warning: "bg-warning/15 text-warning border-warning/30",
    info: "bg-info/15 text-info border-info/30",
    destructive: "bg-destructive/15 text-destructive border-destructive/30",
    brand: "bg-primary/15 text-primary border-primary/30",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { "data-date-input"?: string }
>(({ className = "", type, onKeyDown, placeholder, ...rest }, ref) => {
  const isNativeDate = type === "date" || type === "datetime-local";
  if (isNativeDate)
    return (
      <MaskedDateControl
        {...rest}
        ref={ref}
        type={type}
        placeholder={placeholder}
        onKeyDown={onKeyDown}
        className={`min-h-10 min-w-0 max-w-full w-full rounded-lg border border-border bg-control px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary aria-invalid:!border-destructive ${className}`}
      />
    );
  const showsCalendar = isNativeDate || Boolean(rest["data-date-input"]);
  const resolvedPlaceholder =
    placeholder ??
    (type === "date" ? "dd/mm/aaaa" : type === "datetime-local" ? "dd/mm/aaaa hh:mm" : undefined);
  const input = (
    <input
      ref={ref}
      type={type}
      placeholder={resolvedPlaceholder}
      className={`min-h-10 min-w-0 max-w-full w-full rounded-lg border border-border bg-control px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary aria-invalid:!border-destructive focus:aria-invalid:!border-destructive ${
        showsCalendar
          ? `pr-10 ${
              isNativeDate
                ? "[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-2 [&::-webkit-calendar-picker-indicator]:h-7 [&::-webkit-calendar-picker-indicator]:w-7 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0"
                : ""
            }`
          : ""
      } ${className}`}
      onKeyDown={(event) => {
        if (
          (type === "date" || type === "datetime-local") &&
          shouldFillTodayFromShortcut(event.nativeEvent)
        ) {
          event.preventDefault();
          setNativeInputValue(
            event.currentTarget,
            todayValueForInput(type, event.currentTarget.value),
          );
        }
        onKeyDown?.(event);
      }}
      {...rest}
    />
  );

  if (!showsCalendar) return input;

  return (
    <span className="relative block min-w-0 w-full">
      {input}
      <CalendarDays
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        strokeWidth={2}
        aria-hidden="true"
      />
    </span>
  );
});

Input.displayName = "Input";

export function SearchInput({
  value,
  onChange,
  placeholder,
  className = "",
  invalid = false,
  ariaLabel,
  maxLength,
  type,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
  invalid?: boolean;
  ariaLabel?: string;
  maxLength?: number;
  type?: "text" | "search";
}) {
  return (
    <div
      data-filter-search
      className={`flex min-h-10 items-center gap-2 rounded-lg border bg-control px-3 transition ${
        invalid
          ? "border-destructive focus-within:border-destructive"
          : "border-border focus-within:border-primary"
      } ${className}`}
    >
      <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input
        aria-label={ariaLabel}
        maxLength={maxLength}
        type={type}
        value={value}
        aria-invalid={invalid}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 border-0 bg-transparent py-2 text-sm outline-none ring-0 placeholder:text-muted-foreground focus:border-0 focus:outline-none focus:ring-0"
        placeholder={placeholder}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground transition hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
          aria-label="Limpar busca"
          title="Limpar busca"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

export function Textarea({
  className = "",
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`min-h-24 min-w-0 max-w-full w-full rounded-lg border border-border bg-control px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary aria-invalid:!border-destructive focus:aria-invalid:!border-destructive ${className}`}
      {...rest}
    />
  );
}

export function Select({
  className = "",
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block min-w-0 max-w-full w-full">
      <select
        className={`min-h-10 min-w-0 max-w-full w-full appearance-none rounded-lg border border-border bg-control px-3 py-2 pr-9 text-sm outline-none transition focus:border-primary aria-invalid:!border-destructive focus:aria-invalid:!border-destructive ${className}`}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

export function Field({
  label,
  mobileLabel,
  labelSuffix,
  hint,
  error,
  children,
  asLabel = true,
}: {
  label: string;
  labelSuffix?: React.ReactNode;
  mobileLabel?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  asLabel?: boolean;
}) {
  const requiredMarkIndex = label.indexOf("*");
  const hasRequiredMark = requiredMarkIndex >= 0;
  const content = (
    <>
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
        {mobileLabel && (
          <span className="sm:hidden">
            {mobileLabel}
            {hasRequiredMark && (
              <>
                {" "}
                <RequiredIndicator />
              </>
            )}
          </span>
        )}
        <span className={mobileLabel ? "hidden sm:inline" : undefined}>
          {hasRequiredMark ? (
            <>
              {label.slice(0, requiredMarkIndex)}
              <RequiredIndicator />
              {label.slice(requiredMarkIndex + 1)}
            </>
          ) : (
            label
          )}
        </span>
        {labelSuffix}
      </span>
      {children}
      {error ? (
        <span className="mt-1 block text-[11px] font-medium text-destructive">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>
      ) : null}
    </>
  );

  return asLabel ? (
    <label data-filter-field className="block min-w-0 max-w-full">
      {content}
    </label>
  ) : (
    <div data-filter-field className="block min-w-0 max-w-full">
      {content}
    </div>
  );
}

export function Avatar({
  name,
  size = 32,
  className = "",
  src,
}: {
  name: string;
  size?: number;
  className?: string;
  src?: string | null;
}) {
  const initials = avatarInitials(name);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-brand font-semibold text-white shadow-card ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        initials
      )}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-surface-3 ${className}`} />;
}

export function Alert({
  tone,
  title,
  children,
}: {
  tone: "info" | "success" | "warning" | "destructive";
  title: string;
  children?: React.ReactNode;
}) {
  const map = {
    info: "border-info/30 bg-info/10 text-info",
    success: "border-success/30 bg-success/10 text-success",
    warning: "border-warning/30 bg-warning/10 text-warning",
    destructive: "border-destructive/30 bg-destructive/10 text-destructive",
  };
  const Icon = tone === "info" ? Info : AlertTriangle;
  const standard = tone !== "success";
  return (
    <div
      data-standard-alert={standard ? tone : undefined}
      className={`rounded-lg border p-4 ${standard ? "flex items-center gap-3 text-left" : ""} ${map[tone]}`}
    >
      {standard && (
        <Icon data-alert-icon aria-hidden="true" className="h-[30px] w-[30px] shrink-0" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        {children && <p className="mt-0.5 text-sm text-foreground/80">{children}</p>}
      </div>
    </div>
  );
}

export function KPI({
  label,
  value,
  delta,
  tone = "info",
  icon = <ChartNoAxesCombined className="h-6 w-6" />,
}: {
  label: string;
  value: string;
  delta?: string;
  tone?: "success" | "warning" | "info" | "destructive";
  icon?: React.ReactNode;
}) {
  const toneClass = {
    success: "text-success",
    warning: "text-warning",
    info: "text-info",
    destructive: "text-destructive",
  }[tone];
  return (
    <Card className={`kpi-card mobile-indicator-card ${icon ? "relative overflow-hidden" : ""}`}>
      <p data-indicator-title className="text-xs uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <p
        data-indicator-value
        data-indicator-zero={isZeroIndicatorValue(value) || undefined}
        className="mt-3 font-mono text-3xl font-semibold tabular-nums"
      >
        {value}
      </p>
      {delta && (
        <p data-indicator-caption className={`mt-1 text-xs font-medium ${toneClass}`}>
          {delta}
          {" vs semana"}
        </p>
      )}
      {icon && (
        <span
          data-indicator-icon
          className={`absolute bottom-4 right-4 ${toneClass}`}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
    </Card>
  );
}

export function SectionHeader({
  title,
  unwrapTitle = false,
  subtitle,
  subtitleClassName = "",
  actions,
  stackActionsOnMobile = false,
}: {
  title: string;
  unwrapTitle?: boolean;
  subtitle?: string;
  subtitleClassName?: string;
  actions?: React.ReactNode;
  stackActionsOnMobile?: boolean;
}) {
  return (
    <div
      className={`mb-3 grid ${stackActionsOnMobile ? "grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"} items-start gap-3 sm:mb-6 sm:gap-3`}
    >
      {unwrapTitle && !subtitle ? (
        <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h1>
      ) : (
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {subtitle && (
            <p
              data-screen-subtitle={/^\s*\d+\b/.test(subtitle) ? "count" : "description"}
              className={`mt-1 text-sm text-muted-foreground ${subtitleClassName}`}
            >
              {subtitle}
            </p>
          )}
        </div>
      )}
      {actions && (
        <div
          data-section-header-actions
          className="flex shrink-0 flex-wrap items-center justify-end gap-2"
        >
          {actions}
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center py-16 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface-2 text-muted-foreground">
          {icon}
        </div>
      )}
      <p className="text-base font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </Card>
  );
}

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <img
      src={publicAssetUrl("/trixus-logo.png")}
      alt="Trixus"
      width={size}
      height={size}
      className="shrink-0 object-contain"
    />
  );
}
