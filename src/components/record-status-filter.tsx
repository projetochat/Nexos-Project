import {Field,Select} from "./ui-kit";
export type RecordStatusFilterValue="all"|"active"|"inactive";
export function matchesRecordStatus(active:boolean|null|undefined,filter:RecordStatusFilterValue){return filter==="all" || (active!==false)===(filter==="active");}
export function RecordStatusFilter({value,onChange,allLabel="Todas",activeLabel="Ativo",inactiveLabel="Inativo"}:{allLabel?:string;activeLabel?:string;inactiveLabel?:string;value:RecordStatusFilterValue;onChange:(value:RecordStatusFilterValue)=>void}){
 return <Field label="Situação"><Select aria-label="Situação" value={value} onChange={event=>onChange(event.target.value as RecordStatusFilterValue)}><option value="all">{allLabel}</option><option value="active">{activeLabel}</option><option value="inactive">{inactiveLabel}</option></Select></Field>;
}
