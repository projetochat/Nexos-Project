// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Button } from "./ui-kit";
vi.mock("@/lib/required-fields", () => ({ showRequiredFieldsToast: vi.fn() }));
import { showRequiredFieldsToast } from "@/lib/required-fields";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
});
async function setup(noValidate = false, customClick = false) {
  const saved = vi.fn(),
    click = vi.fn(),
    host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <>
        <form
          id="test-save"
          noValidate={noValidate}
          onSubmit={(e) => {
            e.preventDefault();
            saved();
          }}
        >
          <label>
            Nome *<input name="name" required />
          </label>
          <label>
            Cliente *
            <select name="client" required defaultValue="">
              <option value="">Selecione</option>
              <option value="a">Cliente A</option>
            </select>
          </label>
          <label>
            Desabilitado
            <input required disabled />
          </label>
          <label>
            Opcional
            <input />
          </label>
        </form>
        <Button
          type="submit"
          form="test-save"
          onClick={
            customClick
              ? (e) => {
                  e.preventDefault();
                  click();
                }
              : undefined
          }
        >
          Salvar
        </Button>
      </>,
    ),
  );
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  return {
    host,
    saved,
    click,
    save: host.querySelector("button")!,
    name: host.querySelector<HTMLInputElement>('input[name="name"]')!,
    client: host.querySelector<HTMLSelectElement>("select")!,
  };
}
it("lists all missing native fields from the associated form, skipping disabled and optional", async () => {
  const f = await setup();
  await React.act(() => f.save.click());
  expect(f.saved).not.toHaveBeenCalled();
  expect(showRequiredFieldsToast).toHaveBeenCalledWith(["Nome", "Cliente"]);
  expect(document.activeElement).toBe(f.name);
  expect(f.name.dataset.nativeRequiredInvalid).toBe("true");
  expect(f.client.dataset.nativeRequiredInvalid).toBe("true");
  await React.act(() => {
    f.name.value = "Teste";
    f.name.dispatchEvent(new Event("input", { bubbles: true }));
    f.client.value = "a";
    f.client.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(f.name.dataset.nativeRequiredInvalid).toBeUndefined();
  expect(f.client.dataset.nativeRequiredInvalid).toBeUndefined();
  await React.act(() => f.save.click());
  expect(f.saved).toHaveBeenCalledOnce();
  expect(new FormData(f.name.form!).get("name")).toBe("Teste");
});
it("preserves noValidate custom aggregate submitters", async () => {
  const f = await setup(true);
  await React.act(() => f.save.click());
  expect(showRequiredFieldsToast).not.toHaveBeenCalled();
  expect(f.saved).toHaveBeenCalledOnce();
});
it("does not preempt existing click-based custom summaries", async () => {
  const f = await setup(false, true);
  await React.act(() => f.save.click());
  expect(showRequiredFieldsToast).not.toHaveBeenCalled();
  expect(f.click).toHaveBeenCalledOnce();
});

it("preserves the explicit authentication validation exception", async () => {
  const f = await setup();
  f.name.form!.setAttribute("data-native-validation-only", "");
  await React.act(() => f.save.click());
  expect(showRequiredFieldsToast).not.toHaveBeenCalled();
  expect(f.saved).not.toHaveBeenCalled();
});
it("includes a typed but unselected required customer in the missing selection summary", async () => {
  const f = await setup();
  f.name.value = "Texto sem seleção";
  f.name.setAttribute("data-required-selection-invalid", "true");
  await React.act(() => f.save.click());
  expect(showRequiredFieldsToast).toHaveBeenCalledWith(["Nome", "Cliente"]);
});
it("also aggregates an implicit native submit button without a type attribute", async () => {
  const f = await setup();
  f.save.removeAttribute("type");
  await React.act(() => f.save.click());
  expect(showRequiredFieldsToast).toHaveBeenCalledWith(["Nome", "Cliente"]);
  expect(f.saved).not.toHaveBeenCalled();
});
