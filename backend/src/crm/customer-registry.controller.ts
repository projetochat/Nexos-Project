import { strictDto } from "../common/dto-validation";
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";
import { ListCustomersQueryDto } from "./dto/list-customers-query.dto";
import { CustomerBranchDto, CustomerDepartmentDto } from "./dto/customer-structure.dto";
import { CustomerRegistryService } from "./customer-registry.service";
@Controller("crm")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerRegistryController {
  constructor(
    @Inject(CustomerRegistryService) private readonly registry: CustomerRegistryService,
  ) {}
  @Get("customers")
  @RequirePermissions("contacts.read")
  async listCustomers(
    @Query(strictDto(ListCustomersQueryDto)) query: ListCustomersQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.listCustomers(query, current);
  }

  @Get("customers/:id")
  @RequirePermissions("contacts.read")
  async findCustomer(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.registry.findCustomer(id, current);
  }

  @Post("customers")
  @RequirePermissions("contacts.create")
  async createCustomer(
    @Body(strictDto(CreateCustomerDto)) dto: CreateCustomerDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.createCustomer(dto, current);
  }

  @Patch("customers/:id")
  @RequirePermissions("contacts.update")
  async updateCustomer(
    @Param("id") id: string,
    @Body(strictDto(UpdateCustomerDto)) dto: UpdateCustomerDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.updateCustomer(id, dto, current);
  }

  @Delete("customers/:id")
  @RequirePermissions("contacts.delete")
  async deleteCustomer(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.registry.deleteCustomer(id, current);
  }

  @Get("customers/:id/branches")
  @RequirePermissions("contacts.read")
  async listCustomerBranches(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.registry.listCustomerBranches(id, current);
  }

  @Post("customers/:id/branches")
  @RequirePermissions("contacts.create")
  async createCustomerBranch(
    @Param("id") id: string,
    @Body(strictDto(CustomerBranchDto)) dto: CustomerBranchDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.createCustomerBranch(id, dto, current);
  }

  @Patch("customers/:id/branches/:branchId")
  @RequirePermissions("contacts.update")
  async updateCustomerBranch(
    @Param("id") id: string,
    @Param("branchId") branchId: string,
    @Body(strictDto(CustomerBranchDto)) dto: CustomerBranchDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.updateCustomerBranch(id, branchId, dto, current);
  }

  @Delete("customers/:id/branches/:branchId")
  @RequirePermissions("contacts.delete")
  async deleteCustomerBranch(
    @Param("id") id: string,
    @Param("branchId") branchId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.deleteCustomerBranch(id, branchId, current);
  }

  @Get("customers/:id/departments")
  @RequirePermissions("contacts.read")
  async listCustomerDepartments(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.listCustomerDepartments(id, current);
  }

  @Post("customers/:id/departments")
  @RequirePermissions("contacts.create")
  async createCustomerDepartment(
    @Param("id") id: string,
    @Body(strictDto(CustomerDepartmentDto)) dto: CustomerDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.createCustomerDepartment(id, dto, current);
  }

  @Patch("customers/:id/departments/:departmentId")
  @RequirePermissions("contacts.update")
  async updateCustomerDepartment(
    @Param("id") id: string,
    @Param("departmentId") departmentId: string,
    @Body(strictDto(CustomerDepartmentDto)) dto: CustomerDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.updateCustomerDepartment(id, departmentId, dto, current);
  }

  @Delete("customers/:id/departments/:departmentId")
  @RequirePermissions("contacts.delete")
  async deleteCustomerDepartment(
    @Param("id") id: string,
    @Param("departmentId") departmentId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.registry.deleteCustomerDepartment(id, departmentId, current);
  }
}
