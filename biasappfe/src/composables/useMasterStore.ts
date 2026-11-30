// @ts-nocheck
import { useAuthStore } from "@/stores/auth.store";
import { useResourcesStore } from "@/stores/resources.store";
import { resources as rawResources } from "@/services/resource.service";
import type {
    Brand,
    ContractItem,
    Customer,
    DeliveryOrder,
    Indent,
    MonthlyMeterReading,
    Payment,
    ProcurementDeliveryOrder,
    Product,
    PurchaseOrder,
    RentalInvoice,
    Sale,
    SalesInvoice,
    ServiceReport,
    SparepartRequest,
    Technician,
    Unit,
    UnitType,
    Warranty,
    WarrantyClaim
} from "@/types";
import {
    isCopierOrPrinter,
    resolvePrintTech,
    formatProductDisplayName as utilFormatProductDisplayName,
    formatUnitDisplayName as utilFormatUnitDisplayName,
} from "@/utils/format";
import { invalidateCache } from "@/utils/requestCache";
import { reactive, ref, toRefs } from "vue";

const store = reactive({
  customers: [] as Customer[],
  technicians: [] as Technician[],
  brands: [] as Brand[],
  unitTypes: [] as UnitType[],
  units: [] as Unit[],
  products: [] as Product[],
  warranties: [] as Warranty[],

  contractItems: [] as ContractItem[],
  serviceRequests: [] as any[],
  jobOrders: [] as any[],
  serviceReports: [] as ServiceReport[],
  monthlyMeterReadings: [] as MonthlyMeterReading[],
  sales: [] as Sale[],
  rentalInvoices: [] as RentalInvoice[],
  salesInvoices: [] as SalesInvoice[],
  payments: [] as Payment[],
  warrantyClaims: [] as WarrantyClaim[],
  sparepartRequests: [] as SparepartRequest[],
  indents: [] as Indent[],
  rents: [] as any[],
  uoms: [] as any[],
  deliveryOrders: [] as DeliveryOrder[],
  purchaseOrders: [] as PurchaseOrder[],
  procurementDeliveryOrders: [] as ProcurementDeliveryOrder[],
});

const loadedResources = ref<Set<string>>(new Set());
let syncPromise: Promise<void> | null = null;
let syncing = false;
let lastFullSyncAt = 0;

// Per-resource freshness tracking. Previously only a (never-set) global
// timestamp existed, so every navigation to an already-loaded page re-fetched
// ALL of its resources with the cache bypassed. Now each resource remembers
// when it was last fetched and only stale ones are revalidated.
const resourceFetchedAt = new Map<string, number>();
// In-flight load per resource: concurrent callers (router guard, layout,
// page onMounted, hover-prefetch) share one request instead of stacking.
const pendingLoads = new Map<string, Promise<void>>();
const STALE_AFTER_MS = 30000;

function markFetched(names: string[]) {
  const now = Date.now();
  names.forEach((n) => {
    resourceFetchedAt.set(n, now);
    if (!loadedResources.value.has(n)) loadedResources.value.add(n);
  });
}

function isStale(name: string, maxAgeMs: number) {
  const at = resourceFetchedAt.get(name);
  return !at || Date.now() - at >= maxAgeMs;
}

function resetStoreState() {
  for (const key of Object.keys(store)) {
    if (Array.isArray((store as any)[key])) {
      (store as any)[key] = [];
    }
  }
  loadedResources.value = new Set();
  resourceFetchedAt.clear();
  pendingLoads.clear();
  lastFullSyncAt = 0;
}

if (typeof window !== "undefined") {
  window.addEventListener("bias:auth-logout", resetStoreState);
}

const CRITICAL_RESOURCES = [
  "customers",
  "technicians",
  "brands",
  "unitTypes",
  "units",
  "products",
  "warranties",
  "contractItems",
  "uoms",
] as const;

