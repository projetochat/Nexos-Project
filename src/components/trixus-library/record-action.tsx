import * as React from "react";

type RecordActionProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: React.ReactElement<{ className?: string }>;
  label: string;
  danger?: boolean;
  success?: boolean;
  ariaLabel?: string;
};

/** Shared record action. Consumers retain native events, permissions and business callbacks. */
export const RecordAction = React.forwardRef<HTMLButtonElement, RecordActionProps>(
  function RecordAction(
    {
      icon,
      label,
      danger,
      success,
      disabled = false,
      ariaLabel,
      title,
      className = "",
      type = "button",
      ...props
    },
    ref,
  ) {
    const hover = danger
      ? "hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
      : "hover:border-primary/40 hover:text-primary";
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        disabled={disabled}
        aria-label={props["aria-label"] ?? ariaLabel ?? label}
        title={title ?? label}
        data-record-control="true"
        data-icon-only="true"
        className={`flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-control transition disabled:cursor-not-allowed disabled:opacity-50 ${success ? "action-hover-success" : hover} ${className}`}
      >
        {React.cloneElement(icon, { className: `h-4 w-4 ${icon.props.className ?? ""}`.trim() })}
      </button>
    );
  },
);
