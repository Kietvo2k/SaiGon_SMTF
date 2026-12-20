import { describe, expect, it } from 'vitest';
import { apiUrl, resolveConfig } from './config';

describe('cấu hình web (M3-WIRE)', () => {
  it('mặc định cùng origin, không Firebase: chế độ Dữ liệu mẫu', () => {
    const config = resolveConfig({});
    expect(config.apiBase).toBe('');
    expect(config.useEmulator).toBe(false);
    expect(config.firebaseConfigured).toBe(false);
    expect(apiUrl('/payments', config)).toBe('/api/payments');
  });

  it('VITE_USE_EMULATOR=1 nối emulator demo-smtf với cổng mặc định hoặc cổng đổi', () => {
    const config = resolveConfig({ VITE_USE_EMULATOR: '1', VITE_EMULATOR_AUTH_PORT: '9399', VITE_EMULATOR_FIRESTORE_PORT: 'x' });
    expect(config.firebaseConfigured).toBe(true);
    expect(config.projectId).toBeNull();   // transport tự chọn project của emulator
    expect(config.emulatorPorts).toEqual({ auth: 9399, firestore: 8180, database: 9000 });
  });

  it('VITE_API_BASE bỏ dấu / cuối và đường dẫn luôn dạng /api/... không có v1', () => {
    const config = resolveConfig({ VITE_API_BASE: 'https://api.example.test/', VITE_FIREBASE_PROJECT_ID: 'proj' });
    expect(apiUrl('/commands', config)).toBe('https://api.example.test/api/commands');
    expect(apiUrl('/api/live', config)).toBe('https://api.example.test/api/live');
    expect(apiUrl('violations/VIO-1/transition', config)).not.toContain('/v1');
    expect(config.firebaseConfigured).toBe(true);
  });
});
