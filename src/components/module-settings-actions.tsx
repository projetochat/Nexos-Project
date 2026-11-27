import * as React from "react";
/** Undefined: standalone resource; null: module header awaiting its target. */
export const ModuleSettingsActionsTarget = React.createContext<HTMLElement | null | undefined>(
  undefined,
);
