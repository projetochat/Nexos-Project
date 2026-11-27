import { isZeroIndicatorValue } from "@/lib/indicator-value";
import * as React from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { Card } from "./ui-kit";

/** Abbreviations are enabled only by the scoped Dashboard Chamados mobile stylesheet. */
export function ResponsiveIndicatorLabel({ label }: { label: string }) {
  const short: Record<string, string> = {
    "Aguardando validação": "Ag. validação",
    "DEV aguardando aprovação": "DEV ag. aprovação",
  };
  if (!short[label]) return <>{label}</>;
  return (
    <>
      <span className="indicator-label-full">{label}</span>
      <span className="indicator-label-short">{short[label]}</span>
    </>
  );
}

/** Indicator variants from Chat, corrected Chamados dashboard and Chamados summary.
 * Listing cards and form panels deliberately keep their own components. */
export function IndicatorCard({
  label,
  value,
  subtitle,
  icon = <ChartNoAxesCombined />,
  variant = "summary",
  className = "",
  iconClassName = "bg-info/15 text-info",
  valueClassName = "",
  titleAs: Title = "p",
}: {
  titleAs?: "p" | "h2";
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  variant?: "summary" | "horizontal";
  className?: string;
  iconClassName?: string;
  valueClassName?: string;
}) {
  const withoutCurrency = (content: React.ReactNode): React.ReactNode => {
    if (typeof content === "string") return content.replace(/R\$[\s\u00a0]*/g, "");
    return content;
  };
  value = withoutCurrency(value);
  subtitle = withoutCurrency(subtitle);
  const title = (
    <Title
      data-indicator-title
      className="text-xs leading-4 uppercase tracking-widest text-muted-foreground"
    >
      <ResponsiveIndicatorLabel label={label} />
    </Title>
  );
  const caption =
    subtitle == null ? null : (
      <p data-indicator-caption className="mt-1 text-xs leading-4 text-muted-foreground">
        {subtitle}
      </p>
    );
  const symbol = (
    <span
      data-indicator-icon
      aria-hidden="true"
      className={`indicator-symbol shrink-0 ${variant === "horizontal" ? "grid h-12 w-12 place-items-center rounded-xl [&_svg]:h-6 [&_svg]:w-6" : "grid h-8 w-8 place-items-center rounded-full [&_svg]:h-4 [&_svg]:w-4"} ${iconClassName}`}
    >
      {icon || <ChartNoAxesCombined />}
    </span>
  );
  return (
    <Card
      style={{ fontVariantNumeric: "normal", fontFeatureSettings: '"zero" 0' }}
      className={`indicator-card mobile-indicator-card min-w-0 p-4 ${variant === "horizontal" ? "flex items-center gap-3" : "flex min-h-24 flex-col"} ${className}`}
    >
      {variant === "horizontal" ? (
        <>
          {symbol}
          <div data-indicator-body className="min-w-0">
            {title}
            <div
              data-indicator-value
              data-indicator-zero={isZeroIndicatorValue(value) || undefined}
              className={`mt-3 break-words text-2xl font-semibold tabular-nums ${valueClassName}`}
            >
              {value}
            </div>
            {caption}
          </div>
        </>
      ) : (
        <>
          {title}
          <div data-indicator-body className="mt-3 flex min-w-0 items-center justify-between gap-3">
            <div data-indicator-body className="min-w-0">
              <div
                data-indicator-value
                data-indicator-zero={isZeroIndicatorValue(value) || undefined}
                className={`break-words font-mono text-3xl font-semibold tabular-nums ${valueClassName}`}
              >
                {value}
              </div>
              {caption}
            </div>
            {symbol}
          </div>
        </>
      )}
    </Card>
  );
}
