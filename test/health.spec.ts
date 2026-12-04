import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { HealthController } from '../src/health.controller';
import { configureApp } from '../src/setup';

describe('Public backend liveness', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [HealthController] }).compile();
    app = module.createNestApplication(); configureApp(app); await app.init();
  });
  afterAll(async () => app?.close());
  it('identifies the backend without authentication or database queries', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200)
      .expect('Cache-Control','no-store').expect({ status:'ok', service:'mobile-agent-backend' });
  });
});