const PAGE_RESOURCE_MAP: Record<string, string[]> = {
  // Dashboards (All Roles)
  "/superadmin/dashboard": [],
  "/customer-service/dashboard": ["serviceRequests", "jobOrders", "serviceReports", "contractItems", "serviceSpareparts", "warrantyClaims", "rents"],
  "/accounting/dashboard": ["serviceSpareparts", "purchaseOrders", "deliveryOrders", "rentalInvoices", "salesInvoices"],
  "/technician/dashboard": ["jobOrders", "serviceReports", "technicians", "customers", "units", "sparepartRequests"],

  // Customer Service Operational Pages
  "/customer-service/rentals": ["rents", "rentalInvoices", "contractItems", "units", "customers", "products", "payments", "technicians", "deliveryOrders", "uoms", "brands", "unitTypes"],
  "/customer-service/rental-invoices": ["rentalInvoices", "payments", "contractItems", "customers", "units", "rents", "products", "brands", "unitTypes", "uoms"],
  "/customer-service/sales": ["sales", "customers", "units", "products", "brands", "unitTypes", "salesInvoices", "payments", "deliveryOrders"],
  "/customer-service/sales-invoices": ["salesInvoices", "sales", "customers", "units", "products", "brands", "unitTypes", "payments", "deliveryOrders"],
  "/customer-service/service-reports": ["serviceReports", "deliveryOrders", "jobOrders", "sparepartRequests", "purchaseOrders", "technicians", "units", "customers", "products", "brands", "unitTypes", "sales"],
  "/customer-service/contract-items": ["contractItems", "customers", "units", "brands", "unitTypes"],
  "/customer-service/job-orders": ["units", "brands", "unitTypes", "products", "technicians", "customers"],
  "/customer-service/service-requests": ["customers", "units", "sales", "deliveryOrders", "jobOrders", "serviceReports", "contractItems", "rents", "products", "brands", "unitTypes", "technicians"],
  "/customer-service/monthly-meter-readings": ["monthlyMeterReadings", "contractItems", "units", "customers", "serviceReports", "brands", "unitTypes"],
  "/customer-service/atlas-great": [],
  "/customer-service/payments": ["payments", "rentalInvoices", "salesInvoices", "customers"],
  "/customer-service/warranty-claims": ["warrantyClaims", "units", "customers", "warranties"],
  "/customer-service/sparepart-request": ["sparepartRequests", "serviceReports", "purchaseOrders", "units", "customers", "products"],
  "/customer-service/maintenance": ["serviceReports", "units", "technicians", "customers", "products", "sparepartRequests"],
  "/customer-service/indent": ["indents", "products", "suppliers"],
  "/customer-service/delivery": ["deliveryOrders", "purchaseOrders", "customers"],
  "/customer-service/call-service": ["serviceRequests", "jobOrders", "technicians", "customers", "units", "products"],
  "/customer-service/monitoring-service": ["serviceRequests", "jobOrders", "serviceReports", "deliveryOrders", "technicians", "customers", "units", "products"],
  "/customer-service/copier-reports": ["serviceReports", "jobOrders", "technicians", "contractItems", "units", "customers", "monthlyMeterReadings", "brands", "unitTypes", "products"],
  "/customer-service/standalone-service-history": ["deliveryOrders", "jobOrders", "technicians", "customers", "units", "brands", "unitTypes", "products", "sparepartRequests"],
  "/customer-service/surveys": ["customers", "units", "technicians"],

  // Shared Report Routes
  "/shared/service-reports": ["serviceReports", "jobOrders", "contractItems", "technicians", "units", "customers", "brands", "unitTypes", "products", "monthlyMeterReadings"],
  "/shared/service-reports/:id": ["serviceReports", "jobOrders", "contractItems", "technicians", "units", "customers", "brands", "unitTypes", "products", "monthlyMeterReadings"],

  // Accounting Operational Pages
  "/accounting/purchase-orders": ["purchaseOrders", "suppliers", "products"],
  "/accounting/delivery-orders": ["deliveryOrders", "purchaseOrders", "customers"],
  "/accounting/sparepart-requests": ["sparepartRequests", "purchaseOrders", "serviceReports", "technicians", "units", "customers", "products"],
  "/accounting/stock-control": [],

  // Technician Operational Pages
  "/technician/call-services/:id/copier-report": ["serviceReports", "contractItems", "monthlyMeterReadings", "units", "customers", "technicians", "paperSizes", "paperTypes", "jobOrders", "brands", "unitTypes"],
  "/technician/call-services/:id/service-report": ["serviceReports", "jobOrders", "technicians", "units", "customers", "products", "sparepartRequests", "brands", "unitTypes"],
  "/technician/call-services/:id/technical-report": ["serviceReports", "jobOrders", "technicians", "units", "customers", "products", "sparepartRequests", "brands", "unitTypes"],
  "/technician/call-services/:id": ["jobOrders", "serviceReports", "deliveryOrders", "technicians", "units", "customers", "products", "brands", "unitTypes"],
  "/technician/call-services": ["jobOrders", "deliveryOrders", "serviceReports", "technicians", "units", "customers", "products", "brands"],
  "/technician/maintenance": ["jobOrders", "serviceReports", "units", "technicians", "customers", "brands", "unitTypes", "products", "rents", "contractItems"],
  "/technician/sparepart-request": ["sparepartRequests", "serviceReports", "units", "products"],
  "/technician/meter-readings": ["monthlyMeterReadings", "contractItems", "units", "customers", "technicians", "serviceReports"],
  "/technician/service-history": ["serviceReports", "technicians", "units", "customers", "products", "sparepartRequests"],
  "/technician/standalone-service-history/:id": ["deliveryOrders", "jobOrders", "technicians", "customers", "units", "products", "brands", "unitTypes", "rents", "sales"],
  "/technician/standalone-service-history": ["deliveryOrders", "jobOrders", "technicians", "customers", "units", "products", "brands", "unitTypes", "rents", "sales"],

  // Master Data Pages
  "/master/users": ["users"],
  "/master/roles": ["roles"],
  "/master/permissions": ["permissions"],
  "/master/modules": ["modules"],
  "/master/customers": ["customers", "serviceReports", "deliveryOrders"],
  "/master/technicians": ["technicians"],
  "/master/unit-types": ["unitTypes"],
  "/master/brands": ["brands"],
  "/master/paper-size": ["paperSizes"],
  "/master/paper-type": ["paperTypes"],
  "/master/product-categories": ["productCategories"],
  "/master/uoms": ["uoms"],
  "/master/products": ["products"],
  "/master/units": ["units", "customers", "contractItems", "brands", "unitTypes"],
  "/master/warranties": ["warranties", "sales", "units", "products", "customers"],
  "/master/excel-templates": ["excelTemplates"],
  "/master/suppliers": ["suppliers"],
  "/master/contracts": ["contracts", "contractItems", "customers"],
  "/master/system-settings": ["systemSettings"],
  "/master/notifications": ["notifications"],
};

