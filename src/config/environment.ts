export function validateDatabaseEnvironment(env: Record<string, unknown>) {
  const required = (key: string): string => {
    const value = env[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} is required`);
    return value;
  };
  const ssl = env.DB_SSL ?? 'false';
  if (![true, false, 'true', 'false'].includes(ssl as string | boolean)) {
    throw new Error('DB_SSL must be true or false');
  }
  return {
    DB_HOST: required('DB_HOST'),
    DB_PORT: parsePort(env.DB_PORT ?? 5432, 'DB_PORT'),
    DB_USERNAME: required('DB_USERNAME'),
    DB_PASSWORD: required('DB_PASSWORD'),
    DB_DATABASE: required('DB_DATABASE'),
    DB_SSL: ssl === true || ssl === 'true',
  };
}

export function validateEnvironment(env: Record<string, unknown>) {
  const secret = env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.length < 8 || secret.startsWith('replace-this')) {
    throw new Error('JWT_SECRET must be at least 8 characters');
  }
  return {
    ...env,
    ...validateDatabaseEnvironment(env),
    PORT: parsePort(env.PORT ?? 3000, 'PORT'),
    JWT_SECRET: secret,
    CORS_ORIGINS: env.CORS_ORIGINS ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:8080'),
  };
}

function parsePort(value: unknown, name: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} must be a valid port`);
  return port;
}
