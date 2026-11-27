import * as React from "react";
import { CalendarDays } from "lucide-react";
import { setNativeInputValue, shouldFillTodayFromShortcut, todayValueForInput } from "@/lib/date-shortcuts";

export function displayDateValue(value: string, withTime: boolean) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}${withTime ? ` ${match[4] ?? "00"}:${match[5] ?? "00"}` : ""}` : value;
}
export function maskDateValue(value: string, withTime: boolean) {
  const digits = value.replace(/\D/g, "").slice(0, withTime ? 12 : 8);
  return digits.slice(0,2) + (digits.length>2 ? "/"+digits.slice(2,4) : "") + (digits.length>4 ? "/"+digits.slice(4,8) : "") + (digits.length>8 ? " "+digits.slice(8,10) : "") + (digits.length>10 ? ":"+digits.slice(10,12) : "");
}
export function parseDateValue(value: string, withTime: boolean) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(value);
  if (!match || (withTime && !match[4])) return null;
  const [,d,m,y,h="00",min="00"] = match;
  if (+y < 1) return null;
  const date = new Date(0); date.setFullYear(+y,+m-1,+d); date.setHours(+h,+min,0,0);
  if(date.getFullYear()!==+y || date.getMonth()!==+m-1 || date.getDate()!==+d || date.getHours()!==+h || date.getMinutes()!==+min) return null;
  return `${y}-${m}-${d}${withTime ? `T${h}:${min}` : ""}`;
}
/** Native ISO event contract with a consistent masked presentation on all devices. */
export const MaskedDateControl = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
function MaskedDateControl({type="date",value,defaultValue,className="",onChange,onKeyDown,onBlur,readOnly,disabled,placeholder,id,name,required,...rest},ref){
 const withTime=type==="datetime-local";
 const native=React.useRef<HTMLInputElement>(null);
 const textInput=React.useRef<HTMLInputElement>(null);
 const typingCommit=React.useRef(false);
 React.useImperativeHandle(ref,()=>textInput.current!,[]);
 const [draft,setDraft]=React.useState(()=>displayDateValue(String(value??defaultValue??""),withTime));
 React.useEffect(()=>{if(document.activeElement!==textInput.current)setDraft(displayDateValue(String(value??defaultValue??""),withTime))},[value,defaultValue,withTime]);
 const commit=(next:string)=>{if(!native.current)return;typingCommit.current=true;try{setNativeInputValue(native.current,next);if(next)textInput.current?.setCustomValidity(native.current.validity.valid ? "" : native.current.validationMessage)}finally{typingCommit.current=false}};
 const open=()=>{if(readOnly||disabled)return;const input=native.current;if(!input)return;try{if(typeof input.showPicker === "function")input.showPicker();else {input.focus();input.click()}}catch{input.focus();input.click()}};
 const invalid=Boolean(draft)&&!parseDateValue(draft,withTime);
 return <span className="relative block min-w-0 w-full">
  <input {...rest} data-masked-date-input ref={textInput} id={id} type="text" inputMode="numeric" autoComplete="off" value={draft} required={required} readOnly={readOnly} disabled={disabled}
   placeholder={placeholder??(withTime?"dd/mm/aaaa hh:mm":"dd/mm/aaaa")} className={`${className} pr-10`}
   aria-invalid={rest["aria-invalid"]||invalid||undefined}
   onKeyDown={event=>{if(!readOnly&&!disabled&&shouldFillTodayFromShortcut(event.nativeEvent)){event.preventDefault();const next=todayValueForInput(type,native.current?.value??"");setDraft(displayDateValue(next,withTime));textInput.current?.setCustomValidity("");commit(next)}onKeyDown?.(event)}}
   onChange={event=>{const next=maskDateValue(event.target.value,withTime);setDraft(next);const parsed=parseDateValue(next,withTime);event.currentTarget.setCustomValidity(next&&!parsed?"Informe uma data válida.":"");commit(parsed??"")}}
   onBlur={onBlur}
   onClick={event=>{rest.onClick?.(event);if(window.matchMedia("(max-width: 639px)").matches)open()}}/>
  <button type="button" tabIndex={-1} disabled={disabled||readOnly} aria-label={withTime?"Selecionar data e hora":"Selecionar data"} className="absolute inset-y-0 right-1 my-auto flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground disabled:opacity-40" onMouseDown={e=>e.preventDefault()} onClick={open}><CalendarDays className="h-4 w-4"/></button>
  <input ref={native} type={type} name={name} value={value} defaultValue={defaultValue} min={rest.min} max={rest.max} step={rest.step} readOnly={readOnly} disabled={disabled} tabIndex={-1} aria-hidden="true" className="absolute right-0 top-0 h-full w-10 cursor-pointer opacity-0 sm:pointer-events-none sm:h-px sm:w-px" onChange={event=>{if(!typingCommit.current){textInput.current?.setCustomValidity("");setDraft(displayDateValue(event.target.value,withTime))}onChange?.(event)}}/>
 </span>;
});
