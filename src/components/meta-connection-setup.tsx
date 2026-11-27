import { ConnectionTypeSelector } from "@/components/connection-type-selector";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, ShieldCheck } from "lucide-react";
import { Modal } from "@/components/modal";
import { Button, Field, Input, Select } from "@/components/trixus-library";
import { apiRequest } from "@/lib/trixus-api";
import { metaApi, type MetaApp } from "@/lib/meta-api";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
  usePresentedSession,
} from "@/lib/unified-session-runtime";

export function MetaConnectionSetup({
  open,
  onClose,
  onSelectQrCode,
  onCreated,
  connectionId,
}: {
  open: boolean;
  onClose: () => void;
  onSelectQrCode?: () => void;
  onCreated?: () => void;
  connectionId?: string;
}) {
  const qc = useQueryClient(),
    user = usePresentedSession((s) => s.user),
    scope = JSON.stringify([
      moduleSessionQueryKey("chat"),
      user?.id,
      user?.empresaId,
      user?.permissions,
    ]);
  const apps = useQuery({ queryKey: ["meta-apps", scope], queryFn: metaApi.apps, enabled: open });
  const [selected, setSelected] = React.useState(""),
    [appId, setAppId] = React.useState(""),
    [version, setVersion] = React.useState(""),
    [loginConfig, setLoginConfig] = React.useState(""),
    [secret, setSecret] = React.useState("");
  const [name, setName] = React.useState(""),
    [waba, setWaba] = React.useState(""),
    [phone, setPhone] = React.useState(""),
    [token, setToken] = React.useState(""),
    [savedId, setSavedId] = React.useState(connectionId ?? ""),
    [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState(""),
    [notice, setNotice] = React.useState(""),
    [verificationToken, setVerificationToken] = React.useState("");
  const detail = useQuery({
    queryKey: ["meta-connection", scope, savedId],
    queryFn: () => metaApi.detail(savedId),
    enabled: open && Boolean(savedId),
  });
  const licences = useQuery({
    queryKey: ["meta-licences", scope, savedId],
    queryFn: () =>
      apiRequest<{
        legacy: boolean;
        products: Array<{
          productId: string;
          productName: string;
          moduleKey: string;
          connections: number;
          enabled: boolean;
          active: boolean;
        }>;
      }>(`/messaging/connections/${encodeURIComponent(savedId)}/products`),
    enabled: open && Boolean(savedId),
  });
  const canUpdate = user?.permissions?.includes("connections.update") ?? false;
  const app = apps.data?.apps.find((x) => x.id === selected);
  const currentDetail = detail.data;
  React.useEffect(() => {
    setSelected("");
    setAppId("");
    setVersion("");
    setLoginConfig("");
    setSecret("");
    setName("");
    setWaba("");
    setPhone("");
    setToken("");
    setSavedId(connectionId ?? "");
    setBusy(false);
    setError("");
    setNotice("");
    setVerificationToken("");
  }, [open, connectionId, scope]);
  React.useEffect(() => {
    if (currentDetail) {
      setSelected(currentDetail.app.id);
      setWaba(currentDetail.wabaId);
      setPhone(currentDetail.phoneNumberId);
    }
  }, [currentDetail]);
  React.useEffect(() => {
    setAppId(app?.appId ?? "");
    setVersion(app?.graphVersion ?? "");
    setLoginConfig(app?.loginConfigId ?? "");
    setSecret("");
    setVerificationToken("");
  }, [selected, app?.revision, app?.appId, app?.graphVersion, app?.loginConfigId]);
  async function run(action: (owned: () => void) => Promise<void>) {
    if (busy) return;
    const check = captureUnifiedSessionRequestGuard();
    const owns = () => {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action(check);
    } catch (e) {
      if (owns())
        setError(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
    } finally {
      if (owns()) setBusy(false);
    }
  }
  async function reload(owned: () => void) {
    await apps.refetch();
    owned();
    if (savedId) {
      await detail.refetch();
      owned();
      await licences.refetch();
    }
    owned();
    await qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
  }
  const protectedForm = busy || apps.data?.encryptionReady !== true;
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={onSelectQrCode ? "Nova Instância" : "API Oficial da Meta"}
      size="lg"
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Fechar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {onSelectQrCode && (
          <ConnectionTypeSelector
            value="meta"
            onChange={(type) => {
              if (type === "qr-code") onSelectQrCode();
            }}
            disabled={busy}
          />
        )}
        <p className="rounded-xl bg-blue-50 p-3 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
          Use o aplicativo Meta da própria empresa. Esta conexão não altera os números conectados
          por QR Code. O recebimento exige um callback público HTTPS.
        </p>
        {apps.isPending && <p>Carregando configuração...</p>}
        {apps.isError && (
          <div role="alert">
            Não foi possível carregar os aplicativos.{" "}
            <Button onClick={() => apps.refetch()}>Tentar novamente</Button>
          </div>
        )}
        {apps.data && !apps.data.encryptionReady && (
          <p role="alert" className="text-sm text-destructive">
            A proteção das credenciais precisa ser preparada neste ambiente antes do cadastro.
          </p>
        )}
        <Field label="Aplicativo">
          <Select
            value={selected}
            disabled={busy || Boolean(savedId)}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">Novo aplicativo</option>
            {apps.data?.apps.map((x) => (
              <option key={x.id} value={x.id}>
                {x.appId}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="App ID *">
            <Input
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              disabled={protectedForm || Boolean(app)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Versão da Graph API *">
            <Input
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              disabled={protectedForm || Boolean(app && !app.canManage)}
              placeholder="Versão exibida no aplicativo Meta"
            />
          </Field>
          <Field label={app ? "App Secret (preencha para substituir)" : "App Secret *"}>
            <Input
              type="password"
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              disabled={protectedForm || Boolean(app && !app.canManage)}
            />
          </Field>
          <Field label="ID da configuração de Login for Business">
            <Input
              value={loginConfig}
              onChange={(e) => setLoginConfig(e.target.value)}
              disabled={protectedForm || Boolean(app && !app.canManage)}
              inputMode="numeric"
            />
          </Field>
        </div>
        {canUpdate && (
          <Button
            disabled={protectedForm || Boolean(app && !app.canManage)}
            onClick={() =>
              void run(async (owned) => {
                const result = await metaApi.saveApp({
                  ...(app ? { id: app.id } : {}),
                  appId,
                  graphVersion: version,
                  loginConfigId: loginConfig || null,
                  ...(secret ? { appSecret: secret } : {}),
                  revision: app?.revision ?? 0,
                });
                owned();
                setSecret("");
                await apps.refetch();
                owned();
                setSelected(result.id);
                setNotice("Aplicativo salvo.");
              })
            }
          >
            Salvar aplicativo
          </Button>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {!savedId && (
            <Field label="Nome da instância *">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={protectedForm}
              />
            </Field>
          )}
          <Field label="WABA ID *">
            <Input
              value={waba}
              onChange={(e) => setWaba(e.target.value)}
              disabled={protectedForm || Boolean(savedId)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Phone Number ID *">
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={protectedForm || Boolean(savedId)}
              inputMode="numeric"
            />
          </Field>
        </div>
        <Field label="Token de acesso (cadastro manual)">
          <Input
            type="password"
            autoComplete="new-password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            disabled={protectedForm || Boolean(savedId && !canUpdate)}
            placeholder={
              currentDetail?.hasToken
                ? "Token protegido; preencha somente para substituir"
                : "Token do aplicativo com acesso à WABA e ao número"
            }
          />
        </Field>
        {!savedId ? (
          <Button
            disabled={protectedForm || !selected}
            onClick={() =>
              void run(async (owned) => {
                const result = await metaApi.create({
                  name,
                  color: "#22c55e",
                  appKey: selected,
                  wabaId: waba,
                  phoneNumberId: phone,
                  ...(token ? { accessToken: token } : {}),
                });
                owned();
                setToken("");
                setSavedId(result.id);
                onCreated?.();
                setNotice(
                  "Instância salva. Verifique a conexão ou autorize pela Meta para ativar.",
                );
                await reload(owned);
                owned();
              })
            }
          >
            Salvar instância
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            {canUpdate && (
              <>
                <Button
                  disabled={protectedForm || !token || !currentDetail}
                  onClick={() =>
                    void run(async (owned) => {
                      await metaApi.token(savedId, token, currentDetail!.revision);
                      owned();
                      setToken("");
                      await reload(owned);
                      owned();
                      setNotice("Token salvo. Verifique a conexão.");
                    })
                  }
                >
                  Salvar token
                </Button>
                <Button
                  disabled={protectedForm || Boolean(token) || !currentDetail?.hasToken}
                  onClick={() =>
                    void run(async (owned) => {
                      await metaApi.verify(savedId);
                      await reload(owned);
                      owned();
                      setNotice("Credenciais e número verificados pela Meta.");
                    })
                  }
                >
                  <ShieldCheck className="h-4 w-4" /> Verificar conexão
                </Button>
                <Button
                  disabled={protectedForm || !currentDetail?.loginReady}
                  onClick={() =>
                    void run(async (owned) => {
                      const result = await metaApi.login(savedId);
                      owned();
                      const url = new URL(result.url);
                      if (url.origin !== "https://www.facebook.com")
                        throw Error("Endereço de autorização inválido.");
                      window.location.assign(url.toString());
                    })
                  }
                >
                  <ExternalLink className="h-4 w-4" /> Autorizar pela Meta
                </Button>
              </>
            )}
          </div>
        )}

        {currentDetail && (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <p className="break-all text-xs">
              Callback:{" "}
              {currentDetail.webhookUrl ??
                "Endereço público HTTPS ainda não configurado neste ambiente."}
            </p>
            {canUpdate && currentDetail.verifiedAt && (
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async (owned) => {
                    await metaApi.availability(savedId, !currentDetail.serviceEnabled);
                    owned();
                    await reload(owned);
                  })
                }
              >
                {currentDetail.serviceEnabled ? "Pausar atendimento" : "Reativar atendimento"}
              </Button>
            )}
            <p className="text-xs">
              Situação:{" "}
              {currentDetail.verifiedAt ? "Credenciais verificadas" : "Verificação pendente"}
            </p>
            {canUpdate && (
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async (owned) => {
                    const result = await metaApi.verifyToken(currentDetail.app.id);
                    owned();
                    setVerificationToken(result.verifyToken);
                  })
                }
              >
                Mostrar token de verificação
              </Button>
            )}
            {verificationToken && (
              <code className="block break-all text-xs">{verificationToken}</code>
            )}
          </div>
        )}
        {savedId && licences.data && !licences.data.legacy && (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <p className="text-sm font-medium">Produto contratado para esta instância</p>
            {licences.data.products
              .filter((product) => product.moduleKey === "chat")
              .map((product) => (
                <label key={product.productId} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={product.active}
                    disabled={busy || !canUpdate || !product.enabled || product.connections < 1}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      void run(async (owned) => {
                        const ids = licences
                          .data!.products.filter((p) =>
                            p.productId === product.productId ? checked : p.active,
                          )
                          .map((p) => p.productId);
                        await apiRequest(
                          `/messaging/connections/${encodeURIComponent(savedId)}/products`,
                          { method: "PATCH", body: JSON.stringify({ productIds: ids }) },
                        );
                        owned();
                        await licences.refetch();
                      });
                    }}
                  />
                  {product.productName} · {product.connections} instância(s) contratada(s)
                </label>
              ))}
            <p className="text-xs text-muted-foreground">
              O vínculo utiliza somente as vagas já contratadas. Limites e permissões são conferidos
              pelo sistema.
            </p>
          </div>
        )}
        {notice && (
          <p role="status" className="text-sm text-emerald-700">
            {notice}
          </p>
        )}
        {error && (
          <div
            role="alert"
            className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
