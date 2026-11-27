import * as React from "react";
import { ClearFiltersButton } from "./clear-filters-button";

/** Shared filter layout: mobile2, tablet4, desktop up to8 fields per row. */
export function FilterGrid({
  children,
  desktopColumns = 8,
  otherFieldPercent = 15,
  clearActionFromSearch = true,
  clearFilters,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  desktopColumns?: number;
  otherFieldPercent?: 15;
  clearActionFromSearch?: boolean;
  clearFilters?: { active: boolean; onClear: () => void };
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const update = () => {
      root
        .querySelectorAll(
          "[data-filter-item],[data-filter-wide],[data-filter-group],[data-filter-date-order],[data-filter-action],[data-filter-last],[data-filter-search-field],[data-filter-search-clear],[data-filter-search-clear-stacked]",
        )
        .forEach((node) => {
          node.removeAttribute("data-filter-item");
          node.removeAttribute("data-filter-wide");
          node.removeAttribute("data-filter-group");
          node.removeAttribute("data-filter-date-order");
          node.removeAttribute("data-filter-action");
          node.removeAttribute("data-filter-last");
          node.removeAttribute("data-filter-search-field");
          node.removeAttribute("data-filter-search-clear");
          node.removeAttribute("data-filter-search-clear-stacked");
        });
      const fields: HTMLElement[] = [];
      const controls =
        'input:not([type="hidden"]):not([type="checkbox"]),select,[role="combobox"],[aria-haspopup="listbox"]';
      const visit = (container: Element) =>
        Array.from(container.children).forEach((child) => {
          if (
            !(child instanceof HTMLElement) ||
            child.hidden ||
            child.getAttribute("aria-hidden") === "true" ||
            getComputedStyle(child).display === "none"
          )
            return;
          const count = child.matches(controls) ? 1 : child.querySelectorAll(controls).length;
          if (!count && !child.matches("[data-filter-field]")) {
            if (
              child.matches('[aria-label="Limpar filtros"]') ||
              child.querySelector('[aria-label="Limpar filtros"]')
            )
              child.setAttribute("data-filter-action", "");
            return;
          }
          // Date inputs may contain a second native picker; a label is still one field.
          const hasOwnLabel = Array.from(child.children).some(
            (node) => node.matches("label") && !node.querySelector(controls),
          );
          if (child.matches("label,[data-filter-field]") || hasOwnLabel || count === 1) {
            child.setAttribute("data-filter-item", "");
            fields.push(child);
          } else {
            child.setAttribute("data-filter-group", "");
            visit(child);
          }
        });
      visit(root);
      const search = fields.find(
        (field) =>
          field.matches('[data-filter-search],input[type="search"]') ||
          field.querySelector('[data-filter-search],input[type="search"]') ||
          /^(busca|pesquisa)\b/i.test(field.textContent?.trim() ?? ""),
      );
      const proportional =
        fields.length >= 2 &&
        fields.length <= (otherFieldPercent === 15 ? 5 : 4) &&
        Boolean(search) &&
        !root.hasAttribute("data-compact-chat-filters");
      root.toggleAttribute("data-filter-proportional", proportional);
      if (proportional) search?.setAttribute("data-filter-search-field", "");
      root.setAttribute("data-filter-count", String(fields.length));
      root.style.setProperty(
        "--filter-columns",
        String(Math.max(1, Math.min(desktopColumns, fields.length))),
      );
      for (const field of fields) {
        const label = (field.textContent ?? "")
          .trim()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        const dateOrder = /^periodo/.test(label)
          ? 1
          : /^(dt\.?\s*inicial|data inicial|inicial)/.test(label)
            ? 2
            : /^(dt\.?\s*final|data final|final)/.test(label)
              ? 3
              : 0;
        if (dateOrder) field.setAttribute("data-filter-date-order", String(dateOrder));
      }
      // Real fractional tracks preserve the proportions after subtracting the 12px gaps.
      if (proportional) {
        const ordered = [...fields].sort(
          (a, b) => Number(a.dataset.filterDateOrder ?? 0) - Number(b.dataset.filterDateOrder ?? 0),
        );
        root.style.setProperty(
          "--filter-proportional-columns",
          ordered
            .map(
              (field) =>
                `minmax(0,${otherFieldPercent === 15 ? (field === search ? 100 - 15 * (fields.length - 1) : 15) : field === search ? 6 - fields.length : 1}fr)`,
            )
            .join(" "),
        );
      } else root.style.removeProperty("--filter-proportional-columns");
      if (fields.length % 2) {
        const preferred =
          fields.find(
            (field) =>
              field.querySelector('[data-filter-search],input[type="search"]') ||
              field.matches("[data-filter-search]"),
          ) ?? fields.find((field) => /^per[ií]odo/i.test(field.textContent?.trim() ?? ""));
        preferred?.setAttribute("data-filter-wide", "");
      }
      const actions = Array.from(root.querySelectorAll<HTMLElement>("[data-filter-action]"));
      const ordered = [...fields].sort(
        (a, b) => Number(a.dataset.filterDateOrder ?? 0) - Number(b.dataset.filterDateOrder ?? 0),
      );
      const last = ordered.at(-1);
      const actionSpace = actions.reduce((sum, action) => sum + (action.offsetWidth || 40) + 12, 0);
      root.style.setProperty("--filter-action-space", `${actionSpace}px`);
      const width = window.innerWidth;
      const financialDesktop = root.hasAttribute("data-financial-filters") && width >= 1280;
      const fromSearch =
        clearActionFromSearch &&
        !!search &&
        actions.length > 0 &&
        !root.hasAttribute("data-compact-chat-filters") &&
        !financialDesktop;
      root.toggleAttribute("data-filter-search-action", fromSearch && width >= 768);
      root.toggleAttribute(
        "data-filter-equal-action",
        clearActionFromSearch &&
          !search &&
          actions.length > 0 &&
          !root.hasAttribute("data-compact-chat-filters") &&
          !financialDesktop,
      );
      if (fromSearch) {
        search?.setAttribute("data-filter-search-clear", "");
        if (width >= 768) {
          const columns = proportional
            ? fields.length
            : Math.min(width >= 1024 ? desktopColumns : 4, fields.length);
          const gap = parseFloat(getComputedStyle(root).columnGap) || 12;
          const available = `(100% - ${(columns - 1) * gap}px)`;
          const searchColumn = ordered.indexOf(search!) % columns;
          const tracks = Array.from({ length: columns }, (_, index) => {
            const share = proportional
              ? (ordered[index] === search ? 100 - 15 * (fields.length - 1) : 15) / 100
              : 1 / columns;
            return `minmax(0,calc(${available} * ${share}${index === searchColumn ? " - var(--filter-action-space)" : ""}))`;
          });
          root.style.setProperty("--filter-action-columns", tracks.join(" "));
        } else {
          root.style.removeProperty("--filter-action-columns");
        }
      } else {
        root.style.removeProperty("--filter-action-columns");
        if (last && actions.length && !root.hasAttribute("data-filter-equal-action"))
          last.setAttribute("data-filter-last", "");
      }
      const anchor = fromSearch && width < 768 ? search : last;
      if (anchor) {
        const rootBox = root.getBoundingClientRect(),
          anchorBox = anchor.getBoundingClientRect();
        const alignedControl =
          width >= 768
            ? anchor.querySelector<HTMLElement>(
                'input:not([type="hidden"]):not([type="date"]),select,[role="combobox"]',
              )
            : null;
        const controlBox = alignedControl?.getBoundingClientRect();
        let right =
          (fromSearch && width >= 768) || root.hasAttribute("data-filter-equal-action")
            ? 0
            : rootBox.right - anchorBox.right;
        for (const action of [...actions].reverse()) {
          action.style.insetInlineEnd = `${right}px`;
          action.style.top = `${controlBox ? (controlBox.top + controlBox.bottom) / 2 - rootBox.top - action.offsetHeight / 2 : anchorBox.bottom - rootBox.top - action.offsetHeight}px`;
          right += (action.offsetWidth || 40) + 12;
        }
      }
    };
    update();
    let observedWidth = root.getBoundingClientRect().width;
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const nextWidth = root.getBoundingClientRect().width;
            if (Math.abs(nextWidth - observedWidth) < 0.5) return;
            observedWidth = nextWidth;
            update();
          });
    resizeObserver?.observe(root);
    window.addEventListener("resize", update);
    const observer = new MutationObserver(update);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "aria-hidden", "class"],
    });
    return () => {
      resizeObserver?.disconnect();
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [desktopColumns, otherFieldPercent, clearActionFromSearch]);
  return (
    <div {...props} ref={ref} data-filter-grid>
      {children}
      {clearFilters?.active && <ClearFiltersButton onClick={clearFilters.onClear} />}
    </div>
  );
}
