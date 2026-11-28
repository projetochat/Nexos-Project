import * as React from "react";
import { Input } from "../ui-kit";

type TypedInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;
/** Shared presentation, keyboard and native validation; callers retain their domain masks and contracts. */
export const NumberInput = React.forwardRef<HTMLInputElement, TypedInputProps>((props, ref) => (
  <Input inputMode="decimal" {...props} ref={ref} type="number" />
));
export const EmailInput = React.forwardRef<HTMLInputElement, TypedInputProps>((props, ref) => (
  <Input
    autoComplete="email"
    autoCapitalize="none"
    spellCheck={false}
    {...props}
    ref={ref}
    type="email"
  />
));
export const PhoneInput = React.forwardRef<HTMLInputElement, TypedInputProps>((props, ref) => (
  <Input autoComplete="tel" inputMode="tel" {...props} ref={ref} type="tel" />
));
export const PostalCodeInput = React.forwardRef<HTMLInputElement, TypedInputProps>((props, ref) => (
  <Input autoComplete="postal-code" inputMode="numeric" {...props} ref={ref} type="text" />
));
NumberInput.displayName = "NumberInput";
EmailInput.displayName = "EmailInput";
PhoneInput.displayName = "PhoneInput";
PostalCodeInput.displayName = "PostalCodeInput";
