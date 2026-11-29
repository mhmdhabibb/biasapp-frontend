// Role-based access helpers shared by the router guard (index.ts) and
// Sidebar.vue so they never drift apart.
//
// Visibility philosophy (dynamic by permission):
//   - Every menu/route EXCEPT the items below is driven by the role's live
//     `<key>:view` permissions (see permission-map.ts). Granting/revoking a
//     `:view` permission in the backend immediately shows/hides the menu -
//     no frontend change needed, including for custom roles.
//   - Dashboards are pinned: each built-in role always keeps its own
//     dashboard (admin sees all three). They are never granted via permissions.
//   - Technician operational pages are role-locked: only the technician role
//     may open them; pages with a permission key also require `<key>:view`.
// Keep in sync when adding routes.
export const dashboardRouteNames: string[] = [
  "superadminDashboard",
  "csDashboard",
  "techDashboard",
  "accDashboard",
];

// Each built-in role always keeps its own dashboard in the sidebar
// (and may only open that dashboard).
export const dashboardRouteByRole: Record<string, string> = {
  customer_service: "csDashboard",
  admin_sales: "csDashboard",
  adminsales: "csDashboard",
  sales_admin: "csDashboard",
  sales: "csDashboard",
  accounting: "accDashboard",
  technician: "techDashboard",
};

// Technician operational pages (dashboards excluded - see above, shared pages
// excluded - open to every authenticated role). Only `technician` may open these.
// Pages with a permission key in permission-map.ts (e.g. techStandaloneServiceHistory)
// additionally require the matching `<key>:view` permission.
export const technicianOnlyRouteNames: string[] = [
  "techCallServices",
  "techCallServiceDetail",
  "techMaintenance",
  "techSparepartRequest",
  "techMeterReadings",
  "techServiceHistory",
  "techStandaloneServiceHistory",
  "techStandaloneServiceHistoryDetail",
  "techFormServiceReport",
  "techFormTechnicalReport",
  "techFormCopierReport",
];

export const allowedRouteNamesByRole: Record<string, string[]> = {
  technician: [
    ...technicianOnlyRouteNames,
    "techDashboard",
    "sharedServiceReportView",
  ],
};

// Role home routes used when a role hits a page it cannot access (or the login page while authed).
export const homeRouteNameByRole: Record<string, string> = {
  customer_service: "csDashboard",
  admin_sales: "csDashboard",
  adminsales: "csDashboard",
  sales_admin: "csDashboard",
  sales: "csDashboard",
  technician: "techDashboard",
  accounting: "accDashboard",
};

// Backend accepts both 'technician' and 'teknisi' (auth/service.go, user/service.go);
// role names may also arrive capitalized from the DB.
export function normalizeRole(role: string | null | undefined): string {
  const r = (role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (r === "superadmin") return "admin";
  if (r === "teknisi") return "technician";
  if (
    r === "cs" ||
    r === "customer_service" ||
    r === "customerservice" ||
    r === "customer_services" ||
    r === "admin_sales" ||
    r === "adminsales" ||
    r === "sales_admin" ||
    r === "sales"
  ) {
    return "customer_service";
  }
  if (r === "akuntansi") return "accounting";
  return r;
}
