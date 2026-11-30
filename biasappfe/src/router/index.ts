import { useAuth } from "@/composables/useAuth";
import { useIsSuperadmin } from "@/composables/useHardDelete";
import { useMasterStore } from "@/composables/useMasterStore";
import { canView, routeNamesByMenuOrder } from "@/router/permission-map";
import {
  allowedRouteNamesByRole,
  homeRouteNameByRole,
  normalizeRole,
} from "@/router/role-access";
import { createRouter, createWebHistory, type RouteLocationNormalized } from "vue-router";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/login",
      name: "login",
      component: () => import("@/pages/LoginPage.vue"),
      meta: { requiresAuth: false },
    },
    {
      path: "/",
      redirect: () => {
        const { isAuthenticated, currentUser } = useAuth();
        if (!isAuthenticated.value) return "/login";
        if (useIsSuperadmin().value) return { name: "superadminDashboard" };
        const role = normalizeRole(currentUser.value?.role);
        const home = homeRouteNameByRole[role];
        return { name: home || "users" };
      },
    },
    {
      path: "/dashboard",
      name: "dashboard",
      redirect: () => {
        const { isAuthenticated, currentUser } = useAuth();
        if (!isAuthenticated.value) return "/login";
        if (useIsSuperadmin().value) return { name: "superadminDashboard" };
        const role = normalizeRole(currentUser.value?.role);
        const home = homeRouteNameByRole[role];
        return { name: home || "csDashboard" };
      },
    },
    {
      path: "/superadmin/dashboard",
      name: "superadminDashboard",
      meta: { superadminOnly: true },
      component: () => import("@/pages/superadmin/SuperadminDashboardPage.vue"),
    },
    {
      path: "/master/users",
      name: "users",
      component: () => import("@/pages/master/UsersPage.vue"),
    },
    {
      path: "/master/roles",
      name: "roles",
      component: () => import("@/pages/master/RolesPage.vue"),
    },
    {
      path: "/master/permissions",
      name: "permissions",
      component: () => import("@/pages/master/PermissionsPage.vue"),
    },
    {
      path: "/master/modules",
      name: "modules",
      component: () => import("@/pages/master/ModulesPage.vue"),
    },
    {
      path: "/master/customers",
      name: "customers",
      component: () => import("@/pages/master/CustomersPage.vue"),
    },
    {
      path: "/master/technicians",
      name: "technicians",
      component: () => import("@/pages/master/TechniciansPage.vue"),
    },
    {
      path: "/master/unit-types",
      name: "unitTypes",
      component: () => import("@/pages/master/UnitTypesPage.vue"),
    },
    {
      path: "/master/brands",
      name: "brands",
      component: () => import("@/pages/master/BrandsPage.vue"),
    },
    {
      path: "/master/paper-size",
      name: "paperSize",
      component: () => import("@/pages/master/PaperSizePage.vue"),
    },
    {
      path: "/master/paper-type",
      name: "paperType",
      component: () => import("@/pages/master/PaperTypePage.vue"),
    },
    {
      path: "/master/product-categories",
      name: "productCategories",
      component: () => import("@/pages/master/ProductCategoriesPage.vue"),
    },
    {
      path: "/master/uoms",
      name: "uoms",
      component: () => import("@/pages/master/UomPage.vue"),
    },
    {
      path: "/master/products",
      name: "products",
      component: () => import("@/pages/master/ProductPage.vue"),
    },
    {
      path: "/master/units",
      name: "units",
      component: () => import("@/pages/master/UnitPage.vue"),
    },
    {
      path: "/master/warranties",
      name: "warranties",
      component: () => import("@/pages/master/WarrantiesPage.vue"),
    },
    {
      path: "/master/excel-templates",
      name: "excelTemplates",
      component: () => import("@/pages/master/ExcelTemplatesPage.vue"),
    },
    {
      path: "/master/suppliers",
      name: "suppliers",
      component: () => import("@/pages/master/SuppliersPage.vue"),
    },
    {
      path: "/master/contracts",
      name: "contracts",
      component: () => import("@/pages/master/ContractsPage.vue"),
    },
    {
      path: "/master/system-settings",
      name: "systemSettings",
      component: () => import("@/pages/master/SystemSettingsPage.vue"),
    },
    {
      path: "/master/notifications",
      name: "notifications",
      component: () => import("@/pages/master/NotificationsPage.vue"),
    },
    {
      path: "/customer-service/contract-items",
      name: "contractItems",
      component: () => import("@/pages/customer-service/ContractItemsPage.vue"),
    },
    {
      path: "/customer-service/service-reports",
      name: "serviceReports",
      component: () =>
        import("@/pages/customer-service/ServiceReportsPage.vue"),
    },
    {
      path: "/customer-service/surveys",
      name: "surveys",
      component: () => import("@/pages/customer-service/SurveyPage.vue"),
    },
    {
      path: "/customer-service/standalone-service-history",
      name: "csStandaloneServiceHistory",
      component: () =>
        import("@/pages/customer-service/StandaloneServiceHistoryPage.vue"),
    },
    {
      path: "/customer-service/copier-reports",
      name: "copierReports",
      component: () => import("@/pages/customer-service/CopierReportsPage.vue"),
    },
    {
      path: "/customer-service/service-requests",
      name: "serviceRequests",
      component: () =>
        import("@/pages/customer-service/ServiceRequestsPage.vue"),
    },
    {
      path: "/customer-service/job-orders",
      name: "jobOrders",
      component: () => import("@/pages/customer-service/JobOrdersPage.vue"),
    },
    {
      path: "/customer-service/monthly-meter-readings",
      name: "monthlyMeterReadings",
      component: () =>
        import("@/pages/customer-service/MonthlyMeterReadingsPage.vue"),
    },
    {
      path: "/customer-service/atlas-great",
      name: "csAtlasGreat",
      component: () =>
        import("@/pages/customer-service/AtlasGreatReadingsPage.vue"),
    },
    {
      path: "/customer-service/rentals",
      name: "rentals",
      component: () => import("@/pages/customer-service/RentalsPage.vue"),
    },
    {
      path: "/customer-service/sales",
      name: "sales",
      component: () => import("@/pages/customer-service/SalesPage.vue"),
    },
    {
      path: "/customer-service/rental-invoices",
      name: "rentalInvoices",
      component: () =>
        import("@/pages/customer-service/RentalInvoicesPage.vue"),
    },
    {
      path: "/customer-service/sales-invoices",
      name: "salesInvoices",
      component: () => import("@/pages/customer-service/SalesInvoicesPage.vue"),
    },
    {
      path: "/customer-service/payments",
      name: "payments",
      component: () => import("@/pages/customer-service/PaymentsPage.vue"),
    },
    {
      path: "/customer-service/warranty-claims",
      name: "warrantyClaims",
      component: () =>
        import("@/pages/customer-service/WarrantyClaimsPage.vue"),
    },
    {
      path: "/customer-service/dashboard",
      name: "csDashboard",
      component: () => import("@/pages/customer-service/CSDashboardPage.vue"),
    },

    {
      path: "/customer-service/monitoring-service",
      name: "csMonitoringService",
      component: () =>
        import("@/pages/customer-service/MonitoringServicePage.vue"),
    },
    {
      path: "/customer-service/sparepart-request",
      name: "csSparepartRequest",
      component: () =>
        import("@/pages/customer-service/SparepartRequestPage.vue"),
    },
    {
      path: "/customer-service/maintenance",
      name: "csMaintenanceSchedules",
      component: () =>
        import("@/pages/customer-service/MaintenanceSchedulesPage.vue"),
    },
    {
      path: "/customer-service/indent",
      name: "csIndent",
      component: () => import("@/pages/customer-service/IndentPage.vue"),
    },
    {
      path: "/customer-service/delivery",
      name: "csDelivery",
      component: () =>
        import("@/pages/customer-service/DeliveryMonitoringPage.vue"),
    },

    // Accounting Routes
    {
      path: "/accounting/dashboard",
      name: "accDashboard",
      component: () => import("@/pages/accounting/AccDashboardPage.vue"),
    },
    {
      path: "/accounting/sparepart-requests",
      redirect: "/customer-service/service-reports",
    },
    {
      path: "/accounting/purchase-orders",
      name: "accPurchaseOrders",
      component: () => import("@/pages/accounting/AccPurchaseOrdersPage.vue"),
    },
    {
      path: "/accounting/delivery-orders",
      name: "accDeliveryOrders",
      component: () => import("@/pages/accounting/AccDeliveryOrdersPage.vue"),
    },
    {
      path: "/accounting/stock-control",
      name: "accStockControl",
      component: () => import("@/pages/accounting/StockControlPage.vue"),
      meta: { roles: ["accounting", "admin"] },
    },
    // Technician Routes
    {
      path: "/technician/dashboard",
      name: "techDashboard",
      component: () => import("@/pages/technician/TechDashboardPage.vue"),
    },
    {
      path: "/technician/call-services",
      name: "techCallServices",
      component: () => import("@/pages/technician/TechCallServicesPage.vue"),
    },
    {
      path: "/technician/call-services/:id",
      name: "techCallServiceDetail",
      component: () =>
        import("@/pages/technician/TechCallServiceDetailPage.vue"),
    },
    {
      path: "/technician/call-services/:id/service-report",
      name: "techFormServiceReport",
      component: () =>
        import("@/pages/technician/forms/TechFormServiceReportPage.vue"),
    },
    {
      path: "/technician/call-services/:id/technical-report",
      name: "techFormTechnicalReport",
      component: () =>
        import("@/pages/technician/forms/TechFormTechnicalReportPage.vue"),
    },
    {
      path: "/technician/call-services/:id/copier-report",
      name: "techFormCopierReport",
      component: () =>
        import("@/pages/technician/forms/TechFormCopierReportPage.vue"),
    },
    {
      path: "/technician/maintenance",
      name: "techMaintenance",
      component: () => import("@/pages/technician/TechMaintenancePage.vue"),
    },
    {
      path: "/technician/sparepart-request",
      name: "techSparepartRequest",
      component: () =>
        import("@/pages/technician/TechSparepartRequestPage.vue"),
    },
    {
      path: "/technician/meter-readings",
      name: "techMeterReadings",
      component: () => import("@/pages/technician/TechMeterReadingsPage.vue"),
    },
    {
      path: "/technician/service-history",
      name: "techServiceHistory",
      component: () => import("@/pages/technician/TechServiceHistoryPage.vue"),
    },
    {
      path: "/technician/standalone-service-history",
      name: "techStandaloneServiceHistory",
      component: () =>
        import("@/pages/technician/TechStandaloneServiceHistoryPage.vue"),
    },
    {
      path: "/technician/standalone-service-history/:id",
      name: "techStandaloneServiceHistoryDetail",
      component: () =>
        import("@/pages/technician/TechStandaloneServiceHistoryDetailPage.vue"),
    },
    // Shared Routes
    {
      path: "/shared/service-reports/:id",
      name: "sharedServiceReportView",
      component: () => import("@/pages/shared/ServiceReportViewPage.vue"),
    },
    // Verifikasi publik bukti pembayaran via QR struk (tanpa login)
    {
      path: "/verify-payment",
      name: "verifyPayment",
      component: () => import("@/pages/public/VerifyPaymentPage.vue"),
      meta: { requiresAuth: false, allowAuthenticated: true },
    },
  ],
});

