import { localFrontendOrigins } from './local-origins';
import { validateEnvironment } from './environment';

describe('Development LAN frontend origins', () => {
  it('allows only this computer’s private IPv4 origins and hostname on port 8080', () => {
    const origins = localFrontendOrigins({
      wifi: [{ family:'IPv4', address:'192.168.1.75', internal:false }],
      virtual: [{ family:'IPv4', address:'172.21.96.1', internal:false }],
      public: [{ family:'IPv4', address:'203.0.113.2', internal:false }],
      loopback: [{ family:'IPv4', address:'127.0.0.1', internal:true }],
      ipv6: [{ family:'IPv6', address:'::1', internal:false }],
    }, 'tespc');
    expect(origins).toEqual(['http://tespc:8080','http://tespc.local:8080','http://192.168.1.75:8080','http://172.21.96.1:8080']);
    expect(origins).not.toContain('*');
  });
  it('keeps production and explicit CORS lists from gaining automatic LAN origins', () => {
    const env = {DB_HOST:'localhost',DB_USERNAME:'postgres',DB_PASSWORD:'postgres',DB_DATABASE:'mobile_agent',JWT_SECRET:'test-secret'};
    expect(validateEnvironment(env).CORS_ALLOW_LOCAL_DEFAULTS).toBe(true);
    expect(validateEnvironment({...env,NODE_ENV:'production'}).CORS_ALLOW_LOCAL_DEFAULTS).toBe(false);
    expect(validateEnvironment({...env,CORS_ORIGINS:'https://app.example.com'}).CORS_ALLOW_LOCAL_DEFAULTS).toBe(false);
    expect(validateEnvironment({...env,CORS_ORIGINS:''}).CORS_ALLOW_LOCAL_DEFAULTS).toBe(false);
  });
});
