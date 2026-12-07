import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
  ApiBody,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  OptionalJwtAuthGuard,
} from '../auth/strategies/jwt.strategy';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../schemas/User.schema';
import { VendorsService } from './vendors.service';
import { UpdateVendorDto } from './dto/create-vendor.dto';
import {
  NinVerificationDto,
  VerifyNinDto,
} from './dto/nin-verification-vendor.dto';
import { OrdersService } from '../orders/orders.service';
import { AdminService } from '../admin/admin.service';

@ApiTags('Vendors')
@Controller('vendors')
export class VendorsController {
  constructor(
    private readonly vendorsService: VendorsService,
    private readonly ordersService: OrdersService,
    private readonly adminService: AdminService,
  ) {}

  @Post('orders/:id/preparing')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.VENDOR)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Mark an accepted order as being prepared' })
  async markOrderPreparing(@Param('id') id: string, @Req() req) {
    return this.ordersService.markPreparing(id, {
      sub: req.user.sub,
      role: req.user.role,
    });
  }

  @Post('orders/:id/ready-for-pickup')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.VENDOR)
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: 'Book delivery and mark a prepared order ready for pickup',
  })
  async markOrderReadyForPickup(@Param('id') id: string, @Req() req) {
    return this.ordersService.markReadyForPickup(id, {
      sub: req.user.sub,
      role: req.user.role,
    });
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: 'List vendors (paginated)',
    description:
      'Customers and unauthenticated callers see consumer-visible vendors. Administrators see all non-deleted vendors with management and payout details.',
  })
  @ApiQuery({ name: 'skip', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'sortBy', required: false, type: String })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['pending', 'verified'],
    description:
      'Filter by verification status. Administrators can see matching pending and verified vendors; public results remain consumer-visible only.',
  })
  @ApiResponse({ status: 200, description: 'Vendors list' })
  async listAll(
    @Query('skip') skip: string = '0',
    @Query('limit') limit: string = '20',
    @Query('sortBy') sortBy: string = 'avgRating',
    @Req() req,
    @Query('status') status?: string,
  ) {
    const isVerified = this.parseVendorStatus(status);

    if (req.user?.role === UserRole.ADMIN) {
      return this.adminService.getAllVendors(
        parseInt(skip, 10),
        parseInt(limit, 10),
        sortBy,
        isVerified,
      );
    }

    return this.vendorsService.listAll(
      parseInt(skip, 10),
      parseInt(limit, 10),
      sortBy,
      isVerified,
    );
  }

  @Get('metrics')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.VENDOR)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Get logged-in vendor statistics and earnings' })
  @ApiResponse({ status: 200, description: 'Vendor statistics retrieved' })
  async getVendorMetrics(@Req() req) {
    return this.vendorsService.getVendorMetrics(req.user.sub);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: 'Get vendor by ID',
    description:
      'Public vendor details are returned to customers and unauthenticated callers. Administrators receive full vendor management and payout details.',
  })
  @ApiResponse({ status: 200, description: 'Vendor details' })
  async findById(@Param('id') id: string, @Req() req) {
    if (req.user?.role === UserRole.ADMIN) {
      return this.adminService.getVendorById(id);
    }
    return this.vendorsService.findById(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Patch('profile')
  @Roles(UserRole.VENDOR)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Update vendor profile' })
  @ApiResponse({ status: 200, description: 'Vendor updated' })
  async update(@Body() updateData: UpdateVendorDto, @Req() req) {
    return this.vendorsService.updateProfile(req.user.sub, updateData);
  }

  @Post('nin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.VENDOR)
  @ApiBearerAuth('jwt')
  @ApiBody({
    description:
      'Submit NIN parameters and pre-uploaded verification image JSON objects containing url and publicId',
    type: NinVerificationDto,
  })
  @ApiOperation({ summary: 'Submit NIN verification data (pure JSON)' })
  async submitNin(@Req() req, @Body() dto: NinVerificationDto) {
    return this.vendorsService.submitNin(req.user.sub, dto);
  }

  @Post('verify-nin')
  @Roles(UserRole.ADMIN)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: 'Manually verify vendor NIN (Admin only)' })
  @ApiResponse({ status: 200, description: 'NIN verified successfully' })
  async verifyNin(@Body() dto: VerifyNinDto) {
    return this.vendorsService.verifyNin(dto.vendorId);
  }

  private parseVendorStatus(status?: string): boolean | undefined {
    if (status === undefined) return undefined;

    switch (status.toLowerCase()) {
      case 'pending':
        return false;
      case 'verified':
        return true;
      default:
        throw new BadRequestException(
          'status must be either pending or verified',
        );
    }
  }
}
