import * as React from "react";
import { cardSurfaceClassName } from "../ui-kit";

/** Record cards only: indicator cards, forms and modal panels retain their own density. */
export function RecordCard({
  as: Tag = "div",
  padding = true,
  surface = true,
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "article";
  padding?: boolean;
  surface?: boolean;
  children: React.ReactNode;
}) {
  return React.createElement(
    Tag,
    {
      ...props,
      "data-ui-card": "",
      "data-record-card": "",
      "data-record-card-sectioned": !padding || undefined,
      className: `${surface ? cardSurfaceClassName : ""} ${padding ? "!p-3" : "!p-0"} ${className}`,
    },
    children,
  );
}

/** Sectioned cards have zero outer padding so integrated borders/footers stay integrated. */
export function RecordCardSection({
  className = "",
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} data-record-card-section className={`!p-3 ${className}`} />;
}
export function RecordCardFooter({
  className = "",
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...props} data-record-card-footer className={`!mx-3 !px-0 !py-3 ${className}`} />;
}
