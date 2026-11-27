// @vitest-environment jsdom
import * as React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import {scheduleOrigin} from "@/lib/schedule-types";
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=> (options:any)=>({...options,useSearch:()=>({taskId:"selected-task"})}),useNavigate:()=>vi.fn()}));
vi.mock("@/components/app-shell",()=>({AppShell:({children}:any)=><>{children}</>,PageContainer:({children}:any)=><>{children}</>}));
vi.mock("@/lib/unified-session-runtime",()=>({usePresentedSession:(select:any)=>select({user:{id:"user",empresaId:"tenant"}})}));
vi.mock("@/components/task-management/task-management-page",()=>({TaskManagementPage:({notificationsOnly,initialTaskId}:any)=><div data-notifications-only={notificationsOnly} data-task-id={initialTaskId}/> }));
import {Route} from "./chat.agendamentos";
it("opens the current notifications-only scheduler and forwards the selected record",()=>{const Page=(Route as any).component;const html=renderToStaticMarkup(<Page/>);expect(html).toContain('data-notifications-only="true"');expect(html).toContain('data-task-id="selected-task"');});
it("preserves explicit schedule origins and classifies legacy conversation schedules separately",()=>{expect(scheduleOrigin({origin:"CHAT",conversationId:"c"})).toBe("CHAT");expect(scheduleOrigin({origin:"SCHEDULES",conversationId:"c"})).toBe("SCHEDULES");expect(scheduleOrigin({conversationId:"c"})).toBe("CHAT");expect(scheduleOrigin({})).toBe("SCHEDULES");});
