import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const changes = [
  [
    "async sendText({instanceName:s},e){return await this.waMonitor.waInstances[s].textMessage(e)}",
    "async sendListReply({instanceName:s},e){const i=this.waMonitor.waInstances[s];if(typeof i.trixusNativeListReply!==\"function\")throw new y(\"LIST_REPLY_PROVIDER_UNSUPPORTED\");return await i.trixusNativeListReply(e)}async sendText({instanceName:s},e){return await this.waMonitor.waInstances[s].textMessage(e)}"
  ],
  [
    ".post(this.routerPath(\"sendText\"),...e,async(t,o)=>{let i=await this.dataValidate({request:t,schema:Qc,ClassRef:Qi,execute:(n,r)=>fe.sendText(n,r)});return o.status(201).json(i)})",
    ".post(this.routerPath(\"sendListReply\"),...e,async(t,o)=>{let i=await this.dataValidate({request:t,schema:Qc,ClassRef:Qi,execute:(n,r)=>fe.sendListReply(n,r)});return o.status(201).json(i)}).post(this.routerPath(\"sendText\"),...e,async(t,o)=>{let i=await this.dataValidate({request:t,schema:Qc,ClassRef:Qi,execute:(n,r)=>fe.sendText(n,r)});return o.status(201).json(i)})"
  ],
  [
    "async textMessage(e,t=!1){let o=e.text;if(!o||o.trim().length===0)throw new y(\"Text is required\");",
    "async trixusNativeListReply(e){try{const o=await this.getMessage(e?.quoted?.key||{},true),i=(await this.whatsappNumber({numbers:[e.number]}))?.shift(),n=require(\"/evolution/trixus-native-list-reply.cjs\").resolve(e,o,i?.jid);return await this.sendMessageWithTyping(e.number,{listResponseMessage:n},{delay:0,presence:\"composing\",quoted:{key:o.key}},false)}catch(t){if(typeof t?.message===\"string\"&&/^LIST_REPLY_[A-Z_]+$/.test(t.message))throw new y(t.message);throw t}}async textMessage(e,t=!1){let o=e.text;if(!o||o.trim().length===0)throw new y(\"Text is required\");"
  ],
  [
    "async sendMessage(e,t,o,i,n,r,a,c){e=e.toLowerCase();let l={quoted:n};",
    "async sendMessage(e,t,o,i,n,r,a,c){e=e.toLowerCase();let l={quoted:n};if(t.listResponseMessage){if(e.endsWith(\"@g.us\")||![n?.key?.remoteJid,n?.key?.remoteJidAlt].includes(e))throw new y(\"LIST_REPLY_RECIPIENT_CHANGED\");const u=(0,R.generateWAMessageFromContent)(e,{listResponseMessage:t.listResponseMessage},{timestamp:new Date,userJid:this.instance.wuid,quoted:n,messageId:r});if(!u.key?.id)throw new y(\"LIST_REPLY_MESSAGE_ID_MISSING\");await this.client.relayMessage(e,u.message,{messageId:u.key.id});return u;}"
  ]
];
export function patchMain(source) {
  if (source.includes("trixus-native-list-reply.cjs")) throw Error("NATIVE_LIST_EXTENSION_ALREADY_PRESENT");
  for (const [before, after] of changes) {
    if (source.split(before).length !== 2) throw Error("REVIEW_PROVIDER_VERSION_BEFORE_PATCH");
    source = source.replace(before, after);
  }
  return source;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || input === output) throw Error("SEPARATE_PATCH_OUTPUT_REQUIRED");
  writeFileSync(output, patchMain(readFileSync(input, "utf8")));
}
