import { Prisma } from "../generated/prisma";
export const commercialCustomerSelection = {
  id: true,
  name: true,
  document: true,
  phone: true,
  city: true,
  state: true,
  country: true,
  cityId: true,
  notes: true,
} satisfies Prisma.CustomerSelect;
export type CommercialClientSource = Prisma.CustomerCommercialProfileGetPayload<{
  include: { customer: { select: typeof commercialCustomerSelection } };
}>;
/** Compatibility DTO only: common fields are read from the canonical Customer. */
export function commercialCustomerView(profile: CommercialClientSource) {
  const { customer, ...commercial } = profile;
  return {
    ...customer,
    ...commercial,
    city: customer.city ?? "",
    state: customer.state ?? "",
    country: customer.country ?? "",
    rootCustomerLink: { customerId: profile.customerId, tenantId: profile.customerTenantId },
  };
}
export function nullableCommercialCustomerView(profile: CommercialClientSource | null | undefined) {
  return profile ? commercialCustomerView(profile) : null;
}
