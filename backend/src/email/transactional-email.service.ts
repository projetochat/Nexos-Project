import { formatBrazilPhoneWithDdi } from "../common/phone-display";
import { brandedEmail, emailAction, emailDetailPanel, escapeEmailHtml } from "./branded-email";
import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

type TenantAdministratorInvitation = {
  to: string;
  administratorName: string;
  tenantName: string;
  acceptUrl: string;
  expiresAt: Date;
};

export type CustomerPortalInvitation = {
  to: string;
  contactName: string;
  customerName: string;
  login: string;
  profileName: string;
  departmentName: string;
  branchName: string;
  acceptUrl: string;
  expiresAt: Date;
};

type DisconnectedInstanceAlert = {
  to: string;
  administratorName: string;
  instanceName: string;
  phone?: string | null;
  disconnectedAt: Date;
};

export type PreparedCustomerPortalEmail = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
};

@Injectable()
export class TransactionalEmailService {
  private readonly logger = new Logger(TransactionalEmailService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  assertInvitationDeliveryReady() {
    if (this.isResendConfigured()) return;
    if (this.environment() !== "production") return;
    throw new ServiceUnavailableException(
      "O envio de convites não está configurado. Defina RESEND_API_KEY e TRIXUS_EMAIL_FROM.",
    );
  }

  async sendTenantAdministratorInvitation(input: TenantAdministratorInvitation) {
    if (!this.isResendConfigured()) {
      this.logger.warn("Convite do administrador não enviado por e-mail em ambiente local.");
      return { delivered: false, provider: "local-preview" as const };
    }

    const assets = this.invitationBrandAssets(input.acceptUrl);

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.fromAddress(),
        to: [input.to],
        subject: `Bem-vindo ao TRIXUS | Ative seu acesso à ${input.tenantName}`,
        text: invitationText(input),
        html: invitationHtml(input, assets),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const providerMessage = (await response.text()).slice(0, 500);
      this.logger.error(`Falha ao enviar convite pelo Resend (${response.status}).`);
      throw new ServiceUnavailableException({
        code: "INVITATION_EMAIL_DELIVERY_FAILED",
        message: "Não foi possível enviar o convite do administrador da Tenant.",
        providerStatus: response.status,
        providerMessage,
      });
    }

    const result = (await response.json()) as { id?: string };
    return { delivered: true, provider: "resend" as const, messageId: result.id ?? null };
  }

  async sendCustomerPortalInvitation(input: CustomerPortalInvitation) {
    if (!this.isResendConfigured()) {
      this.logger.warn("Convite do portal do cliente não enviado por e-mail em ambiente local.");
      return { delivered: false, provider: "local-preview" as const };
    }
    return this.sendPreparedCustomerPortalInvitation(this.prepareCustomerPortalInvitation(input)!);
  }

  prepareCustomerPortalInvitation(
    input: CustomerPortalInvitation,
  ): PreparedCustomerPortalEmail | null {
    if (!this.isResendConfigured()) return null;
    return {
      from: this.fromAddress(),
      to: [input.to],
      subject: `Ative seu acesso ao portal da ${input.customerName}`,
      text: customerPortalInvitationText(input),
      html: customerPortalInvitationHtml(input, this.invitationBrandAssets(input.acceptUrl)),
    };
  }

