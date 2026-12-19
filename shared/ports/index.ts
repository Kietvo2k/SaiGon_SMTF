// Xuất gọn mọi cổng, bản cục bộ, registry; contract theo namespace để tránh trùng tên runContractTests.
export * from './route.ts';
export * from './payment-qr.ts';
export * from './qr.ts';
export * from './notifier.ts';
export * from './assistant.ts';
export * from './registry.ts';
export * as routeContract from './route.contract.ts';
export * as paymentQrContract from './payment-qr.contract.ts';
export * as notifierContract from './notifier.contract.ts';
export * as assistantContract from './assistant.contract.ts';
