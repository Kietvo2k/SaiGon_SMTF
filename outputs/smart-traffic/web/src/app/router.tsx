import { createBrowserRouter, type RouteObject } from 'react-router';

function RouteLoading() {
  return <p role="status" className="p-6 text-sm text-muted-foreground">Đang tải…</p>;
}

// Mỗi route con tự tải mã của mình bằng dynamic import qua API lazy của react-router.
export const routes: RouteObject[] = [
  {
    path: '/',
    lazy: () => import('../routes/root'),
    HydrateFallback: RouteLoading,
    children: [
      { index: true, lazy: () => import('../routes/landing') },
      { path: 'citizen/map', lazy: () => import('../routes/citizen/map/MapPage') },
      { path: 'citizen/*', lazy: () => import('../routes/citizen') },
      { path: 'officer/*', lazy: () => import('../routes/officer') },
      { path: 'admin/*', lazy: () => import('../routes/admin/AdminApp') },
      { path: '3d', lazy: () => import('../routes/three-d') },
      { path: '*', lazy: () => import('../routes/not-found') }
    ]
  }
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
