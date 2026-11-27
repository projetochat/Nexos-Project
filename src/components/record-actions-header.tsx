import * as React from "react";

/** Keep the heading above the actual permitted actions without moving buttons. */
export function RecordActionsHeader({
  children,
  className = "",
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  const action =
    typeof children === "string" && children.trim().toLocaleLowerCase("pt-BR") === "ações";
  const ref = React.useRef<HTMLTableCellElement>(null);
  const [offset, setOffset] = React.useState(0);
  React.useLayoutEffect(() => {
    const header = ref.current,
      table = header?.closest("table");
    if (!action || !header || !table) return;
    const measure = () => {
      const index = Array.from((header.parentElement as HTMLTableRowElement).cells)
        .slice(0, header.cellIndex)
        .reduce((n, cell) => n + cell.colSpan, 0);
      let widest: { left: number; right: number } | undefined;
      for (const body of Array.from(table.tBodies))
        for (const row of Array.from(body.rows)) {
          let logical = 0;
          const cell = Array.from(row.cells).find((cell) => {
            const current = logical;
            logical += cell.colSpan;
            return current === index;
          });
          if (!cell || cell.colSpan !== 1) continue;
          const boxes = Array.from(
            cell.querySelectorAll<HTMLElement>('button,a[href],a[role="button"]'),
          )
            .filter(
              (button) =>
                getComputedStyle(button).visibility !== "hidden" &&
                button.getAttribute("aria-hidden") !== "true",
            )
            .map((button) => button.getBoundingClientRect())
            .filter((box) => box.width > 0);
          if (!boxes.length) continue;
          const box = {
            left: Math.min(...boxes.map((box) => box.left)),
            right: Math.max(...boxes.map((box) => box.right)),
          };
          if (!widest || box.right - box.left > widest.right - widest.left) widest = box;
        }
      if (!widest) {
        setOffset(0);
        return;
      }
      const center = (widest.left + widest.right) / 2;
      const box = header.getBoundingClientRect(),
        style = getComputedStyle(header);
      const origin =
        (box.left +
          parseFloat(style.paddingLeft || "0") +
          box.right -
          parseFloat(style.paddingRight || "0")) /
        2;
      setOffset(Math.round((center - origin) * 100) / 100);
    };
    measure();
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
    resize?.observe(table);
    resize?.observe(header);
    const mutations = new MutationObserver(measure);
    mutations.observe(table, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "hidden"],
    });
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      resize?.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [action]);
  if (!action)
    return (
      <th {...props} className={className}>
        {children}
      </th>
    );
  return (
    <th
      {...props}
      ref={ref}
      className={`${className} text-center`}
      data-record-actions-heading
      style={{ ...props.style, textAlign: "center" }}
    >
      <span className="relative inline-block" style={{ left: offset }}>
        {children}
      </span>
    </th>
  );
}
