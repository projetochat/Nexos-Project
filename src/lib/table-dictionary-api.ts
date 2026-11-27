import { apiRequest } from "./trixus-api";
export type DictionaryField = {
  name: string;
  column: string | null;
  type: string;
  required: boolean | null;
  list: boolean;
  id: boolean;
  unique: boolean;
  default: string | null;
  description: string;
  kind?: string;
  jsonColumn?: string;
  foreignKeys?: { model?: string; table?: string; field: string; relation: string }[];
  enumValues?: string[];
  sensitive?: boolean;
  relation?: {
    model: string;
    fields: string[];
    references: string[];
    onDelete?: string;
    name?: string;
  };
};
export type DictionaryTable = {
  model: string;
  name: string;
  schema: string;
  description: string;
  technical: boolean;
  screenStatus: string;
  screens: { route: string; source: string; kind?: string }[];
  fields: DictionaryField[];
  indexes?: string[];
  source?: string;
};
export type DictionaryCustomField = {
  id: string;
  label: string;
  table: "CONTACTS" | "CUSTOMERS";
  variableKey: string;
  qualifiedVariableKey: string;
  type: string;
  required: boolean;
  mask: string | null;
  note: string | null;
  tabName: string;
  groupName: string;
  options: string[];
  position: number;
};
export type TableDictionaryResponse = {
  schemaVersion: number | string;
  generatedFrom: { path: string; sha256: string }[];
  tables: DictionaryTable[];
  customFields?: DictionaryCustomField[];
};
export function getTableDictionary(signal?: AbortSignal) {
  return apiRequest<TableDictionaryResponse>("/platform/table-dictionary", { signal });
}
