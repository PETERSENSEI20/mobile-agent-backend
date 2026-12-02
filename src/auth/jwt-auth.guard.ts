import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { isUUID } from 'class-validator';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';

export type AuthenticatedRequest = Request & { user: User };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly users: UsersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token, extra] = request.headers.authorization?.split(' ') ?? [];
    if (scheme?.toLowerCase() !== 'bearer' || !token || extra) throw new UnauthorizedException();
    let subject: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token, { algorithms: ['HS256'] });
      if (typeof payload.sub !== 'string' || !isUUID(payload.sub)) throw new Error('Invalid subject');
      subject = payload.sub;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
    const user = await this.users.findById(subject);
    if (!user) throw new UnauthorizedException('Invalid token');
    request.user = user;
    return true;
  }
}