  async sendPreparedCustomerPortalInvitation(
    input: PreparedCustomerPortalEmail,
    idempotencyKey?: string,
    signal?: AbortSignal,
  ) {
    this.assertInvitationDeliveryReady();
    if (!this.isResendConfigured())
      throw new ServiceUnavailableException({
        code: "CUSTOMER_PORTAL_INVITATION_DELIVERY_NOT_CONFIGURED",
      });
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey()}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify(input),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      this.logger.error(`Falha ao enviar convite do portal pelo Resend (${response.status}).`);
      throw new ServiceUnavailableException({
        code: "CUSTOMER_PORTAL_INVITATION_DELIVERY_FAILED",
        message: "Não foi possível enviar o convite de acesso do cliente.",
        providerStatus: response.status,
      });
    }
    const result = (await response.json()) as { id?: string };
    return { delivered: true, provider: "resend" as const, messageId: result.id ?? null };
  }

  async sendDisconnectedInstanceAlert(input: DisconnectedInstanceAlert) {
    if (!this.isResendConfigured()) {
      this.logger.warn(
        "Alerta de instância desconectada não enviado por e-mail em ambiente local.",
      );
      return { delivered: false, provider: "local-preview" as const };
    }
    const instanceName = escapeHtml(input.instanceName);
    const administratorName = escapeHtml(input.administratorName);
    const displayPhone = input.phone?.trim() ? formatBrazilPhoneWithDdi(input.phone) : null;
    const phone = displayPhone ? escapeHtml(displayPhone) : null;
    const base =
      this.config.get<string>("TRIXUS_PUBLIC_APP_URL")?.trim() ||
      this.config.get<string>("TRIXUS_TENANT_APP_URL")?.trim() ||
      "http://localhost:3000/";
    const disconnectedAt = escapeHtml(formatExpiration(input.disconnectedAt));
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.fromAddress(),
        to: [input.to],
        subject: `TRIXUS | Instância desconectada — ${input.instanceName}`,
        text: [
          `Olá, ${input.administratorName}.`,
          "",
          `A instância ${input.instanceName}${displayPhone ? ` (${displayPhone})` : ""} foi desconectada em ${formatExpiration(input.disconnectedAt)}.`,
          "Verifique a conexão e realize a reconexão pelo TRIXUS.",
          `Base: ${base}`,
        ].join("\n"),
        html: brandedEmail({
          category: "ALERTA DE CONEXÃO",
          title: "Instância desconectada",
          logoUrl: this.invitationBrandAssets("").logoUrl,
          bodyHtml: `<p>Olá, ${administratorName}.</p><p>A instância <strong>${instanceName}</strong>${phone ? ` (${phone})` : ""} foi desconectada em <strong>${disconnectedAt}</strong>.</p><p>Verifique a conexão e realize a reconexão pelo TRIXUS.</p>${emailDetailPanel([["Base", base]])}`,
          note: "Mensagem automática de alerta.",
        }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      this.logger.error(`Falha ao enviar alerta de desconexão pelo Resend (${response.status}).`);
      throw new ServiceUnavailableException({
        code: "DISCONNECTED_INSTANCE_EMAIL_DELIVERY_FAILED",
        message: "Não foi possível enviar o alerta de instância desconectada.",
        providerStatus: response.status,
      });
    }
    const result = (await response.json()) as { id?: string };
    return { delivered: true, provider: "resend" as const, messageId: result.id ?? null };
  }

  async sendPasswordReset(to: string, resetUrl: string) {
    if (!this.isResendConfigured()) return { delivered: false, provider: "local-preview" as const };
    const base = new URL(resetUrl).origin;
    return this.sendPreparedCustomerPortalInvitation({
      from: this.fromAddress(),
      to: [to],
      subject: "TRIXUS | Redefinir senha",
      text: `Solicitação de redefinição de senha. O link expira em 1 hora e pode ser usado uma única vez.\n${resetUrl}\nBase: ${base}\nSe não solicitou, ignore esta mensagem.`,
      html: brandedEmail({
        category: "SEGURANÇA",
        title: "Redefinir senha",
        logoUrl: this.invitationBrandAssets(resetUrl).logoUrl,
        bodyHtml: `<p>Recebemos uma solicitação para redefinir sua senha. O link expira em 1 hora e pode ser utilizado uma única vez.</p>${emailAction("Redefinir senha", resetUrl)}${emailDetailPanel([["Base", base]])}<p>Se não solicitou, ignore esta mensagem. Sua senha permanece inalterada.</p>`,
      }),
    });
  }

  private isResendConfigured() {
    return Boolean(this.apiKey() && this.fromAddress());
  }

  private apiKey() {
    return this.config.get<string>("RESEND_API_KEY")?.trim() ?? "";
  }

  private fromAddress() {
    return this.config.get<string>("TRIXUS_EMAIL_FROM")?.trim() ?? "";
  }

  private environment() {
    return this.config.get<string>("NODE_ENV")?.trim().toLowerCase() ?? "development";
  }

  private invitationBrandAssets(acceptUrl: string) {
    const configuredBase =
      this.config.get<string>("TRIXUS_PUBLIC_APP_URL")?.trim() ||
      this.config.get<string>("TRIXUS_TENANT_APP_URL")?.trim();
    const baseUrl = safeWebOrigin(configuredBase) ?? safeWebOrigin(acceptUrl);
    return {
      logoUrl: baseUrl ? new URL("/trixus-logo-wordmark.png", baseUrl).toString() : null,
      artworkUrl: baseUrl ? new URL("/wizard-assistant.png", baseUrl).toString() : null,
    };
  }
}