router.beforeEach((to) => {
  const result = resolveAccess(to);
  // Start fetching the target page's data as soon as access is granted, in
  // parallel with downloading its lazy route chunk (previously this waited
  // for afterEach, i.e. until the chunk had finished loading).
  if (result === true && to.meta.requiresAuth !== false) {
    const { ensureResourcesLoaded } = useMasterStore();
    void ensureResourcesLoaded(to.path);
  }
  return result;
});

function resolveAccess(to: RouteLocationNormalized) {
  const { isAuthenticated, currentUser } = useAuth();
  const isSuperadmin = useIsSuperadmin();
  const role = normalizeRole(currentUser.value?.role);

  if (to.meta.requiresAuth === false) {
    if (isAuthenticated.value) {
      if (isSuperadmin.value) return { name: "superadminDashboard" };
      const home = homeRouteNameByRole[role];
      return { name: home || "users" };
    }
    return true;
  }

  if (!isAuthenticated.value) {
    return { name: "login" };
  }

  // Superadmin-only route gate
  if (to.meta?.superadminOnly && !isSuperadmin.value) {
    return { name: homeRouteNameByRole[role] || "csDashboard" };
  }

  // Role-locked meta routes (e.g. accounting only for stock control)
  if (to.meta?.roles && Array.isArray(to.meta.roles)) {
    if (!to.meta.roles.includes(role)) {
      return { name: homeRouteNameByRole[role] || "accDashboard" };
    }
  }

  // Role route allowlists (see role-access.ts). Admin/custom roles are unrestricted here.
  const allowed = allowedRouteNamesByRole[role];
  if (allowed && to.name && !allowed.includes(to.name as string)) {
    return { name: homeRouteNameByRole[role] };
  }

  // `view` gate: a page is only reachable when the role holds `<key>:view`
  // for the route's permission key (read alone unlocks the API only).
  // Superadmin bypasses; otherwise evaluate against the live permission list.
  const perms = currentUser.value?.permissions || [];
  const viewRole = isSuperadmin.value ? "admin" : role;
  if (!canView(to.name as string, perms, viewRole)) {
    const home = homeRouteNameByRole[role];
    if (home && home !== to.name && canView(home, perms, viewRole)) {
      return { name: home };
    }
    const fallback = routeNamesByMenuOrder.find(
      (name) => name !== to.name && canView(name, perms, viewRole),
    );
    if (fallback) return { name: fallback };
    // Nothing this role can view: stay put instead of looping.
    return true;
  }

  return true;
}

