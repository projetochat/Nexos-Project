CREATE TABLE trixus_chat_workspace.call_admissions (
 tenant_id TEXT NOT NULL,call_id TEXT NOT NULL,
 connection_id TEXT NOT NULL,protocol TEXT,instance_name TEXT NOT NULL,logo_url TEXT,
 decision TEXT NOT NULL DEFAULT 'INVITED' CHECK(decision IN ('INVITED','REQUESTED','APPROVED','REFUSED')),
 request_token_hash TEXT,revision INTEGER NOT NULL DEFAULT 1,requested_at TIMESTAMP(3),decided_at TIMESTAMP(3),
 PRIMARY KEY(tenant_id,call_id),
 FOREIGN KEY(tenant_id,call_id) REFERENCES public.native_calls("tenantId",id) ON DELETE CASCADE
);
INSERT INTO trixus_chat_workspace.call_admissions(tenant_id,call_id,connection_id,protocol,instance_name,logo_url,decision)
SELECT n."tenantId",n.id,c."connectionId",c.protocol,m.name,m."logoUrl",CASE WHEN n."guestJoinedAt" IS NOT NULL THEN 'APPROVED' ELSE 'INVITED' END
FROM public.native_calls n JOIN public.conversations c ON c.id=n."conversationId" AND c."tenantId"=n."tenantId" JOIN public.messaging_connections m ON m.id=c."connectionId" AND m."tenantId"=c."tenantId";
REVOKE ALL ON trixus_chat_workspace.call_admissions FROM PUBLIC;
