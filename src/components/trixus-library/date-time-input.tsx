import * as React from "react";
import { Input } from "../ui-kit";
/** Same masked input contract, explicitly selecting date and time. */
export const DateTimeInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>((props, ref) => <Input {...props} ref={ref} type="datetime-local" />);
DateTimeInput.displayName = "DateTimeInput";
