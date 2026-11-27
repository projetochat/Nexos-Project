// @vitest-environment jsdom
import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {it,expect,vi,afterEach} from 'vitest';
const mocks=vi.hoisted(()=>({detail:vi.fn(),configuration:vi.fn(),update:vi.fn()}));
vi.mock('@tanstack/react-router',()=>({createFileRoute:()=>()=>({}),Link:({children}:any)=><a>{children}</a>}));
vi.mock('@/components/admin-shell',()=>({AdminContainer:({children}:any)=><div>{children}</div>}));
vi.mock('@/components/central-action',()=>({CentralAction:({children}:any)=><>{children}</>}));
vi.mock('@/lib/unified-session-runtime',()=>({usePresentedSession:(fn:any)=>fn({user:{id:'actor',empresaId:'root',permissions:['platform.tenants.read','platform.tenants.update']}})}));
vi.mock('@/modules/control/api',()=>({controlApi:{detail:mocks.detail}}));
vi.mock('@/modules/control/tenant-policy-manager',()=>({TenantPolicyManager:({onOverrides}:any)=><section>Política independente<button onClick={onOverrides}>Sobrescritas individuais</button></section>}));
vi.mock('@/lib/trixus-api',()=>({platformApi:{tenantConfiguration:mocks.configuration,updateTenantConfiguration:mocks.update}}));
import {TenantConfigurationRouter} from './admin.tenants';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>|undefined;let client:QueryClient;
afterEach(()=>{if(root)React.act(()=>root!.unmount());root=undefined;client?.clear();document.body.innerHTML='';vi.resetAllMocks();});
async function settle(){await React.act(async()=>{await new Promise(r=>setTimeout(r,20));});}
async function view(migrated:boolean,error=false){
 if(error)mocks.detail.mockRejectedValue(new Error('unavailable'));else mocks.detail.mockResolvedValue({id:'tenant-a',migrated});
 mocks.configuration.mockResolvedValue({modules:{chat:true,campaigns:false,tickets:true},limits:{},overrides:{modules:{},limits:{}}});
 const host=document.createElement('div');document.body.append(host);root=createRoot(host);client=new QueryClient({defaultOptions:{queries:{retry:false}}});await React.act(()=>root!.render(<QueryClientProvider client={client}><TenantConfigurationRouter tenant={{id:'tenant-a',name:'Tenant A'}as any} onClose={()=>{}} onSaved={async()=>{}}/></QueryClientProvider>));await settle();await settle();return host;
}
it('migrada volta ao layout anterior e mantém política independente por ação explícita',async()=>{await view(true);expect(mocks.configuration).toHaveBeenCalledWith('tenant-a');expect(document.body.textContent).toContain('Módulos e limites individuais');expect(document.body.textContent).not.toContain('Política independente');await React.act(()=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Política de acesso')!.click());expect(document.body.textContent).toContain('Política independente');await React.act(()=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Sobrescritas individuais')!.click());await settle();expect(document.body.textContent).toContain('Módulos e limites individuais');});
it('legada preserva configuração existente e oferece política por ação explícita',async()=>{await view(false);expect(mocks.configuration).toHaveBeenCalledWith('tenant-a');expect(document.body.textContent).toContain('Política de acesso');expect(document.body.textContent).not.toContain('Política independente');});
it('falha de consulta da autoridade não cai no formulário legado',async()=>{await view(false,true);expect(document.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível identificar');expect(mocks.configuration).not.toHaveBeenCalled();expect(mocks.update).not.toHaveBeenCalled();});
