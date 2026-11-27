import "reflect-metadata";
import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { PERMISSIONS } from "../src/auth/permissions.constants";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const password = process.env.TRIXUS_MANUAL_TEST_PASSWORD;
  assert.ok(password && password.length >= 16);
  const client = new PrismaClient();
  try {
    await client.$transaction(
      async (db) => {
        const [marker] = await db.$queryRaw<
          Array<{ marker: string }>
        >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
        assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
        const fixtureKey = "manual_rehearsal_fixture:v1";
        const existing = await db.platformSetting.findUnique({ where: { key: fixtureKey } });
        if (existing) {
          console.log(
            JSON.stringify({
              result: "MANUAL_FIXTURE_ALREADY_EXISTS",
              fixture: existing.value,
              resetPerformed: false,
            }),
          );
          return;
        }
        assert.equal(await db.tenant.count({ where: { slug: { startsWith: "manual-" } } }), 0);
        assert.equal(await db.platformSetting.count({ where: { key: "root_tenant_registry" } }), 0);
        await db.permission.createMany({
          data: PERMISSIONS.map((id) => ({ id, description: id })),
          skipDuplicates: true,
        });
        const passwordHash = await hash(password!, 10);
        async function tenantFixture(slug: string, name: string, chat: boolean, root = false) {
          const tenant = await db.tenant.create({
            data: {
              slug,
              name,
              featureOverrides: { chat, tickets: true, subscriptions: true, campaigns: chat },
            },
          });
          const roles = await seedTenantRoles(db as never, tenant.id);
          const user = await db.user.create({
            data: {
              name: root ? "Operador Trixus de ensaio" : "Administrador de ensaio " + name,
              email: root ? "central@manual.trixus.invalid" : slug + "@manual.trixus.invalid",
              passwordHash,
              platformRole: root ? "ADMIN" : "USER",
            },
          });
          const membership = await db.tenantMembership.create({
            data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
          });
          await db.tenantOnboarding.create({
            data: {
              tenantId: tenant.id,
              status: chat ? "COMPLETED" : "PENDING",
              ...(chat ? { completedAt: new Date() } : {}),
            },
          });
          const features = Object.fromEntries(
            CONTROL_FEATURE_KEYS.map((key) => [
              key,
              key === "chat" || key === "campaigns" ? chat : true,
            ]),
          );
          const limits = Object.fromEntries(
            CONTROL_LIMIT_KEYS.map((key) => [key, key === "maxStorageBytes" ? 1000000000 : 1000]),
          );
          const plan = await db.plan.create({
            data: { code: "MANUAL-" + slug, name: "Licença sintética " + name, features, limits },
          });
          await db.tenantSubscription.create({
            data: {
              tenantId: tenant.id,
              planId: plan.id,
              status: "ACTIVE",
              currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
              featuresSnapshot: features,
              limitsSnapshot: limits,
            },
          });
          const department = await db.department.findFirstOrThrow({
            where: { tenantId: tenant.id },
          });
          const customer = await db.customer.create({
            data: {
              tenantId: tenant.id,
              name: "Cliente sintético " + name,
              email: "cliente-" + slug + "@manual.trixus.invalid",
            },
          });
          const branch = await db.customerBranch.create({
            data: {
              tenantId: tenant.id,
              customerId: customer.id,
              name: "Matriz de ensaio",
              city: "São Paulo",
              state: "SP",
            },
          });
          const customerDepartment = await db.customerDepartment.create({
            data: { tenantId: tenant.id, customerId: customer.id, name: "Atendimento de ensaio" },
          });
          const contact = await db.contact.create({
            data: {
              tenantId: tenant.id,
              customerId: customer.id,
              name: "Contato sintético " + name,
              phone: "551190000" + (root ? "0001" : chat ? "0002" : "0003"),
              normalizedPhone: "551190000" + (root ? "0001" : chat ? "0002" : "0003"),
            },
          });
          let conversationId: string | undefined;
          if (chat) {
            const connection = await db.messagingConnection.create({
              data: {
                tenantId: tenant.id,
                name: "Canal simulado " + name,
                providerType: "DEVELOPMENT",
                status: "CONNECTED",
                externalReference: "manual-" + randomUUID(),
              },
            });
            await db.departmentConnection.create({
              data: {
                tenantId: tenant.id,
                departmentId: department.id,
                connectionId: connection.id,
              },
            });
            const conversation = await db.conversation.create({
              data: { tenantId: tenant.id, contactId: contact.id, connectionId: connection.id },
            });
            conversationId = conversation.id;
            await db.message.create({
              data: {
                tenantId: tenant.id,
                conversationId: conversation.id,
                direction: "INBOUND",
                status: "DELIVERED",
                content:
                  "Olá! Esta conversa contém somente dados sintéticos para os testes manuais.",
              },
            });
          }
          return {
            tenantId: tenant.id,
            userId: user.id,
            membershipId: membership.id,
            email: user.email,
            departmentId: department.id,
            customerId: customer.id,
            contactId: contact.id,
            branchId: branch.id,
            customerDepartmentId: customerDepartment.id,
            conversationId,
          };
        }
        const root = await tenantFixture("manual-trixus", "Trixus", true, true);
        const alpha = await tenantFixture("manual-alpha", "Alfa Empresa de ensaio", true);
        const beta = await tenantFixture("manual-beta", "Beta Empresa sem Chat", false);
        await db.platformSetting.create({
          data: { key: "root_tenant_registry", value: { tenantId: root.tenantId } },
        });
        const limitedRole = await db.role.create({
          data: {
            tenantId: alpha.tenantId,
            key: "manual_limited",
            name: "Consulta limitada de ensaio",
          },
        });
        await db.rolePermission.createMany({
          data: ["contacts.read", "tickets.read", "dashboard.read"].map((permissionId) => ({
            roleId: limitedRole.id,
            permissionId,
          })),
        });
        const limited = await db.user.create({
          data: {
            email: "limitado@manual.trixus.invalid",
            name: "Atendente limitado de ensaio",
            passwordHash,
          },
        });
        await db.tenantMembership.create({
          data: { tenantId: alpha.tenantId, userId: limited.id, roleId: limitedRole.id },
        });
        const portalRole = await db.role.upsert({
          where: { tenantId_key: { tenantId: alpha.tenantId, key: "customer_portal" } },
          create: {
            tenantId: alpha.tenantId,
            key: "customer_portal",
            name: "Portal de ensaio",
            system: true,
          },
          update: {},
        });
        await db.rolePermission.createMany({
          data: ["tickets.read", "tickets.create", "tickets.update"].map((permissionId) => ({
            roleId: portalRole.id,
            permissionId,
          })),
          skipDuplicates: true,
        });
        const portals = [];
        for (const [id, profile] of [
          ["full", "FULL_ACCESS"],
          ["gerente", "MANAGER"],
          ["colaborador", "COLLABORATOR"],
        ] as const) {
          const email = id + "@manual.trixus.invalid";
          const user = await db.user.create({
            data: { email, name: "Portal sintético " + id, passwordHash },
          });
          const membership = await db.tenantMembership.create({
            data: { tenantId: alpha.tenantId, userId: user.id, roleId: portalRole.id },
          });
          const contact = await db.contact.create({
            data: {
              tenantId: alpha.tenantId,
              customerId: alpha.customerId,
              name: "Portal sintético " + id,
              email,
              phone: "551190001" + { full: "0001", gerente: "0002", colaborador: "0003" }[id],
              normalizedPhone:
                "551190001" + { full: "0001", gerente: "0002", colaborador: "0003" }[id],
            },
          });
          const access = await db.customerPortalAccess.create({
            data: {
              tenantId: alpha.tenantId,
              customerId: alpha.customerId,
              contactId: contact.id,
              userId: user.id,
              membershipId: membership.id,
              login: email,
              accessProfile: profile,
              branchId: alpha.branchId,
              departmentId: profile === "FULL_ACCESS" ? null : alpha.customerDepartmentId,
            },
          });
          portals.push({ email, profile, accessId: access.id, contactId: contact.id });
        }
        const fixture = {
          root,
          alpha,
          beta,
          limited: { email: limited.email },
          portals,
          scope: "Disposable synthetic identities only; no provider credentials or live deliveries",
        };
        await db.platformSetting.create({ data: { key: fixtureKey, value: fixture } });
        console.log(
          JSON.stringify({ result: "MANUAL_FIXTURE_CREATED", fixture, passwordPrinted: false }),
        );
      },
      { timeout: 30000 },
    );
  } finally {
    await client.$disconnect();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
