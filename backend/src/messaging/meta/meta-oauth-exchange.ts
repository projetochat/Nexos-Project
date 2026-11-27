import { BadRequestException } from "@nestjs/common";
/** Token exchange is server-side. No provider error body or credential is reflected to the browser. */
export async function exchangeMetaCode(
  input: {
    appId: string;
    appSecret: string;
    graphVersion: string;
    code: string;
    redirectUri: string;
  },
  transport: typeof fetch = fetch,
) {
  if (!/^\d{5,30}$/.test(input.appId) || !/^v\d{2}\.0$/.test(input.graphVersion))
    throw new BadRequestException("Aplicativo Meta inválido.");
  const url = new URL(`https://graph.facebook.com/${input.graphVersion}/oauth/access_token`);
  url.search = new URLSearchParams({
    client_id: input.appId,
    client_secret: input.appSecret,
    code: input.code,
    redirect_uri: input.redirectUri,
  }).toString();
  try {
    const response = await transport(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const reader = response.body?.getReader();
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    if (reader)
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 65536) {
          await reader.cancel();
          throw Error();
        }
        chunks.push(value);
      }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (
      !response.ok ||
      typeof body?.access_token !== "string" ||
      !body.access_token ||
      body.access_token.length > 20000
    )
      throw Error();
    return body.access_token as string;
  } catch {
    throw new BadRequestException("A Meta não concluiu a autorização. Inicie o login novamente.");
  }
}
