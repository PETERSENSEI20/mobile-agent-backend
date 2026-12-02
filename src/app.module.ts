import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { validateEnvironment } from './config/environment';
import { databaseOptions } from './database/database-options';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => databaseOptions({
        DB_HOST: config.getOrThrow('DB_HOST'),
        DB_PORT: config.getOrThrow('DB_PORT'),
        DB_USERNAME: config.getOrThrow('DB_USERNAME'),
        DB_PASSWORD: config.getOrThrow('DB_PASSWORD'),
        DB_DATABASE: config.getOrThrow('DB_DATABASE'),
        DB_SSL: config.getOrThrow('DB_SSL'),
      }),
    }),
    UsersModule,
    AuthModule,
  ],
})
export class AppModule {}
