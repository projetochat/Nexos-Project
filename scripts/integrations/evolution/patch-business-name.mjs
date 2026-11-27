import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function patchMain(source) {
  if (source.includes("trixus-business-name.cjs"))
    throw Error("BUSINESS_NAME_EXTENSION_ALREADY_PRESENT");
  const changes = [
    [
      "pushName:e.pushName||(e.key.fromMe?",
      "pushName:e.pushName||e.verifiedBizName||(e.key.fromMe?",
    ],
    ["pushName:o?.name??o?.verifiedName,", "pushName:o?.name||o?.verifiedName||o?.notify,"],
    [
      "o=await this.client.getBusinessProfile(t);return o?{isBusiness:!0,...o}",
      'o=await this.client.getBusinessProfile(t);let verifiedName=null;try{verifiedName=await require("/evolution/trixus-business-name.cjs").resolve(this.client,t)}catch{}return o?{isBusiness:!0,...o,...(verifiedName?{verifiedName}:{})}',
    ],
    ["name:n?.name,numberExists:n?.exists", "name:n?.name||c?.verifiedName,numberExists:n?.exists"],
  ];
  for (const [before, after] of changes) {
    if (source.split(before).length !== 2) throw Error("REVIEW_PROVIDER_VERSION_BEFORE_PATCH");
    source = source.replace(before, after);
  }
  return source;
}
export function patchChats(source) {
  const before = "if (!!msg.pushName) {";
  if (source.split(before).length !== 2) throw Error("REVIEW_BAILEYS_VERSION_BEFORE_PATCH");
  return source.replace(before, "if (!!msg.pushName || !!msg.verifiedBizName) {");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [main, chats, outputMain, outputChats] = process.argv.slice(2);
  if (
    ![main, chats, outputMain, outputChats].every(Boolean) ||
    main === outputMain ||
    chats === outputChats
  )
    throw Error("EXPLICIT_DISTINCT_BUILD_PATHS_REQUIRED");
  const patchedMain = patchMain(readFileSync(main, "utf8"));
  const patchedChats = patchChats(readFileSync(chats, "utf8"));
  writeFileSync(outputMain, patchedMain, { flag: "wx" });
  writeFileSync(outputChats, patchedChats, { flag: "wx" });
}
