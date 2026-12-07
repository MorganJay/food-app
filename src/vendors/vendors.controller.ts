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
import { VendorLocationFilter } from './vendor-location-query';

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
  @ApiQuery({
    name: 'lat',
    required: false,
    type: Number,
    description: 'Latitude of the search center; required with lng',
  })
  @ApiQuery({
    name: 'lng',
    required: false,
    type: Number,
    description: 'Longitude of the search center; required with lat',
  })
  @ApiQuery({
    name: 'radius',
    required: false,
    type: Number,
    description:
      'Search radius in meters; defaults to 5000 when lat/lng are set',
  })
  @ApiResponse({ status: 200, description: 'Vendors list' })
  async listAll(
    @Query('skip') skip: string = '0',
    @Query('limit') limit: string = '20',
    @Query('sortBy') sortBy: string = 'avgRating',
    @Req() req,
    @Query('status') status?: string,
    @Query('lat') latitude?: string,
    @Query('lng') longitude?: string,
    @Query('radius') radius?: string,
  ) {
    const isVerified = this.parseVendorStatus(status);
    const locationFilter = this.parseLocationFilter(
      latitude,
      longitude,
      radius,
    );

    if (req.user?.role === UserRole.ADMIN) {
      return this.adminService.getAllVendors(
        parseInt(skip, 10),
        parseInt(limit, 10),
        sortBy,
        isVerified,
        locationFilter,
      );
    }

    return this.vendorsService.listAll(
      parseInt(skip, 10),
      parseInt(limit, 10),
      sortBy,
      isVerified,
      locationFilter,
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

  private parseLocationFilter(
    latitude?: string,
    longitude?: string,
    radius?: string,
  ): VendorLocationFilter | undefined {
    if (latitude === undefined && longitude === undefined) {
      if (radius !== undefined) {
        throw new BadRequestException(
          'lat and lng are required when radius is provided',
        );
      }
      return undefined;
    }

    if (latitude === undefined || longitude === undefined) {
      throw new BadRequestException('lat and lng must be provided together');
    }
    if (!latitude.trim() || !longitude.trim() || (radius && !radius.trim())) {
      throw new BadRequestException('Location parameters must be numbers');
    }

    const parsedLatitude = Number(latitude);
    const parsedLongitude = Number(longitude);
    const parsedRadius = radius === undefined ? 5000 : Number(radius);

    if (
      !Number.isFinite(parsedLatitude) ||
      parsedLatitude < -90 ||
      parsedLatitude > 90
    ) {
      throw new BadRequestException('lat must be a number between -90 and 90');
    }
    if (
      !Number.isFinite(parsedLongitude) ||
      parsedLongitude < -180 ||
      parsedLongitude > 180
    ) {
      throw new BadRequestException(
        'lng must be a number between -180 and 180',
      );
    }
    if (!Number.isFinite(parsedRadius) || parsedRadius <= 0) {
      throw new BadRequestException(
        'radius must be a positive number in meters',
      );
    }

    return {
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      radius: parsedRadius,
    };
  }
}
