import * as React from "react";
import { Button } from "@/components/ui-kit";
import { WizardAppearanceContext } from "./context";

/** Independent wizard layout. Chat onboarding is the visual reference. */
export function WizardFrame(props: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <WizardAppearanceContext.Provider value={true}>
      <div data-wizard-library {...props} />
    </WizardAppearanceContext.Provider>
  );
}
export function WizardScope({ children }: { children: React.ReactNode }) {
  return (
    <WizardAppearanceContext.Provider value={true}>{children}</WizardAppearanceContext.Provider>
  );
}
export function WizardButton(props: React.ComponentProps<typeof Button>) {
  return (
    <WizardScope>
      <Button {...props} />
    </WizardScope>
  );
}
