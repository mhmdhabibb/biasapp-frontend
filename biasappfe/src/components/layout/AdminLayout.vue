<script setup lang="ts">
import { useAuth } from "@/composables/useAuth";
import { useMasterStore } from "@/composables/useMasterStore";
import { useNavigationMenu } from "@/composables/useNavigationMenu";
import { prefetchRouteChunksWhenIdle } from "@/router";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import BottomNav from "./BottomNav.vue";
import Sidebar from "./Sidebar.vue";
import TopBar from "./TopBar.vue";

const route = useRoute();
const sidebarOpen = ref(false);

const { refreshIfStale, refreshOnly, getResourcesForPath, warmMenuResourcesWhenIdle } = useMasterStore();
const { currentUser } = useAuth();
const { accessibleItems } = useNavigationMenu();

let adminInterval: any = null;

const isTechnician = computed(() =>
  String(currentUser.value?.role || "").trim().toLowerCase() === "technician"
);
const windowWidth = ref(window.innerWidth);

const handleResize = () => {
  windowWidth.value = window.innerWidth;
};

const useMobileLayout = computed(() => {
  // Only use mobile app style if it's a technician AND the screen is small (phone/tablet portrait)
  return isTechnician.value && windowWidth.value <= 768;
});

function refreshActivePageResources(maxAgeMs = 0) {
  if (document.visibilityState !== "visible") return;
  const activeResources = getResourcesForPath(route.path);
  if (activeResources && activeResources.length > 0) {
    // maxAgeMs skips resources another poller (page/dashboard) just refreshed.
    void refreshOnly(activeResources, false, maxAgeMs);
  } else {
    void refreshIfStale(30000);
  }
}

function onDataMutated() {
  refreshActivePageResources(0);
}

onMounted(() => {
  window.addEventListener("resize", handleResize, { passive: true });
  // Polling silent setiap 30 detik agar data tetap sinkron tanpa membebani network
  adminInterval = setInterval(() => refreshActivePageResources(25000), 30000);
  document.addEventListener("visibilitychange", onVisibleTab);
  window.addEventListener("focus", onVisibleTab);
  window.addEventListener("bias:data-mutated", onDataMutated);
  // Warm the JS chunks + primary data of pages in this user's menu during idle
  // time so page-to-page navigation renders instantaneously without waiting.
  const menuPaths = accessibleItems.value.map((item: any) => item.route);
  prefetchRouteChunksWhenIdle(menuPaths);
  warmMenuResourcesWhenIdle(menuPaths);
});

// Route data loading is started by the router guard (router/index.ts) in
// parallel with the chunk download; no duplicate trigger is needed here.

onUnmounted(() => {
  window.removeEventListener("resize", handleResize);
  document.removeEventListener("visibilitychange", onVisibleTab);
  window.removeEventListener("focus", onVisibleTab);
  window.removeEventListener("bias:data-mutated", onDataMutated);
  if (adminInterval) clearInterval(adminInterval);
});

function onVisibleTab() {
  if (document.visibilityState === "visible") {
    void refreshIfStale(30000);
  }
}

const pageTitle = computed(() => {
  const titles: Record<string, string> = {
    "/superadmin/dashboard": "Superadmin Dashboard",
    "/master/users": "Users",
    "/master/roles": "Roles",
    "/master/permissions": "Permissions",
    "/master/modules": "Modules",
    "/master/system-settings": "System Settings",
    "/master/customers": "Customers",
    "/master/technicians": "Technicians",
    "/master/unit-types": "Unit Types",
    "/master/brands": "Brands",
    "/master/paper-size": "Paper Size",
    "/master/paper-type": "Paper Type",
    "/master/product-categories": "Items",
    "/master/uoms": "UOM",
    "/master/products": "Consumable / Sparepart",
    "/master/units": "Products",
    "/master/warranties": "Warranties",
    "/customer-service/contract-items": "Contract Items",
    "/customer-service/service-requests": "Services",
    "/customer-service/job-orders": "Job Orders",
    "/customer-service/service-reports": "Service Reports",
    "/customer-service/monitoring-service": "Monitoring Service",
    "/customer-service/surveys": "Survey",
    "/customer-service/standalone-service-history": "Service History Mandiri",
    "/customer-service/monthly-meter-readings": "Monthly Meter Readings",
    "/customer-service/sales": "Sales",
    "/customer-service/rental-invoices": "Rental Invoices",
    "/customer-service/sales-invoices": "Sales Invoices",
    "/customer-service/copier-reports" : "Copier Reports",
    "/customer-service/payments": "Payments",
    "/customer-service/warranty-claims": "Warranty Claims",
    "/customer-service/dashboard": "CS Dashboard",
    "/accounting/dashboard": "Accounting Dashboard",
    "/accounting/sparepart-requests": "Sparepart Requests (Procurement)",
    "/accounting/purchase-orders": "Request Form",
    "/accounting/delivery-orders": "Delivery Orders",
    "/technician/dashboard": "BIAS Technician",
    "/technician/call-services": "My Jobs",
    "/technician/maintenance": "Service Warranty",
    "/technician/sparepart-request": "Request Sparepart",
    "/technician/meter-readings": "Meter Readings",
    "/technician/service-history": "Service History",
    "/technician/standalone-service-history": "Service History Mandiri",
  };
  const exact = titles[route.path];
  if (exact) return exact;
  if (route.path.startsWith("/technician/call-services/")) return "My Jobs";
  if (route.path.startsWith("/technician/standalone-service-history/"))
    return "Service History Mandiri";
  return "BIAS App";
});
</script>

<template>
  <div :class="['admin-layout', { 'mobile-layout-wrapper': useMobileLayout }]">
    <!-- Desktop Sidebar: shown unless it's strictly in mobile layout mode -->
    <Sidebar
      v-if="!useMobileLayout || sidebarOpen"
      :open="sidebarOpen"
      @close="sidebarOpen = false"
    />

    <div
      class="admin-main"
      :class="{ 'mobile-app-container': useMobileLayout }"
    >
      <TopBar
        :title="pageTitle"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        :hideHamburger="false"
      />
      <main
        class="admin-content"
        :class="{ 'has-bottom-nav': useMobileLayout }"
      >
        <slot />
      </main>

      <!-- Mobile Bottom Navigation -->
      <BottomNav v-if="useMobileLayout" />
    </div>
  </div>
</template>

<style scoped>
.admin-layout {
  display: flex;
  height: 100vh;
  max-height: 100vh;
  overflow: hidden;
  background: var(--color-surface-raised, #f8fafc);
}

.admin-layout.mobile-layout-wrapper {
  background: var(--color-surface-raised, #f8fafc);
}

.admin-main {
  flex: 1;
  min-width: 0;
  height: 100vh;
  max-height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.admin-main.mobile-app-container {
  width: 100%;
  height: 100dvh;
  max-height: 100dvh;
  position: relative;
  background: var(--color-background, #f1f5f9);
  overflow: hidden;
  flex: none;
}

@media (min-width: 769px) {
  /* Desktop margin for Sidebar */
  .admin-layout:not(.mobile-layout-wrapper) .admin-main {
    margin-left: var(--sidebar-width);
  }
}

.admin-content {
  flex: 1;
  padding: var(--space-lg);
  overflow-y: auto;
}

@media (max-width: 768px) {
  .admin-content {
    padding: var(--space-base);
  }
}

.admin-main.mobile-app-container .admin-content {
  padding: 12px 16px;
  height: 100%;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.admin-main.mobile-app-container .admin-content.has-bottom-nav {
  padding-bottom: 80px;
}
</style>