router.onError((err, to) => {
  const msg = String(err?.message || err || "");
  if (
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("Importing a module script failed") ||
    msg.includes("ChunkLoadError")
  ) {
    window.location.assign(to?.fullPath || "/");
  }
});

const prefetchedChunks = new Set<string>();

/** Download a route's lazy JS chunk ahead of time (no-op if already done). */
export function prefetchRouteChunk(path: string) {
  try {
    const resolved = router.resolve(path);
    for (const record of resolved.matched) {
      const key = String(record.name ?? record.path);
      if (prefetchedChunks.has(key)) continue;
      const loader = record.components?.default;
      if (typeof loader === "function" && !("setup" in loader) && !("render" in loader)) {
        prefetchedChunks.add(key);
        void (loader as () => Promise<unknown>)().catch(() => prefetchedChunks.delete(key));
      }
    }
  } catch {
    /* unknown route: ignore */
  }
}

/** Menu hover/focus intent: warm both the route chunk and its data. */
export function prefetchRoute(path: string) {
  prefetchRouteChunk(path);
  if (path === "/superadmin/dashboard") {
    void import("@/services/api").then(({ api }) => api.get("/dashboard/superadmin", false, true).catch(() => {}));
    return;
  }
  const { prefetchResourcesForPath } = useMasterStore();
  void prefetchResourcesForPath(path);
}

/**
 * After the first page is interactive, download the chunks of the pages the
 * user can actually open (sidebar menu) during browser idle time, so later
 * navigation does not wait for a network round-trip.
 */
export function prefetchRouteChunksWhenIdle(paths: string[], limit = 45) {
  if (typeof window === "undefined") return;
  const conn = (navigator as any).connection;
  if (conn?.saveData || /2g/.test(String(conn?.effectiveType || ""))) return;
  const queue = paths.filter(Boolean).slice(0, limit);
  const idle: (cb: () => void) => void =
    (window as any).requestIdleCallback
      ? (cb) => (window as any).requestIdleCallback(cb, { timeout: 2000 })
      : (cb) => setTimeout(cb, 250);
  const next = () => {
    const path = queue.shift();
    if (!path) return;
    prefetchRouteChunk(path);
    idle(next);
  };
  // Let the landing page's own data + chunk requests go first.
  setTimeout(() => idle(next), 1200);
}

export default router;
