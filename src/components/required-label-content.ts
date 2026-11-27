import * as React from "react";
import { RequiredIndicator } from "./required-indicator";
export function requiredLabelContent(children: React.ReactNode): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child !== "string" || !child.includes("*")) return child;
    return child
      .split("*")
      .flatMap((part, index) =>
        index ? [React.createElement(RequiredIndicator, { key: index }), part] : [part],
      );
  });
}
