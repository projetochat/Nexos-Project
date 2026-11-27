/** Authentication feedback distinguishes transport/service failures from rejected credentials. */
export function authenticationErrorMessage(
  error: unknown,
  fallback = "Não foi possível concluir o acesso agora. Tente novamente em alguns instantes.",
): string {
  const value = error as { status?: number; code?: string; name?: string; message?: string } | null;
  const message = error instanceof Error ? error.message.trim() : "";
  if (
    value?.name === "TimeoutError" ||
    value?.code === "TIMEOUT" ||
    /timed? ?out|tempo.*esgotado/i.test(message)
  )
    return "A conexão demorou mais que o esperado. Tente novamente em instantes.";
  if (
    value?.status === 0 ||
    value?.code === "NETWORK_ERROR" ||
    (error instanceof TypeError && /fetch|network|load failed/i.test(message)) ||
    /não foi possível conectar|network error|failed to fetch|fetch failed/i.test(message)
  )
    return "Não foi possível conectar ao sistema. Tente novamente em instantes.";
  if (value?.status && value.status >= 500)
    return "O sistema está temporariamente indisponível. Tente novamente em instantes.";
  if (value?.code === "AUTH_SESSION_EXPIRED" || /sessão expirou/i.test(message))
    return "Sua solicitação de acesso expirou. Inicie novamente.";
  if (value?.code === "INVITATION_INVALID")
    return "Este convite é inválido ou expirou. Solicite um novo convite.";
  if (
    value?.status === 401 ||
    value?.code === "INVALID_CREDENTIALS" ||
    /e-mail ou senha inválidos/i.test(message)
  )
    return "E-mail ou senha incorretos. Tente novamente.";
  if (value?.status === 429 || /muitas tentativas/i.test(message))
    return "Muitas tentativas de acesso. Aguarde alguns minutos antes de tentar novamente.";
  if (/organização.*inativa/i.test(message))
    return "Sua organização está inativa. Entre em contato com o administrador.";
  if (/nenhuma organização ativa/i.test(message))
    return "Seu usuário não possui acesso a uma organização ativa.";
  if (value?.name === "AbortError") return "A solicitação foi interrompida. Tente novamente.";
  if (error instanceof SyntaxError)
    return "O sistema retornou uma resposta inválida. Tente novamente em instantes.";
  if (error instanceof TypeError) return fallback;
  return message || fallback;
}
