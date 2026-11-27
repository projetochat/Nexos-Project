import {
  History,
  MessagesSquare,
  ShieldCheck,
  UsersRound,
  Headphones,
  Building2,
  Tag,
  Users,
  Ticket,
  CalendarClock,
  Send,
  ListOrdered,
  FileText,
  Plug,
  Network,
  Paperclip,
  MessageSquare,
  ClipboardCheck,
  Braces,
  ListFilter,
  type LucideIcon,
} from "lucide-react";

/** Icons represent the affected dependency, never the record being deleted. */
export function deletionDependencyIcon(id: string, label: string): LucideIcon {
  const exact: Record<string, LucideIcon> = {
    department: Network,
    values: ListFilter,
    templates: Braces,
    attachment: Paperclip,
    attachments: Paperclip,
    comments: MessageSquare,
    approvals: ClipboardCheck,
    participants: UsersRound,
    messages: MessagesSquare,
  };
  if (exact[id]) return exact[id];
  const value = `${id} ${label}`.toLocaleLowerCase("pt-BR");
  if (/histórico|history/.test(value)) return History;
  if (/conversa|conversation|mensage|message/.test(value)) return MessagesSquare;
  if (/contato|contact/.test(value)) return Users;
  if (/departamento|department/.test(value)) return Network;
  if (/anexo|attachment/.test(value)) return Paperclip;
  if (/comentário|comment/.test(value)) return MessageSquare;
  if (/aprovaç|approval/.test(value)) return ClipboardCheck;
  if (/perfil|role/.test(value)) return ShieldCheck;
  if (/atendente|membership|usuário|user/.test(value)) return Headphones;
  if (/empresa|cliente|customer/.test(value)) return Building2;
  if (/etiqueta|tag/.test(value)) return Tag;
  if (/chamado|ticket/.test(value)) return Ticket;
  if (/agenda|schedule/.test(value)) return CalendarClock;
  if (/campanha|campaign|recipient/.test(value)) return Send;
  if (/fila|queue|outbox/.test(value)) return ListOrdered;
  if (/integra|connection/.test(value)) return Plug;
  if (/campo|field|registro|record/.test(value)) return FileText;
  return UsersRound;
}
