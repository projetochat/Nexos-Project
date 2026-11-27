import { isRegistrationButton, registrationButtonText } from "@/lib/registration-button";
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { buttonVariants } from "./button-variants";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const registrationAction =
      size !== "icon" &&
      !["combobox", "tab", "menuitem"].includes(props.role ?? "") &&
      (isRegistrationButton(props.children) ||
        !!className?.includes("save-action-button") ||
        "data-registration-action" in props);
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        data-save-action={
          /^salv(?:ar|ando)\b/i.test(registrationButtonText(props.children).trim()) ||
          className?.includes("save-action-button") ||
          undefined
        }
        className={cn(
          buttonVariants({ variant, size: registrationAction ? "sm" : size, className }),
          registrationAction && "registration-action-button",
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button };
