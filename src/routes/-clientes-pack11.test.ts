import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const typedInputs = readFileSync(
  new URL("../components/trixus-library/typed-inputs.tsx", import.meta.url),
  "utf8",
);

const source = readFileSync(new URL("./clientes.tsx", import.meta.url), "utf8");

describe("Clientes do módulo Chamados — PACK 11", () => {
  it("usa o catálogo CRM existente e não redireciona para Contatos", () => {
    expectSourceContains(source, "crmApi.listCustomers");
    expectSourceContains(source, "crmApi.createCustomer");
    expectSourceContains(source, "crmApi.updateCustomer");
    expectSourceContains(source, "crmApi.deleteCustomer");
    expectSourceContains(source, 'redirect({ to: "/contatos" })', false);
  });

  it("entrega filtros, lista, cards, paginação e as quatro ações", () => {
    expectSourceContains(source, "Buscar por nome, CNPJ, CPF ou responsável...");
    expectSourceContains(source, 'type ViewMode = "list" | "cards"');
    expectSourceContains(source, "Tipo de pessoa");
    expectSourceContains(source, "Situação");
    expectSourceContains(source, 'label="Ver"');
    expectSourceContains(source, 'label="Duplicar"');
    expectSourceContains(source, 'label="Editar"');
    expectSourceContains(source, 'label="Excluir"');
    expectSourceContains(source, '<RecordCardFooter className="mx-4 border-t border-border py-2">');
    expectSourceContains(source, "data-customers-list-footer");
    expectSourceContains(source, '<DataTableHead className="bg-surface-2">');
    expectSourceContains(source, "<GridPaginationFooter {...props}");
    const footer = readFileSync(
      new URL("../components/grid-pagination-footer.tsx", import.meta.url),
      "utf8",
    );
    expectSourceContains(footer, "Mostrando");
    expectSourceContains(footer, "{visible}");
    expectSourceContains(footer, "{total}");
    expectSourceContains(footer, "!h-6 !min-h-6 !w-full");
    expect(footer.match(/className="!h-7 !min-h-7 !w-7 !p-0"/g)).toHaveLength(2);
    expectSourceContains(source, "formatPhoneForDisplay(customer.telefone)");
    expectSourceContains(source, "formatCustomerRegistrationDate(customer.createdAt)");
  });

  it("usa no novo cliente o mesmo botão compacto da Platform", () => {
    expectSourceContains(
      source,
      '<Button variant="primary" size="sm" onClick={() => setCreating(true)}>',
    );
    expectSourceContains(source, '<Plus className="h-3.5 w-3.5" /> Novo cliente');
  });

  it("remove a ordenação e preserva a alternância de visualização", () => {
    expectSourceContains(source, "ArrowDownWideNarrow", false);
    expectSourceContains(source, 'aria-label="Ordenar clientes"', false);
    expectSourceContains(source, '<PresentationToggleButton mode="cards"');
    expectSourceContains(source, '<PresentationToggleButton mode="list"');
    expectSourceContains(source, 'variant={viewMode === "cards" ? "primary" : "secondary"}');
    expectSourceContains(source, 'variant={viewMode === "list" ? "primary" : "secondary"}');
    expectSourceContains(source, 'aria-label="Visualizar clientes em cards"');
    expectSourceContains(source, 'aria-label="Visualizar clientes em lista"');
    expectSourceContains(source, 'title="Cards"');
    expectSourceContains(source, 'title="Lista"');
    expectSourceContains(source, "Grid2X2", false);
    expectSourceContains(source, "⇅", false);
  });

  it("compacta e-mail e cidade na mesma linha dos cards", () => {
    expectSourceContains(
      source,
      'className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground"',
    );
    expectSourceContains(source, 'className="flex min-w-0 items-center gap-2"');
    expectSourceContains(source, 'className="flex shrink-0 items-center gap-1"');
  });

  it("usa toggle de situação no início do formulário de departamento", () => {
    const formStart = source.indexOf("function DepartmentFormModal(");
    const viewStart = source.indexOf("function RelationshipSection(", formStart);
    const departmentForm = source.slice(formStart, viewStart);

    expectSourceContains(departmentForm, 'id="customer-department-active"');
    expectSourceContains(departmentForm, "checked={active}");
    expectSourceContains(departmentForm, "onCheckedChange={setActive}");
    expectSourceContains(departmentForm, '{active ? "Ativo" : "Inativo"}');
    expect(departmentForm.indexOf("<Switch")).toBeLessThan(
      departmentForm.indexOf('<Field label="Departamento *">'),
    );
    expectSourceContains(departmentForm, '<Field label="Situação">', false);
  });

  it("mostra a limpeza no padrão do dashboard apenas quando existe filtro", () => {
    expectSourceContains(
      source,
      "const hasFilters = Boolean(query.trim() || personType || status)",
    );
    expectSourceContains(source, "{hasFilters && (");
    expectSourceContains(source, 'variant="secondary"');
    expectSourceContains(source, "<ClearFiltersButton onClick={resetFilters} />");
    expectSourceContains(
      readFileSync(new URL("../components/clear-filters-button.tsx", import.meta.url), "utf8"),
      "Limpar filtros",
    );
    expectSourceContains(source, "RotateCcw", false);
  });

  it("mantém o cadastro responsivo com Geral, Filiais, Departamentos e Contatos", () => {
    expectSourceContains(source, '["general", "Geral"]');
    expectSourceContains(source, '["branches", "Filiais"]');
    expectSourceContains(source, '["departments", "Departamentos"]');
    expectSourceContains(source, '["contacts", "Contatos"]');
    expectSourceContains(source, "Adicionar endereço completo");
    expectSourceContains(source, 'import { Switch } from "@/components/ui/switch"');
    expectSourceContains(source, "checked={form.fullAddress}");
    expectSourceContains(
      source,
      'onCheckedChange={(fullAddress) => set("fullAddress", fullAddress)}',
    );
    expectSourceContains(source, 'aria-label="Adicionar endereço completo"');
    expectSourceContains(
      source,
      'onChange={(event) => set("fullAddress", event.target.checked)}',
      false,
    );
    expectSourceContains(source, "<CountryCodeSelect");
    expectSourceContains(source, "embedded");
    expectSourceContains(source, "<PhoneInput");
    expectSourceContains(typedInputs, 'type="tel"');
    expectSourceContains(source, 'inputMode="tel"');
    expectSourceContains(
      source,
      "className={`customer-experiment-phone flex h-9 overflow-hidden rounded-md border bg-transparent transition-colors ${errors.phone",
    );
    expectSourceContains(
      source,
      'placeholder={form.countryCode === "55" ? "(00) 00000-0000" : undefined}',
    );
    expectSourceContains(source, 'placeholder="email@exemplo.com"');
    expectSourceContains(source, '"contents lg:block lg:col-span-2"');
    expectSourceContains(source, "https://viacep.com.br/ws/");
    expectSourceContains(source, 'aria-label="Buscar CEP"');
    expectSourceContains(source, "Visualizar Cliente");
    expectSourceContains(source, "ticketApi.listCustomerPortalUsers");
    expectSourceContains(source, "crmApi.createCustomerBranch");
    expectSourceContains(source, "crmApi.updateCustomerBranch");
    expectSourceContains(source, "deleteCustomerBranch");
    expectSourceContains(source, "crmApi.createCustomerDepartment");
    expectSourceContains(source, "crmApi.updateCustomerDepartment");
    expectSourceContains(source, "deleteCustomerDepartment");
    const departmentsStart = source.indexOf("function DepartmentsTab(");
    const relationshipStart = source.indexOf("function RelationshipSection(", departmentsStart);
    const departmentsTab = source.slice(departmentsStart, relationshipStart);
    expectSourceContains(departmentsTab, "Gestor", false);
    expectSourceContains(departmentsTab, "managerContactId", false);
    expectSourceContains(source, 'className="sm:max-w-[45rem]"');
    expectSourceContains(source, 'className="sm:max-w-4xl"', false);
  });

  it("mostra no cadastro a bolinha com a cor definida para cada situação", () => {
    expectSourceContains(source, "<InstanceFilterSelect");
    expectSourceContains(source, "options={STATUS_OPTIONS}");
    expectSourceContains(source, "showAllOption={false}");
    expectSourceContains(source, 'color: "var(--color-success)"');
    expectSourceContains(source, 'color: "var(--color-info)"');
    expectSourceContains(source, 'color: "var(--color-warning)"');
    expectSourceContains(source, 'color: "var(--color-destructive)"');
    expectSourceContains(source, '{ value: "PROSPECT", label: "Prospect"');
  });

  it("torna razão social, responsável e e-mail opcionais somente para Prospect", () => {
    expectSourceContains(source, 'const isProspect = form.status === "PROSPECT";');
    expectSourceContains(
      source,
      '!isProspect && form.personType === "LEGAL" && !form.legalName.trim()',
    );
    expectSourceContains(
      source,
      '!isProspect && form.personType === "LEGAL" && !form.responsibleContactName.trim()',
    );
    expectSourceContains(source, "!isProspect && !form.email.trim()");
    expectSourceContains(source, '`Razão Social${isProspect ? "" : " *"}`');
    expectSourceContains(source, '`Responsável${isProspect ? "" : " *"}`');
  });

  it("usa busca centralizada de cidade nas filiais e deriva a UF sem lista fixa", () => {
    const branchForm = source.slice(
      source.indexOf("function BranchFormModal("),
      source.indexOf("function DepartmentsTab("),
    );
    expectSourceContains(branchForm, "<CityAutocomplete");
    expectSourceContains(branchForm, "onCitySelect={(selectedCity) =>");
    expectSourceContains(branchForm, "initialDivision={state}");
    expectSourceContains(branchForm, 'Cidade <span className="text-destructive">*</span>');
    expectSourceContains(branchForm, "const missingCity = !city.trim() || !state.trim()");
    expectSourceContains(branchForm, "showRequiredFieldsToast(pendingFields)");
    expectSourceContains(branchForm, "city: city.trim() || null", false);
    expectSourceContains(branchForm, "STATES.map", false);
  });

  it("usa toggle S/N com título acima e preenche o número automaticamente", () => {
    expectSourceContains(
      source,
      "const setAddressWithoutNumber = (addressWithoutNumber: boolean) =>",
    );
    expectSourceContains(source, 'addressNumber: addressWithoutNumber\n        ? "SN"');
    expectSourceContains(
      source,
      'className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2"',
    );
    expectSourceContains(
      source,
      'className="relative top-2 mb-1.5 block text-center text-xs font-medium text-muted-foreground"',
    );
    expectSourceContains(source, 'className="flex min-h-10 items-center justify-center"');
    expectSourceContains(source, "onCheckedChange={setAddressWithoutNumber}");
    expectSourceContains(source, 'aria-label="Endereço sem número"');
    expectSourceContains(
      source,
      "sm:grid-cols-[minmax(8.5rem,0.6fr)_minmax(0,2.1fr)_minmax(8rem,0.3fr)]",
    );
    expectSourceContains(source, 'className="grid gap-3 sm:grid-cols-2"');
    expectSourceContains(source, 'className="relative group/customer-lookup"');
    expectSourceContains(source, 'className={`pr-10 ${validationBorder("zipCode")}`}');
    expectSourceContains(source, 'className="absolute inset-y-0 right-0 flex w-10');
    expectSourceContains(
      source,
      'addressNumber: customer.addressWithoutNumber ? "SN" : (customer.addressNumber ?? "")',
    );
    expectSourceContains(source, 'onChange={(event) => set("addressWithoutNumber"', false);
  });

  it("remove em tempo real os erros de endereço e número depois do preenchimento", () => {
    expectSourceContains(source, 'nextErrors.addressNumber = "Informe o número."');
    expectSourceContains(source, "Informe o número ou marque S/N.", false);
    expectSourceContains(source, 'satisfiedErrors.add("address")');
    expectSourceContains(source, 'satisfiedErrors.add("addressNumber")');
    expectSourceContains(source, "keysToClear.forEach((key) => delete next[key])");
  });

  it("bloqueia o salvamento quando faltam campos obrigatórios do cliente e do endereço completo", () => {
    expectSourceContains(source, 'nextErrors.legalName = "Informe a razão social."');
    expectSourceContains(source, 'nextErrors.responsibleContactName = "Informe o responsável."');
    expectSourceContains(source, 'nextErrors.phone = "Informe o telefone."');
    expectSourceContains(source, 'nextErrors.email = "Informe o e-mail."');
    expectSourceContains(source, 'nextErrors.zipCode = "Informe um CEP válido."');
    expectSourceContains(source, 'nextErrors.neighborhood = "Informe o bairro."');
    expectSourceContains(source, '<Field label="Bairro *">');
    expectSourceContains(source, '<Field label="Código Postal (CEP) *">');
    expectSourceContains(source, "nextErrors.state", false);
  });

  it("indica campos obrigatórios com borda vermelha sem mensagens abaixo", () => {
    expectSourceContains(
      source,
      "const validationBorder = (key: string) => requiredFieldClassName(Boolean(errors[key]))",
    );
    expectSourceContains(source, "aria-invalid={Boolean(errors.name)}");
    expectSourceContains(source, "aria-invalid={Boolean(errors.email)}");
    expectSourceContains(source, "aria-invalid={Boolean(errors.zipCode)}");
    expectSourceContains(source, "aria-invalid={Boolean(errors.address)}");
    expectSourceContains(source, "aria-invalid={Boolean(errors.addressNumber)}");
    expectSourceContains(source, "aria-invalid={Boolean(errors.neighborhood)}");
    expectSourceContains(source, 'errorPresentation="border"');
    expectSourceContains(source, "error={errors.name}", false);
    expectSourceContains(source, "error={errors.neighborhood}", false);
  });

  it("lista no aviso todos os campos obrigatórios pendentes alinhados à esquerda", () => {
    expectSourceContains(source, "const REQUIRED_CUSTOMER_FIELDS");
    expectSourceContains(source, 'setErrors(nextErrors);\n      setTab("general");');
    expectSourceContains(source, "showRequiredFieldsToast(pendingFields)");
    expectSourceContains(
      source,
      "REQUIRED_CUSTOMER_FIELDS.filter(([key]) => nextErrors[key]).map(",
    );
    expectSourceContains(
      source,
      'import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields"',
    );
  });

  it("aplica a lista consolidada e a borda vermelha em todos os formulários de Clientes", () => {
    const contactStart = source.indexOf("function ContactFormModal(");
    const branchStart = source.indexOf("function BranchFormModal(", contactStart);
    const departmentStart = source.indexOf("function DepartmentFormModal(", branchStart);
    const relationshipStart = source.indexOf("function RelationshipSection(", departmentStart);
    const contactForm = source.slice(contactStart, branchStart);
    const branchForm = source.slice(branchStart, departmentStart);
    const departmentForm = source.slice(departmentStart, relationshipStart);

    expectSourceContains(contactForm, '...(!name.trim() ? ["Nome"] : [])');
    expectSourceContains(contactForm, '...(onlyDigits(phone).length < 10 ? ["WhatsApp"] : [])');
    expectSourceContains(contactForm, '["E-mail"] : [])');
    expectSourceContains(contactForm, "showRequiredFieldsToast(pendingFields)");
    expectSourceContains(contactForm, "aria-invalid={validationAttempted && !name.trim()}");
    expectSourceContains(
      contactForm,
      "aria-invalid={validationAttempted && onlyDigits(phone).length < 10}",
    );
    expectSourceContains(contactForm, "validationAttempted && (!email.trim()");

    expectSourceContains(branchForm, '...(missingName ? ["Nome da filial"] : [])');
    expectSourceContains(branchForm, '...(missingCity ? ["Cidade"] : [])');
    expectSourceContains(branchForm, "aria-invalid={nameMissing}");
    expectSourceContains(branchForm, "invalid={cityMissing}");

    expectSourceContains(departmentForm, 'showRequiredFieldsToast(["Departamento"])');
    expectSourceContains(departmentForm, "aria-invalid={nameMissing}");
    expectSourceContains(source, 'toast.error("Informe o nome do contato.")', false);
    expectSourceContains(source, 'toast.error("Informe o nome da filial.")', false);
    expectSourceContains(source, 'toast.error("Informe o nome do departamento.")', false);
  });

  it("mantém CPF e CNPJ opcionais e apresenta o CEP com máscara", () => {
    expectSourceContains(source, '<Field label={company ? "CNPJ" : "CPF"} asLabel={false}>');
    expectSourceContains(source, 'nextErrors.document = form.personType === "LEGAL"', false);
    expectSourceContains(source, "value={maskZipCode(form.zipCode)}");
    expectSourceContains(source, 'zipCode: maskZipCode(customer.postalCode ?? "")');
  });

  it("mantém o rodapé independente dos cards em todos os tamanhos", () => {
    expectSourceContains(source, 'items.length > 0 && viewMode === "cards"');
    expectSourceContains(
      source,
      'className="mt-3 overflow-hidden rounded-xl border border-border"',
    );
  });

  it("permite criar, editar e convidar contatos do cliente", () => {
    expectSourceContains(source, "crmApi.createContact");
    expectSourceContains(source, "crmApi.updateContact");
    expectSourceContains(source, "inviteCustomerContact");
    expectSourceContains(source, "const saveLabel = registrationSaveLabel(isEditing)");
    expectSourceContains(source, "{saving ? savingLabel : saveLabel}");
    expectSourceContains(source, "Desativando…");
    expectSourceContains(source, "Reativando…");
    expectSourceContains(
      readFileSync(new URL("../lib/registration-button.ts", import.meta.url), "utf8"),
      "Salvar alterações",
    );
    expectSourceContains(source, "save(!isEditing && active)");
    expectSourceContains(source, 'className="justify-self-start"');
    expectSourceContains(source, 'value: "COLLABORATOR"');
    expectSourceContains(source, 'value: "MANAGER"');
    expectSourceContains(source, 'value: "FULL_ACCESS"');
    expectSourceContains(source, 'label="WhatsApp *"');
    expectSourceContains(source, 'label="Filial"');
    expectSourceContains(source, 'label="Departamento"');
    expectSourceContains(source, "const resendInvite = async (contact: ApiContact) =>");
    expectSourceContains(source, "await ticketApi.inviteCustomerContact(contact.id)");
    expectSourceContains(source, "Convite reenviado.");
    expectSourceContains(source, 'user.accessStatus !== "ACTIVE"');
    expectSourceContains(source, "label={`Reenviar convite para ${contact.nome}`}");
    expectSourceContains(source, "icon={<SendHorizontal />}");
    expectSourceContains(
      readFileSync(
        new URL("../components/trixus-library/record-action.tsx", import.meta.url),
        "utf8",
      ),
      'success ? "action-hover-success" : hover',
    );
    expectSourceContains(source, "success");
    expectSourceContains(source, "RefreshCw", false);
    expectSourceContains(source, "disabled={resendingContactId !== null}");
    expectSourceContains(source, "linkExistingToCustomer: true");
    expectSourceContains(source, 'saved.lifecycle === "linked"');
    expectSourceContains(source, "Contato existente vinculado e acesso processado.");
  });

  it("confirma explicitamente antes de transferir um contato entre clientes", () => {
    const formStart = source.indexOf("function ContactFormModal(");
    const branchesStart = source.indexOf("function BranchesTab(", formStart);
    const contactForm = source.slice(formStart, branchesStart);

    expectSourceContains(source, 'error.code !== "CONTACT_CUSTOMER_TRANSFER_REQUIRED"');
    expectSourceContains(contactForm, 'title="Transferir contato?"');
    expectSourceContains(contactForm, 'confirmLabel="Transferir contato"');
    expectSourceContains(contactForm, 'cancelLabel="Cancelar"');
    expectSourceContains(contactForm, 'pendingLabel="Transferindo…"');
    expectSourceContains(contactForm, "confirmCustomerTransfer: Boolean(transfer)");
    expectSourceContains(contactForm, "expectedCustomerId: transfer?.expectedCustomerId");
    expectSourceContains(
      contactForm,
      "expectedCustomerId: pendingTransfer.details.currentCustomer.id",
    );
    const createStart = contactForm.indexOf("const createContact = async");
    const saveStart = contactForm.indexOf("const save = async", createStart);
    const createFlow = contactForm.slice(createStart, saveStart);
    expect(createFlow.indexOf("await crmApi.createContact")).toBeLessThan(
      createFlow.indexOf("await completeSave"),
    );
  });

  it("repete o padrão de WhatsApp e e-mail da tela Contatos no modal do cliente", () => {
    const formStart = source.indexOf("function ContactFormModal(");
    const branchesStart = source.indexOf("function BranchesTab(", formStart);
    const contactForm = source.slice(formStart, branchesStart);

    expectSourceContains(contactForm, 'const [countryCode, setCountryCode] = React.useState("55")');
    expectSourceContains(contactForm, 'splitPhoneByCountry(initial?.telefone ?? "")');
    expectSourceContains(contactForm, "phone: formatPhoneForSubmit(phone, countryCode)");
    expectSourceContains(
      contactForm,
      "className={`flex h-9 overflow-hidden rounded-md border bg-transparent transition-colors ${",
    );
    expectSourceContains(contactForm, "<CountryCodeSelect");
    expectSourceContains(contactForm, "<PhoneInput");
    expectSourceContains(typedInputs, 'type="tel"');
    expectSourceContains(contactForm, 'inputMode="tel"');
    expectSourceContains(contactForm, 'placeholder="email@exemplo.com"');
  });

  it("mostra filial abaixo do nome e perfil de acesso abaixo do login", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const legacyContactsStart = source.indexOf("function LegacyContactsTab(", contactsStart);
    const portalUsers = source.slice(contactsStart, legacyContactsStart);

    expectSourceContains(portalUsers, '<Building2 className="h-3 w-3 shrink-0" />');
    expectSourceContains(portalUsers, "user.branch?.name");
    expectSourceContains(portalUsers, '<ShieldCheck className="h-3 w-3 shrink-0" />');
    expectSourceContains(portalUsers, "customerAccessProfileLabel(user.accessProfile)");
    expect(portalUsers.indexOf("user.branch?.name")).toBeLessThan(
      portalUsers.indexOf("{user.login}"),
    );
    expect(portalUsers.indexOf("{user.login}")).toBeLessThan(
      portalUsers.indexOf("customerAccessProfileLabel(user.accessProfile)"),
    );
  });

  it("amplia somente o modal de contato do cliente em vinte por cento", () => {
    const formStart = source.indexOf("function ContactFormModal(");
    const branchesStart = source.indexOf("function BranchesTab(", formStart);
    const contactForm = source.slice(formStart, branchesStart);

    expectSourceContains(contactForm, 'size="md"');
    expectSourceContains(contactForm, 'className="sm:max-w-[33.6rem]"');
  });

  it("usa o toggle global no início dos formulários de contato e filial", () => {
    const contactStart = source.indexOf("function ContactFormModal(");
    const branchesStart = source.indexOf("function BranchesTab(", contactStart);
    const contactForm = source.slice(contactStart, branchesStart);
    expectSourceContains(contactForm, 'id="customer-contact-active"');
    expectSourceContains(contactForm, "checked={active}");
    expectSourceContains(contactForm, "onCheckedChange={setActive}");
    expectSourceContains(contactForm, "active,");
    expectSourceContains(
      contactForm,
      '<p className="text-xs text-muted-foreground">Situação</p>',
      false,
    );

    const branchStart = source.indexOf("function BranchFormModal(");
    const departmentsStart = source.indexOf("function DepartmentsTab(", branchStart);
    const branchForm = source.slice(branchStart, departmentsStart);
    expectSourceContains(branchForm, 'id="customer-branch-active"');
    expectSourceContains(branchForm, 'checked={status === "ACTIVE"}');
    expectSourceContains(branchForm, 'setStatus(checked ? "ACTIVE" : "INACTIVE")');
    expect(branchForm.indexOf("<Switch")).toBeLessThan(
      branchForm.indexOf('<Field label="Nome da filial *">'),
    );
    expectSourceContains(branchForm, '<Field label="Situação">', false);
  });

  it("reflete a situação global do contato na listagem do cliente", () => {
    expectSourceContains(source, 'tone={contact.active === false ? "destructive" : "success"}');
    expectSourceContains(source, '{contact.active === false ? "Inativo" : "Ativo"}');
  });

  it("redistribui nome e departamento e reduz a coluna de situação dos contatos", () => {
    expectSourceContains(
      source,
      "grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_5.5rem_10rem] gap-x-3",
    );
    expectSourceContains(
      source,
      "lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_5.5rem_10rem] lg:items-center lg:gap-x-3",
    );
  });

  it("padroniza a tipografia dos cabeçalhos de filiais, departamentos e contatos", () => {
    expect(source.match(/text-xs uppercase tracking-widest text-muted-foreground/g)).toHaveLength(
      4,
    );
    expect(
      source.match(/bg-surface-1 px-3 py-2 text-xs font-semibold text-muted-foreground/g),
    ).toBeNull();
  });

  it("apresenta a orientação do convite depois dos últimos campos do contato", () => {
    const formStart = source.indexOf("function ContactFormModal(");
    const branchesStart = source.indexOf("function BranchesTab(", formStart);
    const contactForm = source.slice(formStart, branchesStart);
    const departmentField = contactForm.indexOf('<Field label="Departamento">');
    const invitationHint = contactForm.indexOf(
      "O convite permite ao contato ativar o acesso ao portal do cliente.",
    );

    expect(invitationHint).toBeGreaterThan(departmentField);
    expectSourceContains(contactForm, 'className="text-xs text-muted-foreground sm:col-span-2"');
  });

  it("duplica contatos pelo modal e desvincula sem excluir o cadastro global", () => {
    expectSourceContains(source, "label={`Duplicar contato ${contact.nome}`}");
    expectSourceContains(source, 'mode: "duplicate"');
    expectSourceContains(source, 'forceCreate={formState?.mode === "duplicate"}');
    expectSourceContains(source, "const isEditing = Boolean(initial) && !forceCreate");
    expectSourceContains(source, 'title="Remover contato?"');
    expectSourceContains(source, 'confirmLabel="Remover"');
    expectSourceContains(source, ".updateContact(unlinking.id, { customerId: null })");
    expectSourceContains(source, "crmApi.deleteContact(", false);
    expectSourceContains(
      readFileSync(
        new URL("../components/trixus-library/record-action.tsx", import.meta.url),
        "utf8",
      ),
      "hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive",
    );
  });

  it("destaca entre aspas o registro nas confirmações destrutivas relacionadas", () => {
    expectSourceContains(source, 'title="Excluir cliente?"');
    expectSourceContains(source, 'title="Excluir filial?"');
    expectSourceContains(source, 'title="Excluir departamento?"');
    expectSourceContains(source, "Deseja realmente excluir o cliente");
    expectSourceContains(source, "Deseja realmente excluir a filial");
    expectSourceContains(source, "Deseja realmente excluir o departamento");
    expectSourceContains(source, "Os contatos vinculados serão preservados sem empresa.");
    expectSourceContains(source, '{`"${deleting?.nome ?? "selecionado"}"`}');
    expectSourceContains(source, "será excluída.", false);
    expectSourceContains(source, "será excluído.", false);
    expect(
      source.match(/className="font-semibold text-foreground"/g)?.length,
    ).toBeGreaterThanOrEqual(6);
    expectSourceContains(source, '{`"${unlinking?.nome ?? "selecionado"}"`}');
    expectSourceContains(source, '{`"${deleting?.name ?? "selecionada"}"`}');
    expectSourceContains(source, '{`"${deleting?.name ?? "selecionado"}"`}');
  });

  it("mostra o perfil abaixo do nome e reserva espaço para as ações dos contatos", () => {
    expectSourceContains(source, "lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_5.5rem_10rem]");
    expectSourceContains(source, "customerAccessProfileLabel(contact.customerAccessProfile)");
    expectSourceContains(source, "<span>Perfil</span>", false);
    expectSourceContains(source, "<span>WhatsApp</span>", false);
    expectSourceContains(source, "<span>Departamento</span>");
    expectSourceContains(source, "<span>Departamento · Filial</span>", false);
    expect(source.match(/<span className="text-center">Ações<\/span>/g)).toHaveLength(4);
    expect(source.match(/className="flex justify-center gap-1"/g)).toHaveLength(4);
    expectSourceContains(source, '<ShieldCheck className="h-3 w-3 shrink-0" />');
    expectSourceContains(source, '<Phone className="h-3 w-3 shrink-0" />');
    expectSourceContains(source, '<Mail className="h-3 w-3 shrink-0" />');
    expectSourceContains(source, '{contact.email ?? "Sem e-mail"}');
  });

  it("separa contatos comuns dos usuários do portal e aceita cadastro novo sem e-mail", () => {
    expectSourceContains(source, 'queryKey: ["tickets", "customer-portal-users", initial?.id]');
    expectSourceContains(source, "ticketApi.listCustomerPortalUsers(initial!.id)");
    expectSourceContains(source, 'title="Vincular contato ao portal"');
    expectSourceContains(source, 'placeholder="Pesquisar contato..."');
    expectSourceContains(source, "<ContactRegistryFormModal");
    expectSourceContains(source, "defaultCustomerId={customer?.id}");
    expectSourceContains(source, "lockCustomer");
    expectSourceContains(source, "const created = await crmApi.createContact");
    expectSourceContains(source, "login.trim() || data.email?.trim().toLocaleLowerCase");
    expectSourceContains(source, "choose(created)");
    expectSourceContains(source, "const invitation = await link(");
    expectSourceContains(source, "Contato cadastrado, vinculado e convidado para o portal.");
    expectSourceContains(source, "revokeCustomerPortalUser");
    expectSourceContains(
      source,
      "O contato continuará vinculado ao cliente, mas não poderá mais acessar o portal.",
    );
  });

  it("configura perfil, Filial e Departamento no acesso ao portal", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const legacyContactsStart = source.indexOf("function LegacyContactsTab(", contactsStart);
    const contactsTab = source.slice(contactsStart, legacyContactsStart);

    expectSourceContains(contactsTab, '<Field label="Perfil de acesso *">');
    expect(contactsTab.match(/<Field label="Filial \*">/g)).toHaveLength(2);
    expectSourceContains(contactsTab, "Filial de lotação", false);
    expectSourceContains(contactsTab, 'profile !== "FULL_ACCESS"');
    expectSourceContains(contactsTab, 'editProfile !== "FULL_ACCESS"');
    expectSourceContains(contactsTab, "showRequiredFieldsToast(pendingFields)");
    expectSourceContains(contactsTab, '...(!branchId ? ["Filial"] : [])');
    expectSourceContains(
      contactsTab,
      '...(profile !== "FULL_ACCESS" && !departmentId ? ["Departamento"] : [])',
    );
    expectSourceContains(contactsTab, '...(!editBranchId ? ["Filial"] : [])');
    expectSourceContains(
      contactsTab,
      '...(editProfile !== "FULL_ACCESS" && !editDepartmentId ? ["Departamento"] : [])',
    );
    expectSourceContains(source, "function PortalLoginField(");
    expect(source.match(/<InfoTooltip label="Login">/g)).toHaveLength(1);
    expectSourceContains(contactsTab, 'id="customer-portal-login"');
    expectSourceContains(contactsTab, 'id="customer-portal-edit-login"');
    expect(contactsTab.match(/<PortalLoginField/g)).toHaveLength(2);
    expectSourceContains(
      contactsTab,
      "Use o e-mail cadastrado no contato ou um login como nome.sobrenome.",
      false,
    );
    expectSourceContains(
      contactsTab,
      "mt-1.5 flex items-start gap-1.5 text-xs leading-4 text-muted-foreground",
      false,
    );
    expectSourceContains(contactsTab, "border border-blue-200 bg-blue-50", false);
    expectSourceContains(source, "O e-mail é sugerido automaticamente.");
    expect(source).toMatch(/Você pode substituí-lo por um login como\s+nome\.sobrenome\./);
    expectSourceContains(contactsTab, "accessProfile: editProfile");
    expectSourceContains(contactsTab, "active: editActive");
    expectSourceContains(contactsTab, "customerBranchId: editBranchId");
    expectSourceContains(
      contactsTab,
      'customerDepartmentId: editProfile === "FULL_ACCESS" ? null : editDepartmentId',
    );
    expectSourceContains(contactsTab, ".inviteCustomerContact(user.contact.id, customer.id)");
    const linkLogin = contactsTab.indexOf('id="customer-portal-login"');
    const linkBranch = contactsTab.indexOf('<Field label="Filial *">', linkLogin);
    const linkProfile = contactsTab.indexOf('<Field label="Perfil de acesso *">', linkBranch);
    const linkDepartment = contactsTab.indexOf('<Field label="Departamento *">', linkProfile);
    expect(linkLogin).toBeLessThan(linkBranch);
    expect(linkBranch).toBeLessThan(linkProfile);
    expect(linkProfile).toBeLessThan(linkDepartment);

    const editModal = contactsTab.indexOf('title="Editar acesso ao portal"');
    const editLogin = contactsTab.indexOf('id="customer-portal-edit-login"', editModal);
    const editBranch = contactsTab.indexOf('<Field label="Filial *">', editLogin);
    const editProfile = contactsTab.indexOf('<Field label="Perfil de acesso *">', editBranch);
    const editDepartment = contactsTab.indexOf('<Field label="Departamento *">', editProfile);
    expect(editLogin).toBeLessThan(editBranch);
    expect(editBranch).toBeLessThan(editProfile);
    expect(editProfile).toBeLessThan(editDepartment);
    const editToggle = contactsTab.indexOf('id="customer-portal-access-active"', editModal);
    const editContact = contactsTab.indexOf('aria-label="Contato vinculado"', editModal);
    expect(editToggle).toBeGreaterThan(editModal);
    expect(editToggle).toBeLessThan(editContact);
    expectSourceContains(contactsTab, 'setEditActive(user.accessStatus !== "DISABLED")');
    expectSourceContains(contactsTab, 'value === "PENDING") return { label: "Link enviado"');
    expectSourceContains(contactsTab, 'value === "EXPIRED") return { label: "Link expirado"');
    expectSourceContains(contactsTab, "lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_8rem_10rem]");
    expectSourceContains(contactsTab, 'className="whitespace-nowrap"');
    expectSourceContains(contactsTab, "activeBranches.length === 1");
    expectSourceContains(contactsTab, "activeDepartments.length === 1");
    expectSourceContains(
      contactsTab,
      'setBranchId(activeBranches.length === 1 ? activeBranches[0].id : "")',
    );
    expectSourceContains(
      contactsTab,
      'setDepartmentId(activeDepartments.length === 1 ? activeDepartments[0].id : "")',
    );
    expectSourceContains(contactsTab, 'toast.success("Acesso ao portal desativado.")');
    expectSourceContains(contactsTab, 'toast.success("Acesso ativado e credenciais reenviadas.")');
    expectSourceContains(
      contactsTab,
      'toast.success("Acesso removido e aviso encaminhado pelo WhatsApp.")',
    );
    expectSourceContains(
      contactsTab,
      '"Acesso removido, mas não foi possível encaminhar o aviso pelo WhatsApp."',
    );
  });

  it("destaca em vermelho os campos obrigatórios inválidos nos dois modais do portal", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const legacyContactsStart = source.indexOf("function LegacyContactsTab(", contactsStart);
    const contactsTab = source.slice(contactsStart, legacyContactsStart);

    expectSourceContains(contactsTab, "setLinkValidationVisible(true)");
    expectSourceContains(contactsTab, "setEditValidationVisible(true)");
    expectSourceContains(contactsTab, "invalid={linkValidationVisible && !selected}");
    expectSourceContains(contactsTab, "invalid={linkValidationVisible && login.trim().length < 3}");
    expectSourceContains(contactsTab, "aria-invalid={linkValidationVisible && !branchId}");
    expectSourceContains(contactsTab, "aria-invalid={linkValidationVisible && !profile}");
    expectSourceContains(contactsTab, "aria-invalid={linkValidationVisible && !departmentId}");
    expectSourceContains(
      contactsTab,
      "invalid={editValidationVisible && editLogin.trim().length < 3}",
    );
    expectSourceContains(contactsTab, "aria-invalid={editValidationVisible && !editBranchId}");
    expectSourceContains(contactsTab, "aria-invalid={editValidationVisible && !editProfile}");
    expectSourceContains(contactsTab, "aria-invalid={editValidationVisible && !editDepartmentId}");
    expectSourceContains(contactsTab, "disabled={saving}");
    expectSourceContains(contactsTab, "disabled={updatingLogin}");
    expectSourceContains(contactsTab, "disabled={saving || !selected}", false);
    expectSourceContains(
      contactsTab,
      "disabled={updatingLogin || editLogin.trim().length < 3}",
      false,
    );
  });

  it("inicia um novo vínculo sem herdar perfil ou lotação legados do contato", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const chooseStart = source.indexOf("const choose = (contact: ApiContact) =>", contactsStart);
    const linkStart = source.indexOf("const link = async", chooseStart);
    const choose = source.slice(chooseStart, linkStart);

    expectSourceContains(choose, 'setProfile("COLLABORATOR")');
    expectSourceContains(
      choose,
      'setDepartmentId(activeDepartments.length === 1 ? activeDepartments[0].id : "")',
    );
    expectSourceContains(
      choose,
      'setBranchId(activeBranches.length === 1 ? activeBranches[0].id : "")',
    );
    expectSourceContains(choose, "contact.customerAccessProfile", false);
    expectSourceContains(choose, "contact.customerDepartmentId", false);
    expectSourceContains(choose, "contact.customerBranchId", false);
    expectSourceContains(
      choose,
      'setLogin(contact.email?.trim().toLocaleLowerCase("en-US") ?? "")',
    );
  });

  it("permite selecionar contato classificado em outro cliente para um acesso independente", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const legacyContactsStart = source.indexOf("function LegacyContactsTab(", contactsStart);
    const contactsTab = source.slice(contactsStart, legacyContactsStart);

    expectSourceContains(contactsTab, "belongsElsewhere", false);
    expectSourceContains(contactsTab, "Outro cliente", false);
    expectSourceContains(contactsTab, "disabled={alreadyLinked}");
    expectSourceContains(contactsTab, "Já vinculado");
  });

  it("só apresenta contatos como sugestões dentro da busca após a digitação", () => {
    expectSourceContains(source, "enabled: linkOpen && resultsOpen && query.trim().length >= 1");
    expectSourceContains(source, 'className="relative flex-1"');
    expectSourceContains(
      source,
      'className="absolute inset-x-0 top-[calc(100%+0.375rem)] z-20 max-h-56 overflow-y-auto rounded-lg border border-border bg-background shadow-lg"',
    );
    expectSourceContains(source, "setQuery(contact.nome)");
    expectSourceContains(source, "setResultsOpen(false)");
    expectSourceContains(
      source,
      '<div className="max-h-56 overflow-y-auto rounded-lg border border-border">',
      false,
    );
  });

  it("preserva e permite editar o contato vinculado no modal de edição do acesso", () => {
    const contactsStart = source.indexOf("function ContactsTab(");
    const legacyContactsStart = source.indexOf("function LegacyContactsTab(", contactsStart);
    const contactsTab = source.slice(contactsStart, legacyContactsStart);
    const editModal = contactsTab.indexOf('title="Editar acesso ao portal"');
    const editContent = contactsTab.slice(editModal);

    expectSourceContains(editContent, 'aria-label="Contato vinculado"');
    expectSourceContains(editContent, 'aria-readonly="true"');
    expectSourceContains(editContent, '{editing?.contact.name ?? "Contato não identificado"}');
    expectSourceContains(editContent, 'loadingContactDetails ? "Abrindo..." : "Editar"');
    expectSourceContains(contactsTab, "crmApi.getContact(editing.contact.id)");
    expectSourceContains(contactsTab, "contactOptions.refetch()");
    expectSourceContains(contactsTab, "initial={editingContactDetails ?? undefined}");
    expectSourceContains(contactsTab, "crmApi.updateContact(");
    expectSourceContains(contactsTab, 'showRequiredFieldsToast(["E-mail"])', false);
    expectSourceContains(
      contactsTab,
      'toast.info("Contato cadastrado. Informe o login para liberar o acesso ao portal.")',
    );
    expectSourceContains(contactsTab, "Contato vinculado e acesso encaminhado pelo WhatsApp.");
    expectSourceContains(contactsTab, "Acesso encaminhado novamente pelo WhatsApp.");
  });

  it("duplica filiais e departamentos pelo modal sem salvar imediatamente", () => {
    expectSourceContains(source, "setEditing({ ...item, name: `${item.name} - Cópia` })");
    expect(source.match(/forceCreate=\{forceCreate\}/g)).toHaveLength(2);
    expect(source.match(/const isEditing = Boolean\(initial\) && !forceCreate/g)).toHaveLength(3);
    expectSourceContains(source, 'toast.success("Filial duplicada.")', false);
    expectSourceContains(source, 'toast.success("Departamento duplicado.")', false);
  });

  it("mostra cidade e UF abaixo da filial com o ícone de localização", () => {
    expectSourceContains(source, "sm:grid-cols-[minmax(0,1fr)_7rem_8rem]");
    expectSourceContains(source, '<MapPin className="h-3 w-3 shrink-0" />');
    expectSourceContains(source, '[item.city, item.state].filter(Boolean).join(" - ") || "-"');
    expectSourceContains(source, "<span>Cidade</span>", false);
    expectSourceContains(source, "<span>UF</span>", false);
  });
});
