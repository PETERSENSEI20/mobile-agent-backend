import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

@Module({
  imports: [JwtModule.registerAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService) => ({
      secret: config.getOrThrow<string>('JWT_SECRET'),
      // No expiresIn: issued tokens deliberately have no exp claim.
      signOptions: { algorithm: 'HS256' as const },
    }),
  })],
  exports: [JwtModule],
})
export class AuthJwtModule {}