// Primary viewport resources: only the 0-4 resources required to paint the
// initial table/cards immediately. Remaining resources in PAGE_RESOURCE_MAP
// are deferred silently in Wave 2 so they never block sockets or skeletons.
const PAGE_PRIMARY_MAP: Record<string, string[]> = {
  "/superadmin/dashboard": [],
  "/customer-service/rentals": ["rents", "customers", "deliveryOrders"],
  "/customer-service/rental-invoices": ["rentalInvoices", "customers", "rents"],
  "/customer-service/sales": ["sales", "customers", "deliveryOrders"],
  "/customer-service/sales-invoices": ["salesInvoices", "customers", "sales"],
  "/customer-service/service-reports": ["serviceReports", "customers", "technicians", "units"],
  "/customer-service/contract-items": ["contractItems", "customers", "units"],
  "/customer-service/job-orders": ["technicians", "customers"],
  "/customer-service/service-requests": [],
  "/customer-service/monthly-meter-readings": ["monthlyMeterReadings", "contractItems", "customers", "units"],
  "/customer-service/sparepart-request": ["sparepartRequests", "customers", "products"],
  "/customer-service/maintenance": ["serviceReports", "customers", "technicians", "units"],
  "/customer-service/copier-reports": ["serviceReports", "customers", "technicians", "units"],
  "/customer-service/standalone-service-history": ["deliveryOrders", "jobOrders", "customers", "technicians"],
  "/customer-service/surveys": ["customers", "technicians"],
  "/accounting/sparepart-requests": ["sparepartRequests", "purchaseOrders", "customers"],
  "/technician/call-services": ["jobOrders", "deliveryOrders", "customers", "units"],
  "/technician/maintenance": ["jobOrders", "serviceReports", "customers", "units"],
  "/technician/service-history": ["serviceReports", "customers", "units"],
  "/master/customers": ["customers"],
  "/master/units": ["units", "brands", "unitTypes"],
  "/master/warranties": ["warranties", "customers", "units"],
};

