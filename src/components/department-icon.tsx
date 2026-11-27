import { CatalogIcon, CatalogIconPicker } from "./catalog-icon-picker";
import {
  CreditCard,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Headphones,
  Monitor,
  Network,
  Package,
  Receipt,
  ShoppingCart,
  Truck,
} from "lucide-react";
import * as React from "react";
import type { ComponentType } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { DepartmentIcon as DepartmentIconName } from "@/lib/trixus-api";

export const DEPARTMENT_ICON_OPTIONS = [
  { id: "department", label: "Departamento", icon: Network },
  { id: "shopping-cart", label: "Comercial", icon: ShoppingCart },
  { id: "dollar-sign", label: "Financeiro", icon: DollarSign },
  { id: "credit-card", label: "Cobrança", icon: CreditCard },
  { id: "truck", label: "Logística", icon: Truck },
  { id: "package", label: "Estoque", icon: Package },
  { id: "receipt", label: "Fiscal", icon: Receipt },
  { id: "headset", label: "Suporte", icon: Headphones },
  { id: "monitor", label: "TI", icon: Monitor },
] satisfies Array<{
  id: DepartmentIconName;
  label: string;
  icon: ComponentType<{ className?: string }>;
}>;

const legacyDepartmentIcons: Record<string, string> = {
  department: "Network",
  "shopping-cart": "ShoppingCart",
  "dollar-sign": "DollarSign",
  "credit-card": "CreditCard",
  truck: "Truck",
  package: "Package",
  receipt: "Receipt",
  headset: "Headphones",
  monitor: "Monitor",
};
export function DepartmentIcon({
  icon,
  className = "h-5 w-5",
}: {
  icon?: DepartmentIconName;
  className?: string;
}) {
  return (
    <CatalogIcon
      name={legacyDepartmentIcons[icon ?? ""] ?? icon ?? "Network"}
      className={className}
    />
  );
}
export function DepartmentIconSelect({
  value = "department",
  onChange,
  disabled = false,
}: {
  value?: DepartmentIconName;
  onChange: (value: DepartmentIconName) => void;
  disabled?: boolean;
}) {
  return disabled ? (
    <div
      className="flex min-h-10 items-center rounded-lg border border-border bg-surface-1 px-3"
      aria-label="Ícone do departamento"
    >
      <DepartmentIcon icon={value} />
    </div>
  ) : (
    <div className="[&>button]:min-h-10 [&>button]:w-full">
      <CatalogIconPicker
        value={legacyDepartmentIcons[value] ?? value}
        onChange={onChange}
        compact
        label="Clique para alterar o ícone"
      />
    </div>
  );
}
