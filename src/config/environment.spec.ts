import { validateDatabaseEnvironment, validateEnvironment } from './environment';

describe('environment validation', () => {
  const env = {
    DB_HOST: 'localhost', DB_USERNAME: 'postgres', DB_PASSWORD: 'postgres',
    DB_DATABASE: 'mobile_agent', JWT_SECRET: '12345678',
  };
  it('parses ports and TLS flags', () => {
    expect(validateEnvironment({ ...env, DB_SSL: 'true', PORT: '3001' }))
      .toMatchObject({ PORT: 3001, DB_PORT: 5432, DB_SSL: true, JWT_SECRET: '12345678' });
  });
  it('rejects invalid or missing configuration', () => {
    for (const override of [{ JWT_SECRET: 'short' }, { DB_PASSWORD: '' }, { DB_PORT: 'invalid' }, { DB_SSL: 'yes' }, { PORT: 70000 }]) {
      expect(() => validateEnvironment({ ...env, ...override })).toThrow();
    }
  });
  it('allows migrations without an application JWT secret', () => {
    expect(validateDatabaseEnvironment({ ...env, JWT_SECRET: undefined })).toMatchObject({ DB_DATABASE: 'mobile_agent' });
  });
  it('allows the local frontend in development and requires explicit production origins', () => {
    expect(validateEnvironment(env).CORS_ORIGINS.split(',')).toEqual(['http://localhost:8080', 'http://127.0.0.1:8080', 'http://testpc.local:8080']);
    expect(validateEnvironment({ ...env, NODE_ENV: 'production' }).CORS_ORIGINS).toBe('');
    expect(validateEnvironment({ ...env, CORS_ORIGINS: 'https://example.com' }).CORS_ORIGINS).toBe('https://example.com');
  });
});