export function useMasterStore() {
  const resources = useResourcesStore();
  const authStore = useAuthStore();

  function hasPerm(resourceName: string) {
    if (
      authStore.currentUser?.role === "admin" ||
      authStore.currentUser?.role === "superadmin"
    )
      return true;
    const perms = authStore.currentUser?.permissions || [];
    const resBase = resourceName
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .replace(/s/g, "");
    return perms.some((p) => {
      const pMod = p.split(":")[0].toLowerCase();
      const pBase = pMod.replace(/[^a-z]/g, "").replace(/s/g, "");
      return pBase === resBase;
    });
  }

  const safeFetch = (
    fetchPromise: Promise<any>,
    assignCallback: (items: any) => void,
  ) => {
    return fetchPromise
      .then((items) => {
        if (Array.isArray(items)) assignCallback(items);
      })
      .catch((err) => {
        console.warn("Failed to fetch data:", err);
      });
  };

  function buildSyncTasks(
    tracksLoading: boolean,
  ): Record<string, () => Promise<void>> {
    const DROPDOWN_LIMIT = 200;
    const fetchAll = (name: keyof typeof resources, limit?: number) =>
      tracksLoading
        ? resources.fetchAll(name, limit ? { limit } : undefined, true)
        : resources.fetchAllSilent(name, limit ? { limit } : undefined);
    const baseTasks: Record<string, () => Promise<void>> = {
      customers: () =>
        safeFetch(
          fetchAll("customers", DROPDOWN_LIMIT),
          (items) => (store.customers = items || []),
        ),
      technicians: () =>
        safeFetch(
          fetchAll("technicians", DROPDOWN_LIMIT),
          (items) => {
            store.technicians = (items || []).map((t: any) => ({
              ...t,
              name: t.name || t.user?.name || t.user?.username || "",
            }));
          },
        ),
      brands: () =>
        safeFetch(
          fetchAll("brands", DROPDOWN_LIMIT),
          (items) => (store.brands = items || []),
        ),
      unitTypes: () =>
        safeFetch(
          fetchAll("unitTypes", DROPDOWN_LIMIT),
          (items) => (store.unitTypes = items || []),
        ),
      units: () =>
        safeFetch(
          fetchAll("units", DROPDOWN_LIMIT),
          (items) => (store.units = items || []),
        ),
      products: () =>
        safeFetch(
          fetchAll("products", DROPDOWN_LIMIT),
          (items) => (store.products = items || []),
        ),
      warranties: () =>
        safeFetch(
          fetchAll("warranties", DROPDOWN_LIMIT),
          (items) => (store.warranties = items || []),
        ),
      contractItems: () =>
        safeFetch(
          fetchAll("contractItems", DROPDOWN_LIMIT),
          (items) => (store.contractItems = items || []),
        ),
      serviceReports: () =>
        safeFetch(
          fetchAll("serviceReports", DROPDOWN_LIMIT),
          (items) => (store.serviceReports = items || []),
        ),
      serviceRequests: () =>
        safeFetch(
          fetchAll("serviceRequests", DROPDOWN_LIMIT),
          (items) => (store.serviceRequests = items || []),
        ),
      jobOrders: () =>
        safeFetch(
          fetchAll("jobOrders", DROPDOWN_LIMIT),
          (items) => (store.jobOrders = items || []),
        ),
      monthlyMeterReadings: () =>
        safeFetch(
          fetchAll("monthlyMeterReadings", 1000),
          (items) => (store.monthlyMeterReadings = items || []),
        ),
      sales: () =>
        safeFetch(
          fetchAll("sales", DROPDOWN_LIMIT),
          (items) => (store.sales = items || []),
        ),
      rents: () =>
        safeFetch(
          fetchAll("rents", DROPDOWN_LIMIT),
          (items) => ((store as any).rents = items || []),
        ),
      rentals: () =>
        safeFetch(
          fetchAll("rents", DROPDOWN_LIMIT),
          (items) => ((store as any).rents = items || []),
        ),
      rentalInvoices: () =>
        safeFetch(
          fetchAll("rentalInvoices", 1000),
          (items) => (store.rentalInvoices = items || []),
        ),
      salesInvoices: () =>
        safeFetch(
          fetchAll("salesInvoices", DROPDOWN_LIMIT),
          (items) => (store.salesInvoices = items || []),
        ),
      payments: () =>
        safeFetch(
          fetchAll("payments", DROPDOWN_LIMIT),
          (items) => (store.payments = items || []),
        ),
      warrantyClaims: () =>
        safeFetch(
          fetchAll("warrantyClaims", DROPDOWN_LIMIT),
          (items) => (store.warrantyClaims = items || []),
        ),
      serviceSpareparts: () =>
        safeFetch(
          fetchAll("serviceSpareparts", DROPDOWN_LIMIT),
          (items) => (store.sparepartRequests = items || []),
        ),
      sparepartRequests: () =>
        safeFetch(
          fetchAll("serviceSpareparts", DROPDOWN_LIMIT),
          (items) => (store.sparepartRequests = items || []),
        ),
      purchaseOrders: () =>
        safeFetch(
          fetchAll("purchaseOrders", DROPDOWN_LIMIT),
          (items) => (store.purchaseOrders = items || []),
        ),
      deliveryOrders: () =>
        safeFetch(fetchAll("deliveryOrders", DROPDOWN_LIMIT), (items) => {
          const validItems = items || [];
          store.deliveryOrders = validItems;
          store.procurementDeliveryOrders = validItems.filter(
            (d: any) => d.purchase_order_id || d.do_type === "inbound",
          );
        }),
      suppliers: () =>
        safeFetch(
          fetchAll("suppliers", DROPDOWN_LIMIT),
          (items) => (store as any).suppliers = items || [],
        ),
      indents: () =>
        safeFetch(
          fetchAll("indents", DROPDOWN_LIMIT),
          (items) => (store.indents = items || []),
        ),
      uoms: () =>
        safeFetch(
          fetchAll("uoms", DROPDOWN_LIMIT),
          (items) => ((store as any).uoms = items || []),
        ),
    };

    return new Proxy(baseTasks, {
      get(target, prop: string) {
        if (prop in target) return (target as any)[prop];
        if (prop in rawResources) {
          return () =>
            safeFetch(
              fetchAll(prop as any, DROPDOWN_LIMIT),
              (items) => ((store as any)[prop] = items || []),
            );
        }
        return undefined;
      },
    });
  }

  function runSyncTasks(names: string[] | null, tracksLoading: boolean) {
    const registry = buildSyncTasks(tracksLoading);

    if (!names || names.length === 0) {
      const all = Object.values(registry) as Array<() => Promise<void>>;
      return Promise.all(all.map((task) => task())).then(() => {
        lastFullSyncAt = Date.now();
        markFetched(Object.keys(registry));
      });
    }

    // Execute all targeted tasks in parallel; reuse any load already in flight
    // for the same resource so duplicate triggers never stack requests.
    const promises = names.map((name) => {
      const existing = pendingLoads.get(name);
      if (existing) return existing;
      const task = registry[name];
      const p = (task ? task() : Promise.resolve())
        .then(() => markFetched([name]))
        .finally(() => pendingLoads.delete(name));
      pendingLoads.set(name, p);
      return p;
    });
    return Promise.all(promises).then(() => undefined);
  }

  function syncFromApi(force = false, tracksLoading = true) {
    return runSyncTasks(null, tracksLoading);
  }

  function loadCriticalResources(tracksLoading = true, force = false) {
    const notLoaded = force
      ? (CRITICAL_RESOURCES as unknown as string[])
      : (CRITICAL_RESOURCES as unknown as string[]).filter(
          (r) => !loadedResources.value.has(r),
        );
    if (notLoaded.length === 0) return Promise.resolve();
    return runSyncTasks(notLoaded, tracksLoading);
  }

  function loadResourcesForPage(path: string, tracksLoading = true) {
    let needed = PAGE_RESOURCE_MAP[path];
    if (!needed || needed.length === 0) {
      for (const [key, val] of Object.entries(PAGE_RESOURCE_MAP)) {
        if (path.startsWith(key)) {
          needed = val;
          break;
        }
      }
    }
    if (!needed || needed.length === 0) return Promise.resolve();
    const notLoaded = needed.filter((r) => !loadedResources.value.has(r));
    if (notLoaded.length === 0) return Promise.resolve();
    return runSyncTasks(notLoaded, tracksLoading);
  }

  function resolveMapKey(map: Record<string, string[]>, path: string): string | null {
    if (!path) return null;
    if (Object.prototype.hasOwnProperty.call(map, path)) return path;
    for (const key of Object.keys(map)) {
      if (key.includes(':')) {
        const regexStr = '^' + key.replace(/:[a-zA-Z0-9_]+/g, '[^/]+') + '$';
        if (new RegExp(regexStr).test(path)) return key;
      }
    }
    const sortedKeys = Object.keys(map)
      .filter((k) => !k.includes(':'))
      .sort((a, b) => b.length - a.length);
    for (const key of sortedKeys) {
      if (path.startsWith(key)) return key;
    }
    return null;
  }

  function getResourcesForPath(path: string): string[] {
    const key = resolveMapKey(PAGE_RESOURCE_MAP, path);
    return key ? PAGE_RESOURCE_MAP[key] : [];
  }

  function getPrimaryResourcesForPath(path: string): string[] {
    const pKey = resolveMapKey(PAGE_PRIMARY_MAP, path);
    if (pKey) return PAGE_PRIMARY_MAP[pKey];
    return getResourcesForPath(path);
  }

  function ensureResourcesLoaded(path: string) {
    const matchedKey = resolveMapKey(PAGE_RESOURCE_MAP, path);
    // Do NOT flood the network with 9 CRITICAL_RESOURCES when a page explicitly
    // manages its own endpoint (e.g. /superadmin/dashboard) or is unmapped.
    if (!matchedKey) return Promise.resolve();

    const allNeeded = PAGE_RESOURCE_MAP[matchedKey] || [];
    if (allNeeded.length === 0) return Promise.resolve();

    const primary = getPrimaryResourcesForPath(path);
    const primarySet = new Set(primary);
    const secondary = allNeeded.filter((r) => !primarySet.has(r));

    const primaryMissing = primary.filter((r) => !loadedResources.value.has(r));
    const secondaryMissing = secondary.filter((r) => !loadedResources.value.has(r));

    // Wave 1: Load ONLY primary viewport resources immediately so the table
    // renders in 1 round-trip without waiting on secondary modal dropdowns.
    const loadPromise = primaryMissing.length > 0
      ? runSyncTasks(primaryMissing, true)
      : Promise.resolve();

    // Wave 2: Defer secondary lookup resources silently (tracksLoading=false)
    // after Wave 1 settles + 180ms breathing room for the page's own endpoint.
    if (secondaryMissing.length > 0) {
      void loadPromise.finally(() => {
        setTimeout(() => {
          const stillMissing = secondaryMissing.filter(
            (r) => !loadedResources.value.has(r) && !pendingLoads.has(r),
          );
          if (stillMissing.length > 0) {
            void runSyncTasks(stillMissing, false);
          }
        }, 180);
      });
    }

    // Silently revalidate stale primary resources already in memory.
    const stalePrimary = primary.filter(
      (r) => loadedResources.value.has(r) && !pendingLoads.has(r) && isStale(r, STALE_AFTER_MS),
    );
    if (stalePrimary.length > 0) void refreshOnly(stalePrimary, false);

    return loadPromise;
  }

  /**
   * Background prefetch (e.g. on menu/card hover): warms ONLY the primary
   * viewport resources silently so the page renders instantaneously on click
   * without flooding sockets when hovering multiple links.
   */
  function prefetchResourcesForPath(path: string) {
    const primary = getPrimaryResourcesForPath(path);
    const notLoaded = primary.filter((r) => !loadedResources.value.has(r) && !pendingLoads.has(r));
    if (notLoaded.length === 0) return Promise.resolve();
    return runSyncTasks(notLoaded, false);
  }

  let idleWarmRunning = false;
  function warmMenuResourcesWhenIdle(paths: string[]) {
    if (typeof window === "undefined" || idleWarmRunning) return;
    const conn = (navigator as any).connection;
    if (conn?.saveData || /2g/.test(String(conn?.effectiveType || ""))) return;

    const seen = new Set<string>();
    const queue: string[] = [];
    for (const p of paths) {
      for (const r of getPrimaryResourcesForPath(p)) {
        if (!seen.has(r) && !loadedResources.value.has(r) && !pendingLoads.has(r)) {
          seen.add(r);
          queue.push(r);
        }
      }
    }
    if (queue.length === 0) return;

    idleWarmRunning = true;
    const schedule = (cb: () => void) => {
      if ("requestIdleCallback" in window) {
        (window as any).requestIdleCallback(cb, { timeout: 2500 });
      } else {
        setTimeout(cb, 300);
      }
    };

    const step = () => {
      if (!authStore.token) {
        idleWarmRunning = false;
        return;
      }
      const batch: string[] = [];
      while (queue.length > 0 && batch.length < 2) {
        const nextRes = queue.shift()!;
        if (!loadedResources.value.has(nextRes) && !pendingLoads.has(nextRes)) {
          batch.push(nextRes);
        }
      }
      if (batch.length === 0) {
        idleWarmRunning = false;
        return;
      }
      void runSyncTasks(batch, false).finally(() => {
        if (queue.length === 0) {
          idleWarmRunning = false;
          return;
        }
        setTimeout(() => schedule(step), 220);
      });
    };

    setTimeout(() => schedule(step), 1500);
  }

  function currentPathResources() {
    const route = typeof window !== 'undefined' ? window.location.pathname : '';
    return route ? getResourcesForPath(route) : [];
  }

  function refreshInBackground() {
    // Refresh only resources needed for current page instead of flooding all 25 resources across the browser socket pool
    const needed = currentPathResources();
    if (needed && needed.length > 0) {
      return refreshOnly(needed, true);
    }
    return Promise.resolve();
  }

  /**
   * Silent refresh of the given resources.
   * @param bypassCache drop the HTTP cache first (forces a network request)
   * @param maxAgeMs    when > 0, skip resources fetched more recently than this
   *                    (collapses overlapping pollers: layout, page, dashboard)
   */
  async function refreshOnly(names: string[], bypassCache = false, maxAgeMs = 0) {
    if (!names || names.length === 0) return refreshInBackground();
    const targets = maxAgeMs > 0 ? names.filter((n) => isStale(n, maxAgeMs)) : names;
    if (targets.length === 0) return;
    if (bypassCache) {
      targets.forEach((n) => invalidateCache(n));
    }
    const registry = buildSyncTasks(false);
    await Promise.all(
      targets.map((name) => {
        const task = registry[name];
        return (task ? task() : Promise.resolve()).then(() => markFetched([name]));
      }),
    );
  }

  function refreshIfStale(maxAgeMs = 30000) {
    const needed = currentPathResources();
    if (needed.length === 0) return Promise.resolve();
    return refreshOnly(needed, false, maxAgeMs);
  }

  // Fast Index Caches for O(1) lookups across all pages
  const customerIndex = new Map<string, Customer>();
  let lastCustArr: any = null;
  function getCustomerIndex() {
    if (store.customers !== lastCustArr) {
      customerIndex.clear();
      for (const c of (store.customers || [])) {
        if (c?.id != null) customerIndex.set(String(c.id).trim().toLowerCase(), c);
      }
      lastCustArr = store.customers;
    }
    return customerIndex;
  }

  const techIndex = new Map<string, Technician>();
  let lastTechArr: any = null;
  function getTechIndex() {
    if (store.technicians !== lastTechArr) {
      techIndex.clear();
      for (const t of (store.technicians || [])) {
        if (t?.id != null) techIndex.set(String(t.id).trim().toLowerCase(), t);
        if ((t as any)?.user_id != null) techIndex.set(String((t as any).user_id).trim().toLowerCase(), t);
      }
      lastTechArr = store.technicians;
    }
    return techIndex;
  }

  const unitIndex = new Map<string, Unit>();
  let lastUnitArr: any = null;
  function getUnitIndex() {
    if (store.units !== lastUnitArr) {
      unitIndex.clear();
      for (const u of (store.units || [])) {
        if (u?.id != null) unitIndex.set(String(u.id).trim().toLowerCase(), u);
      }
      lastUnitArr = store.units;
    }
    return unitIndex;
  }

  const productIndex = new Map<string, Product>();
  let lastProductArr: any = null;
  function getProductIndex() {
    if (store.products !== lastProductArr) {
      productIndex.clear();
      for (const p of (store.products || [])) {
        if (p?.id != null) productIndex.set(String(p.id).trim().toLowerCase(), p);
      }
      lastProductArr = store.products;
    }
    return productIndex;
  }

  const contractItemIndex = new Map<string, ContractItem>();
  let lastCIArr: any = null;
  function getContractItemIndex() {
    if (store.contractItems !== lastCIArr) {
      contractItemIndex.clear();
      for (const ci of (store.contractItems || [])) {
        if (ci?.id != null) contractItemIndex.set(String(ci.id).trim().toLowerCase(), ci);
      }
      lastCIArr = store.contractItems;
    }
    return contractItemIndex;
  }

  function findCustomer(id: number | string | null): Customer | undefined {
    if (id == null) return undefined;
    const str = String(id).trim().toLowerCase();
    const hit = getCustomerIndex().get(str);
    if (hit) return hit;
    return (store.customers || []).find((c) => String(c.id).trim().toLowerCase() === str);
  }

  function findTechnician(id: number | string | null): Technician | undefined {
    if (id == null) return undefined;
    const str = String(id).trim().toLowerCase();
    const hit: any = getTechIndex().get(str);
    if (hit) {
      if (!hit.name && hit.user?.name) hit.name = hit.user.name;
      return hit;
    }
    const found: any = (store.technicians || []).find(
      (t: any) =>
        String(t.id).trim().toLowerCase() === str ||
        String(t.user_id || "").trim().toLowerCase() === str,
    );
    if (found && !found.name && found.user?.name) {
      found.name = found.user.name;
    }
    return found;
  }

  function findUnit(id: number | string | null): Unit | undefined {
    if (id == null) return undefined;
    const str = String(id).trim().toLowerCase();
    const hit = getUnitIndex().get(str);
    if (hit) return hit;
    return (store.units || []).find((u) => String(u.id).trim().toLowerCase() === str);
  }

  function makeIdIndex<T extends { id?: any }>(getter: () => T[] | undefined) {
    const map = new Map<string, T>();
    let lastArr: T[] | undefined = undefined;
    return (id: number | string | null | undefined): T | undefined => {
      if (id == null) return undefined;
      const arr = getter() || [];
      if (arr !== lastArr) {
        map.clear();
        for (const item of arr) {
          if (item?.id != null) map.set(String(item.id).trim().toLowerCase(), item);
        }
        lastArr = arr;
      }
      return map.get(String(id).trim().toLowerCase());
    };
  }

  const lookupBrand = makeIdIndex<Brand>(() => store.brands);
  const lookupUnitType = makeIdIndex<UnitType>(() => store.unitTypes as UnitType[]);
  const lookupUom = makeIdIndex<any>(() => store.uoms);
  const lookupWarranty = makeIdIndex<Warranty>(() => store.warranties);
  const lookupServiceReport = makeIdIndex<ServiceReport>(() => store.serviceReports);
  const lookupSparepartRequest = makeIdIndex<SparepartRequest>(() => store.sparepartRequests);
  const lookupRentalInvoice = makeIdIndex<RentalInvoice>(() => store.rentalInvoices);
  const lookupSale = makeIdIndex<Sale>(() => store.sales);
  const lookupSalesInvoice = makeIdIndex<SalesInvoice>(() => store.salesInvoices);

  function findBrand(
    id: number | string | null | undefined,
  ): Brand | undefined {
    return lookupBrand(id);
  }

  function findUnitType(
    id: number | string | null | undefined,
  ): UnitType | undefined {
    return lookupUnitType(id);
  }

  function findProduct(id: number | string | null): Product | undefined {
    if (id == null) return undefined;
    const str = String(id).trim().toLowerCase();
    const hit = getProductIndex().get(str);
    if (hit) return hit;
    return (store.products || []).find((p) => String(p.id).trim().toLowerCase() === str);
  }

  function findUom(id: number | string | null): any | undefined {
    return lookupUom(id);
  }

  function findWarranty(id: number | string | null): Warranty | undefined {
    return lookupWarranty(id);
  }

  function findContractItem(
    id: number | string | null | undefined,
  ): ContractItem | undefined {
    if (id == null) return undefined;
    const str = String(id).trim().toLowerCase();
    const hit = getContractItemIndex().get(str);
    if (hit) return hit;
    return (store.contractItems || []).find((ci) => String(ci.id).trim().toLowerCase() === str);
  }

  function findServiceReport(
    id: number | string | null,
  ): ServiceReport | undefined {
    return lookupServiceReport(id);
  }

  function findSparepartRequest(
    id: number | string | null,
  ): SparepartRequest | undefined {
    return lookupSparepartRequest(id);
  }

  function findRentalInvoice(id: any): RentalInvoice | undefined {
    return lookupRentalInvoice(id);
  }

  function findSale(id: any): Sale | undefined {
    return lookupSale(id);
  }

  function findSalesInvoice(id: any): SalesInvoice | undefined {
    return lookupSalesInvoice(id);
  }

  function getUnitsByCustomer(customerId: number | string | null): Unit[] {
    if (!customerId) return [];
    const custIdStr = String(customerId).trim().toLowerCase();
    const unitIds = new Set<string>();

    // 1. From Rents / Rentals (Unit yang dirental customer)
    (store.rents || []).forEach((r: any) => {
      const rCust = String(r.customer_id || r.customer?.id || "").trim().toLowerCase();
      if (rCust === custIdStr) {
        if (Array.isArray(r.rental_items)) {
          r.rental_items.forEach((item: any) => {
            if (item.unit_id) unitIds.add(String(item.unit_id).toLowerCase());
          });
        }
      }
    });

    // 2. From Contract Items & Contracts
    (store.contractItems || []).forEach((c: any) => {
      const cCust = String(c.customer_id || c.contract?.customer_id || "").trim().toLowerCase();
      if (cCust === custIdStr && c.unit_id) {
        unitIds.add(String(c.unit_id).toLowerCase());
      }
    });

    // 3. From Delivery Orders
    (store.deliveryOrders || []).forEach((d: any) => {
      const dCust = String(d.customer_id || "").trim().toLowerCase();
      if (dCust === custIdStr) {
        if (d.unit_id) unitIds.add(String(d.unit_id).toLowerCase());
        if (Array.isArray(d.delivery_order_items)) {
          d.delivery_order_items.forEach((doi: any) => {
            if (doi.unit_id) unitIds.add(String(doi.unit_id).toLowerCase());
          });
        }
      }
    });

    // 4. From Service Reports
    (store.serviceReports || []).forEach((sr: any) => {
      const srCust = String(sr.customer_id || "").trim().toLowerCase();
      if (srCust === custIdStr && sr.unit_id) {
        unitIds.add(String(sr.unit_id).toLowerCase());
      }
    });

    // 5. From Sales
    (store.sales || []).forEach((s: any) => {
      const sCust = String(s.customer_id || "").trim().toLowerCase();
      if (sCust === custIdStr) {
        if (s.unit_id) unitIds.add(String(s.unit_id).toLowerCase());
        if (Array.isArray(s.sale_items)) {
          s.sale_items.forEach((si: any) => {
            if (si.unit_id) unitIds.add(String(si.unit_id).toLowerCase());
          });
        }
      }
    });

    if (unitIds.size === 0) return [];
    const allUnits = store.units || [];
    return allUnits.filter((u) => unitIds.has(String(u.id).toLowerCase()));
  }

  async function fetchUnitsByCustomer(customerId: number | string | null): Promise<Unit[]> {
    if (!customerId) return [];
    try {
      const { data } = await import('@/services/api').then(m => m.default.get(`/atlas-great/customer-units?customer_id=${customerId}`));
      const fetched = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
      if (fetched.length > 0) {
        const existingMap = new Map((store.units || []).map((u: any) => [String(u.id).toLowerCase(), u]));
        fetched.forEach((u: any) => {
          if (!existingMap.has(String(u.id).toLowerCase())) {
            store.units.push(u);
          }
        });
        return fetched;
      }
    } catch (e) {
      console.warn("fetchUnitsByCustomer fallback:", e);
    }
    return getUnitsByCustomer(customerId);
  }

  function getContractsByCustomer(
    customerId: number | string | null,
  ): ContractItem[] {
    if (!customerId) return [];
    const custIdStr = String(customerId);
    return (store.contractItems || []).filter((c) => {
      const cCustId = c.customer_id ? String(c.customer_id) : undefined;
      const cCustIdNested = c.contract?.customer_id
        ? String(c.contract.customer_id)
        : undefined;
      return cCustId === custIdStr || cCustIdNested === custIdStr;
    });
  }

  function getTechnicianIdByUser(
    userId: number | string | null,
  ): string | null {
    if (!userId) return null;
    const uidStr = String(userId);
    const tech = (store.technicians || []).find(
      (t: any) =>
        String(t.user_id || "") === uidStr ||
        (t.user && String(t.user.id || "") === uidStr),
    );
    return tech ? String(tech.id) : null;
  }

  function getServiceReportsByTechnician(
    technicianId: number | string | null,
  ): ServiceReport[] {
    if (!technicianId) return [];
    return (store.serviceReports || []).filter(
      (sr) => (sr.technician_id as any) == technicianId,
    );
  }

  function formatUnitDisplayName(u: any): string {
    return utilFormatUnitDisplayName(u, { findBrand, findUnitType });
  }

  function formatProductDisplayName(p: any): string {
    return utilFormatProductDisplayName(p, { findBrand });
  }

  return {
    ...toRefs(store),
    loadedResources,
    refresh: syncFromApi,
    refreshInBackground,
    refreshOnly,
    refreshIfStale,
    loadCriticalResources,
    loadResourcesForPage,
    ensureResourcesLoaded,
    prefetchResourcesForPath,
    warmMenuResourcesWhenIdle,
    findCustomer,
    findTechnician,
    findUnit,
    findBrand,
    findUnitType,
    findProduct,
    findUom,
    findWarranty,
    findContractItem,
    findServiceReport,
    findSparepartRequest,
    findRentalInvoice,
    findSale,
    findSalesInvoice,
    getUnitsByCustomer,
    fetchUnitsByCustomer,
    getContractsByCustomer,
    getTechnicianIdByUser,
    getServiceReportsByTechnician,
    formatUnitDisplayName,
    formatProductDisplayName,
    isCopierOrPrinter,
    resolvePrintTech,
    getResourcesForPath,
  };
}
