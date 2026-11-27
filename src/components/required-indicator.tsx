import * as React from "react";

export function RequiredIndicator() {
  return <span className="text-destructive" data-required-indicator="true">*</span>;
}

export function requiredLabelContent(children: React.ReactNode): React.ReactNode {
  return React.Children.map(children, child => {
    if (typeof child !== "string" || !child.includes("*")) return child;
    return child.split("*").flatMap((part, index) => index ? [<RequiredIndicator key={index}/>, part] : [part]);
  });
}
