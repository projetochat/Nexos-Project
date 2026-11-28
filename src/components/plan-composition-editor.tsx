import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { CatalogIcon } from "./catalog-icon-picker";
import { Button, Input, SearchInput } from "@/components/ui-kit";
import { Modal } from "@/components/modal";
import type { CatalogProduct } from "@/lib/product-catalog-api";
import type { PlatformPlanComposition } from "@/lib/trixus-api";
import {
  formatPlatformCurrency,
  formatPlatformMoneyInput,
  parsePlatformMoneyToCents,
} from "@/lib/platform-field-formats";

import { planCompositionTotal } from "@/lib/plan-composition";

export function PlanCompositionSummary({ value }: { value: PlatformPlanComposition[] }) {
  return (
    <div className="space-y-3">
      {value.map((product) => (
        <section key={product.productId} className="min-w-0 rounded-xl border border-border">
          <h4 className="flex items-center gap-2 border-b border-border bg-control px-3 py-2 font-semibold">
            <CatalogIcon name={product.icon} className="h-7 w-7 shrink-0" /> {product.productName}
          </h4>
          <div className="space-y-2 p-3 text-sm">
            {product.items.map((item) => (
              <div key={item.itemId} className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 break-words">
                  <CatalogIcon name={item.icon} className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                  {item.itemName}
                </span>
                <span className="shrink-0 font-mono text-xs">
                  {item.quantity.toLocaleString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function PlanCompositionEditor({
  value,
  products,
  onChange,
  loading = false,
  error,
}: {
  value: PlatformPlanComposition[];
  products: CatalogProduct[];
  onChange: (value: PlatformPlanComposition[]) => void;
  loading?: boolean;
  error?: string | null;
}) {
  const [selecting, setSelecting] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [removedProducts, setRemovedProducts] = React.useState<string[]>([]);
  const [pendingProducts, setPendingProducts] = React.useState<CatalogProduct[]>([]);
  const selectable = products.filter(
    (product) =>
      product.status === "ACTIVE" &&
      Boolean(product.moduleKey) &&
      searchTextMatches(
        product.name.toLocaleLowerCase("pt-BR"),
        query.trim().toLocaleLowerCase("pt-BR"),
      ),
  );
  function compose(product: CatalogProduct): PlatformPlanComposition {
    return {
      productId: product.id,
      productName: product.name,
      description: product.description,
      icon: product.icon,
      moduleKey: product.moduleKey,
      totalCents: 0,
      items: product.items
        .filter((item) => Boolean(item.id))
        .map((item) => ({
          itemId: item.id!,
          itemName: item.name,
          icon: item.icon,
          kind: item.kind,
          quantity: 1,
          referencePriceCents: 0,
          totalCents: 0,
        })),
    };
  }
  const commitProducts = () => {
    onChange([
      ...value.filter((product) => !removedProducts.includes(product.productId)),
      ...pendingProducts
        .filter((product) => !value.some((entry) => entry.productId === product.id))
        .map(compose),
    ]);
    setPendingProducts([]);
    setSelecting(false);
  };
  function changeItem(
    productId: string,
    itemId: string,
    patch: { quantity?: number; referencePriceCents?: number },
  ) {
    onChange(
      value.map((product) =>
        product.productId !== productId
          ? product
          : {
              ...product,
              items: product.items.map((item) =>
                item.itemId !== itemId ? item : { ...item, ...patch },
              ),
            },
      ),
    );
  }
  return (
    <section className="mt-3 space-y-3 border-t border-border pt-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">Produtos</h3>
        <Button
          variant="primary"
          size="sm"
          disabled={loading || Boolean(error)}
          onClick={() => {
            setPendingProducts([]);
            setRemovedProducts([]);
            setQuery("");
            setSelecting(true);
          }}
        >
          <Plus className="h-4 w-4" /> Produto
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-muted-foreground">Carregando produtos...</p>}
      {!value.length && (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Adicione os produtos que compõem este plano.
        </p>
      )}
      {value.map((product) => (
        <section
          key={product.productId}
          className="overflow-hidden rounded-xl border border-border"
        >
          <div className="flex h-[34.68px] sm:h-[40.8px] items-center justify-between gap-2 sm:gap-3 bg-control px-2.5 sm:px-3 py-0">
            <h4 className="flex min-w-0 items-center gap-2 sm:gap-3 text-xs sm:text-sm font-semibold">
              <CatalogIcon name={product.icon} className="h-6 w-6 sm:h-7 sm:w-7 shrink-0" />
              <span className="break-words">{product.productName}</span>
            </h4>
            <Button
              size="icon"
              variant="secondary"
              className="!h-[27.2px] !w-[27.2px] !min-h-0 sm:!h-8 sm:!w-8"
              aria-label={`Remover produto ${product.productName}`}
              onClick={() =>
                onChange(value.filter((entry) => entry.productId !== product.productId))
              }
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,0.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)] items-center gap-2 border-b border-border px-2.5 py-1.5 text-[12px] sm:px-3 sm:py-1 text-muted-foreground sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)]">
            <span>Item</span>
            <span className="text-center">Limite</span>
            <span className="w-full max-w-[102.4px] justify-self-end text-center sm:w-[80%]">
              Vlr. Referência
            </span>
            <span className="text-center">Total</span>
          </div>
          {product.items.map((item) => (
            <div
              key={item.itemId}
              className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,0.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)] items-center gap-2 border-b border-border px-2.5 py-1.5 text-xs sm:px-3 sm:py-1 sm:text-sm sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.6fr)_minmax(0,0.9fr)_minmax(0,0.8fr)]"
            >
              <span className="flex min-w-0 items-center gap-2 break-words">
                <CatalogIcon name={item.icon} className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                {item.itemName}
              </span>
              <NumberInput
                className="min-w-0 !w-full sm:!w-[77%] !min-h-0 !h-[27.2px] sm:!h-8 !py-0.5 justify-self-center px-1 !text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                min={0}
                max={item.kind === "TENANT_LICENSE" ? 1 : undefined}
                step={1}
                aria-label={`Quantidade de ${item.itemName} em ${product.productName}`}
                value={item.quantity}
                onChange={(event) =>
                  changeItem(product.productId, item.itemId, {
                    quantity: Number(event.target.value),
                  })
                }
              />
              <Input
                className="min-w-0 !w-full sm:!w-[80%] !max-w-[102.4px] !min-h-0 !h-[27.2px] sm:!h-8 !py-0.5 justify-self-end px-1 text-right"
                inputMode="decimal"
                aria-label={`Valor de referência de ${item.itemName} em ${product.productName}`}
                value={formatPlatformMoneyInput(item.referencePriceCents)}
                onChange={(event) =>
                  changeItem(product.productId, item.itemId, {
                    referencePriceCents: parsePlatformMoneyToCents(event.target.value),
                  })
                }
              />
              <span className="break-words text-center text-sm font-semibold md:text-sm">
                {formatPlatformCurrency(item.quantity * item.referencePriceCents)}
              </span>
            </div>
          ))}
          <p className="bg-control px-2.5 py-1.5 text-right text-xs sm:px-3 sm:py-1 sm:text-sm font-normal">
            Total de {product.productName}:{" "}
            {formatPlatformCurrency(planCompositionTotal([product]))}
          </p>
        </section>
      ))}
      <Modal
        open={selecting}
        onClose={() => setSelecting(false)}
        title="Selecionar produtos"
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setPendingProducts([]);
                setSelecting(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              onClick={commitProducts}
              disabled={!pendingProducts.length && !removedProducts.length}
            >
              Adicionar selecionados
            </Button>
          </>
        }
      >
        <SearchInput value={query} onChange={setQuery} placeholder="Buscar produto..." />
        <div className="mt-3 overflow-hidden rounded-xl border border-border">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-3 border-b border-border bg-control px-3 py-2 text-xs">
            <span>Produto</span>
            <span className="hidden sm:block">Descrição</span>
            <span aria-hidden="true" />
          </div>
          {selectable.map((product) => {
            const selected =
              (value.some((entry) => entry.productId === product.id) &&
                !removedProducts.includes(product.id)) ||
              pendingProducts.some((entry) => entry.id === product.id);
            return (
              <div
                key={product.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] items-center gap-3 border-b border-border px-3 py-3"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CatalogIcon name={product.icon} className="h-8 w-8 shrink-0" />
                  <p className="break-words text-sm font-medium">{product.name}</p>
                </div>
                <p className="hidden break-words text-xs text-muted-foreground sm:block">
                  {product.description}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className={
                    selected
                      ? "!bg-emerald-50 !text-emerald-700 !border-emerald-200 disabled:!opacity-100"
                      : undefined
                  }
                  onClick={() => {
                    if (value.some((entry) => entry.productId === product.id)) {
                      setRemovedProducts((current) =>
                        current.includes(product.id)
                          ? current.filter((id) => id !== product.id)
                          : [...current, product.id],
                      );
                    } else {
                      setPendingProducts((current) =>
                        selected
                          ? current.filter((entry) => entry.id !== product.id)
                          : [...current, product],
                      );
                    }
                  }}
                >
                  {selected ? "Adicionado" : "Selecionar"}
                </Button>
              </div>
            );
          })}
          {!selectable.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum produto ativo encontrado.
            </p>
          )}
        </div>
      </Modal>
    </section>
  );
}