function customerPortalInvitationText(input: CustomerPortalInvitation) {
  return [
    `Olá, ${input.contactName}.`,
    "",
    `Você recebeu um convite para acessar o portal da ${input.customerName}.`,
    "",
    "Dados do acesso:",
    `Nome: ${input.contactName}`,
    `Login: ${input.login}`,
    `Perfil: ${input.profileName}`,
    `Departamento: ${input.departmentName}`,
    `Filial: ${input.branchName}`,
    "",
    "Use o link abaixo para criar sua senha e ativar o acesso:",
    input.acceptUrl,
    "",
    `O convite expira em ${formatExpiration(input.expiresAt)}.`,
  ].join("\n");
}

function customerPortalInvitationHtml(
  input: CustomerPortalInvitation,
  assets: { logoUrl: string | null },
) {
  return brandedEmail({
    category: "ATIVAÇÃO DE ACESSO",
    title: "Ativar meu acesso",
    logoUrl: assets.logoUrl,
    bodyHtml: `<p>Olá, ${escapeHtml(input.contactName)}.</p><p>Você recebeu um convite para acessar o portal da <strong>${escapeHtml(input.customerName)}</strong>.</p>${emailDetailPanel(
      [
        ["Nome", input.contactName],
        ["Login", input.login],
        ["Perfil", input.profileName],
        ["Departamento", input.departmentName],
        ["Filial", input.branchName],
      ],
    )}${emailAction("Ativar acesso", input.acceptUrl)}<p>Este convite expira em ${escapeHtml(formatExpiration(input.expiresAt))}.</p>`,
    note: "Mensagem automática de ativação de acesso.",
  });
}

function invitationText(input: TenantAdministratorInvitation) {
  return [
    "TRIXUS — Soluções que conectam",
    "",
    "Bem-vindo ao TRIXUS!",
    "",
    `Olá, ${input.administratorName}.`,
    "",
    `A empresa ${input.tenantName} foi ativada no TRIXUS e seu acesso de Administrador está pronto para ser configurado.`,
    "Defina sua senha para concluir a ativação:",
    input.acceptUrl,
    "",
    `Este convite expira em ${formatExpiration(input.expiresAt)}.`,
    "Se você não esperava este convite, pode ignorar esta mensagem.",
    "",
    "Equipe TRIXUS",
  ].join("\n");
}

function invitationHtml(input: TenantAdministratorInvitation, assets: { logoUrl: string | null }) {
  return brandedEmail({
    category: "ATIVAÇÃO DE CONTA",
    title: "Bem-vindo ao TRIXUS!",
    logoUrl: assets.logoUrl,
    bodyHtml: `<p>Olá, <strong>${escapeHtml(input.administratorName)}</strong>.</p><p>A empresa <strong>${escapeHtml(input.tenantName)}</strong> foi ativada e seu acesso de Administrador está pronto para ser configurado.</p><p>Defina sua senha para concluir a ativação e começar a usar a plataforma.</p>${emailAction("Definir minha senha", input.acceptUrl)}${emailDetailPanel([["Validade do convite", formatExpiration(input.expiresAt)]])}<p>Se você não esperava este convite, pode ignorar esta mensagem.</p>`,
    note: "Esta é uma mensagem automática de ativação de acesso.",
  });
}

function formatExpiration(value: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(value);
}

const escapeHtml = escapeEmailHtml;

function safeWebOrigin(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}
