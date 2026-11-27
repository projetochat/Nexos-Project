import { apiRequest } from "./trixus-api";
export type MetaApp = {
  id: string;
  appId: string;
  graphVersion: string;
  loginConfigId: string | null;
  revision: number;
  canManage?: boolean;
};
export type MetaConnectionDetail = {
  connectionId: string;
  app: MetaApp;
  wabaId: string;
  phoneNumberId: string;
  revision: number;
  verifiedAt: string | null;
  hasToken: boolean;
  serviceEnabled: boolean;
  webhookUrl: string | null;
  loginReady: boolean;
  encryptionReady: boolean;
};
export type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  body: string;
  parameterCount: number;
};
const send = <T>(path: string, body: unknown, method = "POST") =>
  apiRequest<T>("/messaging/meta" + path, { method, body: JSON.stringify(body) });
export const metaApi = {
  apps: () => apiRequest<{ encryptionReady: boolean; apps: MetaApp[] }>("/messaging/meta/apps"),
  saveApp: (body: {
    id?: string;
    appId: string;
    graphVersion: string;
    loginConfigId?: string | null;
    appSecret?: string;
    revision: number;
  }) => send<MetaApp>("/apps", body),
  create: (body: {
    name: string;
    color: string;
    appKey: string;
    wabaId: string;
    phoneNumberId: string;
    accessToken?: string;
  }) => send<{ id: string }>("/connections", body),
  detail: (id: string) =>
    apiRequest<MetaConnectionDetail>(`/messaging/meta/connections/${encodeURIComponent(id)}`),
  token: (id: string, accessToken: string, revision: number) =>
    send(`/connections/${encodeURIComponent(id)}/token`, { accessToken, revision }, "PATCH"),
  availability: (id: string, enabled: boolean) =>
    send(`/connections/${encodeURIComponent(id)}/availability`, { enabled }, "PATCH"),
  verify: (id: string) => send(`/connections/${encodeURIComponent(id)}/verify`, {}),
  login: (id: string) => send<{ url: string }>(`/connections/${encodeURIComponent(id)}/login`, {}),
  verifyToken: (id: string) =>
    apiRequest<{ verifyToken: string }>(
      `/messaging/meta/apps/${encodeURIComponent(id)}/verification-token`,
    ),
  templates: (id: string, after?: string) =>
    apiRequest<{ templates: MetaTemplate[]; after: string | null }>(
      `/messaging/meta/connections/${encodeURIComponent(id)}/templates${after ? "?after=" + encodeURIComponent(after) : ""}`,
    ),
  sendTemplate: (
    id: string,
    body: { name: string; language: string; parameters: string[]; clientMessageId: string },
  ) => send(`/conversations/${encodeURIComponent(id)}/template`, body),
};
