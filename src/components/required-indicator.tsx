import * as React from "react";

export function RequiredIndicator() {
  return (
    <span className="text-destructive" data-required-indicator="true">
      *
    </span>
  );
}
