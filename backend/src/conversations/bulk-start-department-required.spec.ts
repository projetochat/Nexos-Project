import 'reflect-metadata';import {it,expect,vi} from 'vitest';import {ConversationsController} from './conversations.controller';
it.each([{roleKey:'tenant_admin',favorite:'dep',expected:true},{roleKey:'agent',favorite:'dep',expected:false},{roleKey:'agent',favorite:null,expected:true},{roleKey:'agent',favorite:'missing',expected:true}])('reports explicit department requirement for $roleKey / $favorite',async({roleKey,favorite,expected})=>{
 const db={conversation:{findMany:vi.fn().mockResolvedValue([{connectionId:'connection'}])},department:{findMany:vi.fn().mockResolvedValue([{id:'dep',name:'Comercial',connections:[{connectionId:'connection'}]}])},tenantMembership:{findMany:vi.fn().mockResolvedValue([])}};
 const subject=new ConversationsController(db as never,{} as never,{} as never,{} as never,{} as never);
 vi.spyOn(subject as any,'buildBulkSelectionWhere').mockResolvedValue({});vi.spyOn(subject as any,'countTabs').mockResolvedValue({ativas:0,standby:0,fila:0,leads:1});vi.spyOn(subject as any,'resolveBulkConversationIds').mockResolvedValue(['conv']);
 const result=await subject.bulkOptions({tabs:['leads'],action:'start'},{tenantId:'tenant',roleKey,chatScopes:[{connectionId:'connection',departmentIds:['dep'],favoriteDepartmentId:favorite}]} as never);
 expect(result.departmentRequired).toBe(expected);
 expect(db.department.findMany.mock.calls[0][0].where.tenantId).toBe('tenant');
});
it('bulk self-start does not silently reuse an existing conversation department',async()=>{
 const tx={$queryRaw:vi.fn().mockResolvedValue([]),tenantSubscription:{findFirst:vi.fn().mockResolvedValue({compositionSnapshot:null})},conversation:{update:vi.fn()}};
 const db={$transaction:vi.fn(async(cb:any)=>cb(tx))};const subject=new ConversationsController(db as never,{} as never,{} as never,{} as never,{} as never);
 vi.spyOn(subject as any,'findVisibleConversation').mockResolvedValue({id:'conv',tenantId:'tenant',connectionId:'connection',departmentId:'old',protocol:'2026.001'});
 const existing=vi.spyOn(subject as any,'resolveAssignedDepartmentId');
 await expect(subject.assign('conv',{self:true},{tenantId:'tenant',membershipId:'member',roleKey:'tenant_admin'} as never,'bulk')).rejects.toThrow('Selecione um departamento');
 expect(existing).not.toHaveBeenCalled();expect(tx.conversation.update).not.toHaveBeenCalled();
});
