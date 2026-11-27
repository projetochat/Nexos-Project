// @vitest-environment jsdom
import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,afterEach} from 'vitest';
const state=vi.hoisted(()=>({permissions:[] as string[],roleKey:'agent',tab:undefined as string|undefined,navigate:vi.fn(),redirect:vi.fn((options:any)=>new Error(options.to)),routeConfig:null as any}));
vi.mock('@tanstack/react-router',()=>({Link:({children,to,...props}:any)=><a href={to} {...props}>{children}</a>,redirect:state.redirect,createFileRoute:()=>(config:any)=>{state.routeConfig=config;return {useSearch:()=>({tab:state.tab}),useNavigate:()=>state.navigate}}}));
vi.mock('@/lib/unified-session-runtime',()=>({usePresentedSession:(select:any)=>select({user:{permissions:state.permissions,roleKey:state.roleKey}})}));
vi.mock('@/components/app-shell',()=>({AppShell:({children}:any)=><main>{children}</main>,PageContainer:({children}:any)=><div>{children}</div>}));
vi.mock('@/components/element-dictionary',()=>({ElementDictionary:()=><div>Dicionário demonstrativo</div>}));
vi.mock('@/components/settings-hub',()=>({SettingsBackLink:()=><a href='/configuracoes'>Todas as configurações</a>}));
vi.mock('./configuracoes.empresa',()=>({EmpresaSettings:()=><div>Dados existentes da empresa</div>}));
vi.mock('./admin.configuracoes',()=>({PlatformSettingsContent:()=><div>Configurações existentes da plataforma</div>}));
import {CompanySettingsPage} from './cadastros_.empresa';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>|undefined;
afterEach(()=>{if(root)React.act(()=>root!.unmount());root=undefined;document.body.innerHTML='';state.tab=undefined;state.roleKey='agent';state.navigate.mockClear();});
async function render(permissions:string[],tab?:string){state.permissions=permissions;state.tab=tab;const host=document.createElement('div');document.body.append(host);root=createRoot(host);await React.act(()=>root!.render(<CompanySettingsPage/>));return host;}
it('apresenta conteúdo Empresa e retorno ao hub sem restaurar a navegação antiga',async()=>{const host=await render(['settings.manage','central.access','platform.settings.read']);expect(host.textContent).toContain('Dados existentes da empresa');expect(host.textContent).not.toContain('Configurações existentes da plataforma');expect(host.querySelector('aside')).toBeNull();expect(host.querySelector('a[href="/configuracoes"]')).not.toBeNull();});
it('monta somente o conteúdo Plataforma quando selecionado e autorizado',async()=>{const host=await render(['central.access','platform.settings.update'],'plataforma');expect(host.textContent).toContain('Configurações existentes da plataforma');expect(host.textContent).not.toContain('Dados existentes da empresa');});
it.each([{permissions:['settings.manage']},{permissions:['platform.settings.read']},{permissions:['central.access']}])('não monta a configuração Central sem os dois grants %j',async ({permissions})=>{const host=await render(permissions,'plataforma');expect(host.querySelector('#company-tab-plataforma')).toBeNull();expect(host.textContent).not.toContain('Configurações existentes da plataforma');expect(host.textContent).toContain('Seu perfil não possui acesso');});

it.each([{tab:undefined,to:'/configuracoes/empresa'},{tab:'plataforma',to:'/configuracoes/plataforma'},{tab:'elementos',to:'/configuracoes/dicionario-elementos'}])('redireciona o contexto legado $tab para caminho próprio',({tab,to})=>{
 state.redirect.mockClear();expect(()=>state.routeConfig.beforeLoad({search:{tab}})).toThrow(to);expect(state.redirect).toHaveBeenCalledWith({to,replace:true});
});
it('restringe o dicionário ao grant Central da raiz e configurações',async()=>{
 let host=await render(['settings.manage'],'elementos');expect(host.textContent).not.toContain('Dicionário demonstrativo');await React.act(()=>root!.unmount());root=undefined;document.body.innerHTML='';
 host=await render(['settings.manage','central.access'],'elementos');expect(host.textContent).toContain('Dicionário demonstrativo');
});
