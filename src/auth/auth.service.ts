import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hashSync } from 'bcryptjs';
import { UsersService } from '../users/users.service';
import { toUserResponse } from '../users/dto/user-response.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  private readonly dummyHash = hashSync('unused-dummy-password', 12);

  constructor(private readonly users: UsersService, private readonly jwt: JwtService) {}

  async login(dto: LoginDto) {
    const user = await this.users.findForLogin(dto.identifier);
    const matches = await compare(dto.password, user?.password ?? this.dummyHash);
    if (!user || !matches || Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return {
      accessToken: await this.jwt.signAsync({ sub: user.id }),
      tokenType: 'Bearer',
      user: toUserResponse(user),
    };
  }
}
