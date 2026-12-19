// Bộ chọn adapter cho bốn cổng. Mặc định luôn là bản cục bộ, không gọi mạng.
// Adapter ngoài chỉ bật khi có cờ cấu hình (và không bao giờ ở trình duyệt/bản public).
// Registry không đọc khoá API; adapter ngoài tự đọc khoá ở phía Vercel Function.

import { createLocalRouteProvider } from './route.ts';
import type { RouteGraph, RouteProvider } from './route.ts';
import { createLocalPaymentQR } from './payment-qr.ts';
import type { PaymentQR } from './payment-qr.ts';
import { createLocalNotifier } from './notifier.ts';
import type { Notifier } from './notifier.ts';
import { createLocalAssistant } from './assistant.ts';
import type { Assistant } from './assistant.ts';

export type PortName = 'route' | 'paymentQr' | 'notifier' | 'assistant';
export type PortSource = 'local' | 'external';
export type PortEnv = Record<string, string | undefined>;

export type PortAdapterOverrides = Partial<{
  route: RouteProvider;
  paymentQr: PaymentQR;
  notifier: Notifier;
  assistant: Assistant;
}>;

export type PortRegistryOptions = {
  env?: PortEnv;
  /** Adapter ngoài đã dựng sẵn (do Vercel Function nạp từ `integrations/<tên>/`). */
  adapters?: PortAdapterOverrides;
  /** Đồ thị đường cho RouteProvider cục bộ. */
  routeGraph?: RouteGraph;
  now?: () => Date;
};

export type PortRegistry = {
  route: RouteProvider;
  paymentQr: PaymentQR;
  notifier: Notifier;
  assistant: Assistant;
  externalEnabled: boolean;
  sources: Record<PortName, PortSource>;
  /** Cổng yêu cầu external nhưng bị hạ về local vì thiếu cờ bật. */
  ignoredExternal: PortName[];
};

export class PortConfigError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PortConfigError';
    this.code = code;
  }
}

export const PORT_ENV_KEYS: Record<PortName, string> = {
  route: 'SMTF_PORT_ROUTE',
  paymentQr: 'SMTF_PORT_PAYMENT_QR',
  notifier: 'SMTF_PORT_NOTIFIER',
  assistant: 'SMTF_PORT_ASSISTANT',
};

export const EXTERNAL_FLAG = 'SMTF_ENABLE_EXTERNAL_ADAPTERS';

function processEnv(): PortEnv {
  const runtime = (globalThis as { process?: { env?: PortEnv } }).process;
  return runtime?.env ?? {};
}

function hasBrowserGlobal(): boolean {
  return typeof (globalThis as { window?: unknown }).window !== 'undefined';
}

/** Cờ bật adapter ngoài; mặc định tắt và luôn tắt ở trình duyệt/bản public. */
export function isExternalAdaptersEnabled(env: PortEnv = processEnv()): boolean {
  if (hasBrowserGlobal()) return false;
  if (env.SMTF_RUNTIME === 'browser' || env.SMTF_RUNTIME === 'public') return false;
  const flag = (env[EXTERNAL_FLAG] ?? '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

function selectPortSource(name: PortName, env: PortEnv): 'local' | 'external' {
  const raw = (env[PORT_ENV_KEYS[name]] ?? 'local').trim().toLowerCase();
  if (raw === '' || raw === 'local') return 'local';
  if (raw === 'external') return 'external';
  throw new PortConfigError(
    'INVALID_PORT_SELECTION',
    `${PORT_ENV_KEYS[name]}="${env[PORT_ENV_KEYS[name]]}" không hợp lệ; chỉ nhận "local" hoặc "external".`,
  );
}

export function resolvePorts(options: PortRegistryOptions = {}): PortRegistry {
  const env = options.env ?? processEnv();
  const adapters = options.adapters ?? {};
  const externalEnabled = isExternalAdaptersEnabled(env);
  const ignoredExternal: PortName[] = [];
  const sources = {} as Record<PortName, PortSource>;

  const localRoute = createLocalRouteProvider(options.routeGraph ?? { edges: [] });
  const localPaymentQr = createLocalPaymentQR();
  const localNotifier = createLocalNotifier({ now: options.now });
  const localAssistant = createLocalAssistant();
  const localFor = (name: PortName): unknown => {
    switch (name) {
      case 'route': return localRoute;
      case 'paymentQr': return localPaymentQr;
      case 'notifier': return localNotifier;
      case 'assistant': return localAssistant;
      default: throw new PortConfigError('UNKNOWN_PORT', `Cổng không hợp lệ: ${String(name)}`);
    }
  };

  const pick = <T>(name: PortName, external: T | undefined): T => {
    const wanted = selectPortSource(name, env);
    if (wanted === 'external') {
      if (!externalEnabled) {
        ignoredExternal.push(name);
        sources[name] = 'local';
        return localFor(name) as T;
      }
      if (!external) {
        throw new PortConfigError(
          'MISSING_EXTERNAL_ADAPTER',
          `Cổng ${name} yêu cầu adapter ngoài nhưng chưa được đăng ký trong options.adapters.`,
        );
      }
      sources[name] = 'external';
      return external;
    }
    sources[name] = 'local';
    return localFor(name) as T;
  };

  return {
    route: pick<RouteProvider>('route', adapters.route),
    paymentQr: pick<PaymentQR>('paymentQr', adapters.paymentQr),
    notifier: pick<Notifier>('notifier', adapters.notifier),
    assistant: pick<Assistant>('assistant', adapters.assistant),
    externalEnabled,
    sources,
    ignoredExternal,
  };
}

/** Adapter ngoài có nên được phép tham gia test hợp đồng công khai. */
export function assertPublicDefaults(registry: PortRegistry): void {
  if (registry.externalEnabled || Object.values(registry.sources).some(source => source === 'external')) {
    throw new PortConfigError(
      'EXTERNAL_ENABLED_IN_PUBLIC',
      'Bản public phải tắt mọi adapter ngoài; chỉ dùng bản cục bộ.',
    );
  }
}
