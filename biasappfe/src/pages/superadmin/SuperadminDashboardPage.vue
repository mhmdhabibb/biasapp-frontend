<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '@/services/api'
import DashboardSkeleton from '@/components/ui/DashboardSkeleton.vue'
import type { SuperadminDashboardStats } from '@/types'
import { getCached } from '@/utils/requestCache'

let lastSuperadminStats: SuperadminDashboardStats | null = null

const router = useRouter()
const initialCached =
  lastSuperadminStats ??
  ((getCached<any>('GET:/dashboard/superadmin')?.data ?? null) as SuperadminDashboardStats | null)

const isLoading = ref(!initialCached)
const isRefreshing = ref(false)
const errorMessage = ref('')
const stats = ref<SuperadminDashboardStats | null>(initialCached)

async function fetchStats(silent = false) {
  if (!silent && !stats.value) isLoading.value = true
  else isRefreshing.value = true
  errorMessage.value = ''
  try {
    const res = await api.get<{ data: SuperadminDashboardStats }>(
      '/dashboard/superadmin',
      !silent && !stats.value,
      !silent,
    )
    const next = (res as any)?.data ?? (res as any) ?? null
    if (next) {
      stats.value = next
      lastSuperadminStats = next
    }
  } catch (err: any) {
    if (!stats.value) {
      errorMessage.value = err?.message || 'Gagal memuat statistik Superadmin Dashboard.'
    }
  } finally {
    isLoading.value = false
    isRefreshing.value = false
  }
}

let refreshTimer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  void fetchStats(Boolean(stats.value))
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void fetchStats(true)
  }, 30000)
})

onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer)
})

const md = computed(() => stats.value?.master_data)
const svc = computed(() => stats.value?.service)

function pct(part: number, total: number): number {
  if (!total) return 0
  return Math.round((part / total) * 100)
}

const serviceCompletionRate = computed(() => {
  const sr = svc.value?.service_reports
  if (!sr || sr.total === 0) return 0
  return pct(sr.completed, sr.total)
})

const joCompletionRate = computed(() => {
  const jo = svc.value?.job_orders
  if (!jo || jo.total === 0) return 0
  return pct(jo.completed, jo.total)
})

const trendItems = computed(() => svc.value?.monthly_trend || [])

const sixMonthActivityTotal = computed(() =>
  trendItems.value.reduce(
    (sum, m) => sum + (m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0),
    0,
  ),
)

const maxTrendStack = computed(() => {
  let max = 1
  for (const m of trendItems.value) {
    const sum = (m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0)
    if (sum > max) max = sum
  }
  return max
})

function stackSegmentHeight(val: number): string {
  if (!val || val <= 0) return '0px'
  const px = Math.max(8, Math.round((val / maxTrendStack.value) * 136))
  return `${px}px`
}

const unitStatusBars = computed(() => {
  const u = md.value?.units
  if (!u) return []
  return [
    { label: 'Available', value: u.available, color: '#10b981' },
    { label: 'Rented', value: u.rented, color: '#4f46e5' },
    { label: 'Sold', value: u.sold, color: '#0ea5e9' },
    { label: 'Service Warranty', value: u.maintenance, color: '#f59e0b' },
    { label: 'Broken', value: u.broken, color: '#ef4444' },
    { label: 'Lock', value: u.lock, color: '#64748b' },
  ]
})

const jobTypeBars = computed(() => {
  const bt = svc.value?.job_orders?.by_type
  if (!bt) return []
  return [
    { label: 'Service', value: bt.service },
    { label: 'Delivery', value: bt.delivery },
    { label: 'Copier Visit', value: bt.visit },
    { label: 'Service Warranty', value: bt.maintenance },
    { label: 'Survey', value: bt.survey },
  ]
})

const maxJobTypeValue = computed(() =>
  Math.max(1, ...jobTypeBars.value.map((b) => b.value)),
)

const peakJobTypeIndex = computed(() => {
  let bestIdx = 0
  let bestVal = -1
  jobTypeBars.value.forEach((b, idx) => {
    if (b.value > bestVal) {
      bestVal = b.value
      bestIdx = idx
    }
  })
  return bestIdx
})

function verticalBarHeight(val: number): string {
  if (!val || val <= 0) return '10%'
  return `${Math.max(14, Math.round((val / maxJobTypeValue.value) * 100))}%`
}

// Regular & Emergency dihilangkan, Maintenance diganti menjadi Service Warranty
const reportTypeItems = computed(() => {
  const bt = svc.value?.service_reports?.by_type
  if (!bt) return []
  return [
    { label: 'Repair', value: bt.repair },
    { label: 'Service Warranty', value: bt.maintenance },
    { label: 'Installation', value: bt.installation },
    { label: 'Meter Reading', value: bt.meter_reading },
    { label: 'Copier Visit', value: bt.copier },
    { label: 'Delivery', value: bt.delivery },
  ]
})

const srActiveCount = computed(() => {
  const sr = svc.value?.service_reports
  if (!sr) return 0
  return (sr.assigned || 0) + (sr.in_progress || 0)
})

const srPendingDraftCount = computed(() => {
  const sr = svc.value?.service_reports
  if (!sr) return 0
  return (sr.draft || 0) + (sr.pending || 0)
})

// Semi-donut SVG arc segments (circumference of half circle with r=76 is PI * 76 ≈ 238.76)
const SEMI_ARC_LEN = Math.PI * 76
const reportArcSegments = computed(() => {
  const sr = svc.value?.service_reports
  const total = Math.max(1, (sr?.completed || 0) + srActiveCount.value + srPendingDraftCount.value + (sr?.cancelled || 0))
  const completedLen = ((sr?.completed || 0) / total) * SEMI_ARC_LEN
  const activeLen = (srActiveCount.value / total) * SEMI_ARC_LEN
  const pendingLen = (srPendingDraftCount.value / total) * SEMI_ARC_LEN
  return {
    completedDash: `${completedLen} ${SEMI_ARC_LEN * 2}`,
    activeDash: `${activeLen} ${SEMI_ARC_LEN * 2}`,
    activeOffset: -completedLen,
    pendingDash: `${pendingLen} ${SEMI_ARC_LEN * 2}`,
    pendingOffset: -(completedLen + activeLen),
  }
})

const moduleOverviewRows = computed(() => {
  const p = md.value?.products
  const t = md.value?.technicians
  const c = md.value?.contracts
  const w = md.value?.warranties
  const s = svc.value
  const doDone = (s?.delivery_orders.delivered || 0) + (s?.delivery_orders.completed || 0)

  return [
    {
      name: 'Consumable / Sparepart',
      group: 'Sales',
      detail: `In Stock: ${p?.in_stock ?? 0} · Low/Out: ${p?.low_or_out_of_stock ?? 0}`,
      rate: pct(p?.in_stock || 0, p?.total || 0),
      total: p?.total ?? 0,
      color: '#4f46e5',
      bg: '#eef2ff',
      icon: 'box',
      route: '/master/products',
    },
    {
      name: 'Contract & Items',
      group: 'Rental & Contracts',
      detail: `Active: ${c?.active ?? 0} · Expired: ${c?.expired ?? 0}`,
      rate: pct(c?.active || 0, c?.total || 0),
      total: c?.total ?? 0,
      color: '#6366f1',
      bg: '#eef2ff',
      icon: 'clipboard',
      route: '/customer-service/contract-items',
    },
    {
      name: 'Rentals',
      group: 'Rental & Contracts',
      detail: `Active: ${s?.rentals.active ?? 0} · Completed: ${s?.rentals.completed ?? 0}`,
      rate: pct(s?.rentals.active || 0, s?.rentals.total || 0),
      total: s?.rentals.total ?? 0,
      color: '#0ea5e9',
      bg: '#e0f2fe',
      icon: 'layers',
      route: '/customer-service/rentals',
    },
    {
      name: 'Warranties',
      group: 'Sales',
      detail: `Active: ${w?.active ?? 0} · Claimed: ${w?.claimed ?? 0}`,
      rate: pct(w?.active || 0, w?.total || 0),
      total: w?.total ?? 0,
      color: '#10b981',
      bg: '#ecfdf5',
      icon: 'shield',
      route: '/master/warranties',
    },
    {
      name: 'Warranty Claims',
      group: 'Services',
      detail: `Pending: ${s?.warranty_claims.pending ?? 0} · Completed: ${s?.warranty_claims.completed ?? 0}`,
      rate: pct(s?.warranty_claims.completed || 0, s?.warranty_claims.total || 0),
      total: s?.warranty_claims.total ?? 0,
      color: '#f59e0b',
      bg: '#fef3c7',
      icon: 'alert',
      route: '/customer-service/warranty-claims',
    },
    {
      name: 'Survey',
      group: 'Services',
      detail: `Pending: ${s?.surveys.pending ?? 0} · Completed: ${s?.surveys.completed ?? 0}`,
      rate: pct(s?.surveys.completed || 0, s?.surveys.total || 0),
      total: s?.surveys.total ?? 0,
      color: '#06b6d4',
      bg: '#cffafe',
      icon: 'pin',
      route: '/customer-service/surveys',
    },
    {
      name: 'Sparepart Requests',
      group: 'Services',
      detail: `Pending: ${s?.sparepart_requests.pending ?? 0} · Completed: ${s?.sparepart_requests.completed ?? 0}`,
      rate: pct(s?.sparepart_requests.completed || 0, s?.sparepart_requests.total || 0),
      total: s?.sparepart_requests.total ?? 0,
      color: '#8b5cf6',
      bg: '#f3e8ff',
      icon: 'tool',
      route: '/customer-service/sparepart-request',
    },
    {
      name: 'Delivery Orders',
      group: 'Finance & Logistics',
      detail: `Pending: ${s?.delivery_orders.pending ?? 0} · Delivered: ${doDone}`,
      rate: pct(doDone, s?.delivery_orders.total || 0),
      total: s?.delivery_orders.total ?? 0,
      color: '#14b8a6',
      bg: '#ccfbf1',
      icon: 'truck',
      route: '/accounting/delivery-orders',
    },
    {
      name: 'Technicians',
      group: 'Master Data',
      detail: `Available: ${t?.available ?? 0} · Inactive: ${t?.inactive ?? 0}`,
      rate: pct(t?.available || 0, t?.total || 0),
      total: t?.total ?? 0,
      color: '#059669',
      bg: '#d1fae5',
      icon: 'users',
      route: '/master/technicians',
    },
  ]
})

const referenceMasterCards = computed(() => {
  const r = md.value?.reference
  if (!r) return []
  return [
    { label: 'Items', count: r.product_categories, route: '/master/product-categories' },
    { label: 'Brands', count: r.brands, route: '/master/brands' },
    { label: 'Unit Types', count: r.unit_types, route: '/master/unit-types' },
    { label: 'UOM', count: r.uoms, route: '/master/uoms' },
    { label: 'Paper Size', count: r.paper_sizes, route: '/master/paper-size' },
    { label: 'Paper Type', count: r.paper_types, route: '/master/paper-type' },
    { label: 'Suppliers', count: r.suppliers, route: '/master/suppliers' },
    { label: 'Users', count: r.users, route: '/master/users' },
    { label: 'Roles', count: r.roles, route: '/master/roles' },
  ]
})

const formattedGeneratedAt = computed(() => {
  if (!stats.value?.generated_at) return ''
  return new Date(stats.value.generated_at).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
})
</script>

<template>
  <div class="sa-dashboard">
    <!-- Clean Top Header -->
    <div class="sa-header">
      <div class="sa-header-left">
        <h1 class="sa-title">Superadmin Dashboard</h1>
        <p class="sa-subtitle">
          Ringkasan menyeluruh Master Data, Rental &amp; Contracts, serta operasional Services
        </p>
      </div>
      <div class="sa-header-actions">
        <span v-if="formattedGeneratedAt" class="sa-updated-pill">
          <span class="sa-live-dot" />
          {{ formattedGeneratedAt }}
        </span>
        <button
          type="button"
          class="sa-refresh-btn"
          :disabled="isRefreshing"
          @click="fetchStats(true)"
        >
          <svg
            :class="{ 'spin-anim': isRefreshing }"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          <span>{{ isRefreshing ? 'Refreshing...' : 'Refresh' }}</span>
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="sa-error-banner">
      <span>{{ errorMessage }}</span>
      <button type="button" class="sa-refresh-btn" @click="fetchStats(false)">Coba Lagi</button>
    </div>

    <DashboardSkeleton v-else-if="isLoading && !stats" />

    <template v-else-if="stats">
      <!-- Row 1: 4 Clean SaaS KPI Cards -->
      <div class="kpi-grid">
        <div class="sa-card kpi-card clickable" @click="router.push('/master/customers')">
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01" />
                </svg>
              </span>
              <span class="kpi-label">Customers</span>
            </div>
            <span class="kpi-arrow">↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (md?.customers.total ?? 0).toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-mint">
              {{ pct(md?.customers.corporate || 0, md?.customers.total || 0) }}% Corporate
            </span>
          </div>
          <div class="kpi-meta">
            <span>Corporate <strong>{{ md?.customers.corporate ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Government <strong>{{ md?.customers.government ?? 0 }}</strong></span>
          </div>
        </div>

        <div class="sa-card kpi-card clickable" @click="router.push('/master/units')">
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
                </svg>
              </span>
              <span class="kpi-label">Products</span>
            </div>
            <span class="kpi-arrow">↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (md?.units.total ?? 0).toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-mint">
              {{ pct(md?.units.available || 0, md?.units.total || 0) }}% Available ↗
            </span>
          </div>
          <div class="kpi-meta">
            <span>Available <strong>{{ md?.units.available ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Rented <strong>{{ md?.units.rented ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Copier <strong>{{ md?.units.copier ?? 0 }}</strong></span>
          </div>
        </div>

        <div class="sa-card kpi-card clickable" @click="router.push('/customer-service/service-requests')">
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span class="kpi-label">Service Requests</span>
            </div>
            <span class="kpi-arrow">↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (svc?.service_requests.total ?? 0).toLocaleString('id-ID') }}</span>
            <span
              class="kpi-badge"
              :class="(svc?.service_requests.pending || 0) > 0 ? 'badge-amber' : 'badge-mint'"
            >
              {{ svc?.service_requests.pending ?? 0 }} Pending
            </span>
          </div>
          <div class="kpi-meta">
            <span>In Progress <strong>{{ svc?.service_requests.in_progress ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Completed <strong>{{ svc?.service_requests.completed ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>External <strong>{{ svc?.service_requests.external ?? 0 }}</strong></span>
          </div>
        </div>

        <div class="sa-card kpi-card clickable" @click="router.push('/customer-service/job-orders')">
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </span>
              <span class="kpi-label">Job Orders</span>
            </div>
            <span class="kpi-arrow">↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (svc?.job_orders.total ?? 0).toLocaleString('id-ID') }}</span>
            <span
              v-if="(svc?.job_orders.sla_breached || 0) > 0"
              class="kpi-badge badge-rose"
            >
              {{ svc?.job_orders.sla_breached }} Over SLA ↘
            </span>
            <span v-else class="kpi-badge badge-mint">
              {{ joCompletionRate }}% Completed ↗
            </span>
          </div>
          <div class="kpi-meta">
            <span>Unassigned <strong>{{ svc?.job_orders.unassigned ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Scheduled <strong>{{ svc?.job_orders.scheduled ?? 0 }}</strong></span>
            <span class="meta-sep">•</span>
            <span>Completed <strong>{{ svc?.job_orders.completed ?? 0 }}</strong></span>
          </div>
        </div>
      </div>

      <!-- Row 2: Main Analytics (Stacked Monthly Overview + Vertical Job Orders Bar Chart) -->
      <div class="analytics-row">
        <!-- Left: Monthly Service Overview (Stacked Segmented Pill Bars) -->
        <div class="sa-card panel-card">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              </span>
              <h2 class="panel-title">Monthly Service Overview</h2>
            </div>
            <span class="panel-pill">6 Bulan Terakhir</span>
          </div>

          <div class="panel-hero">
            <span class="panel-hero-val">{{ sixMonthActivityTotal.toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-mint">{{ serviceCompletionRate }}% Service Reports Completed</span>
          </div>

          <div class="stacked-chart">
            <div v-for="m in trendItems" :key="m.month" class="stacked-col">
              <div class="stacked-total">
                {{ (m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0) }}
              </div>
              <div class="stacked-bars-wrap">
                <div
                  v-if="m.completed_reports > 0"
                  class="stack-seg seg-teal"
                  :style="{ height: stackSegmentHeight(m.completed_reports) }"
                  :title="`Service Reports Completed: ${m.completed_reports}`"
                />
                <div
                  v-if="m.job_orders > 0"
                  class="stack-seg seg-sky"
                  :style="{ height: stackSegmentHeight(m.job_orders) }"
                  :title="`Job Orders: ${m.job_orders}`"
                />
                <div
                  v-if="m.service_requests > 0"
                  class="stack-seg seg-indigo"
                  :style="{ height: stackSegmentHeight(m.service_requests) }"
                  :title="`Service Requests: ${m.service_requests}`"
                />
                <div
                  v-if="(m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0) === 0"
                  class="stack-seg seg-empty"
                />
              </div>
              <span class="stacked-month">{{ m.label }}</span>
            </div>
          </div>

          <div class="chart-legend">
            <span class="legend-item">
              <i class="legend-dot" style="background: #4f46e5" />
              Service Requests
            </span>
            <span class="legend-item">
              <i class="legend-dot" style="background: #0ea5e9" />
              Job Orders
            </span>
            <span class="legend-item">
              <i class="legend-dot" style="background: #14b8a6" />
              Service Reports Completed
            </span>
          </div>
        </div>

        <!-- Right: Job Orders by Type (Vertical Gradient Bar Chart) -->
        <div class="sa-card panel-card clickable" @click="router.push('/customer-service/job-orders')">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                </svg>
              </span>
              <h2 class="panel-title">Job Orders Distribution</h2>
            </div>
            <span class="panel-pill">{{ joCompletionRate }}% Completed</span>
          </div>

          <div class="panel-hero">
            <span class="panel-hero-val">{{ (svc?.job_orders.total ?? 0).toLocaleString('id-ID') }}</span>
            <span class="panel-hero-sub">
              In Progress {{ svc?.job_orders.in_progress ?? 0 }} · Scheduled {{ svc?.job_orders.scheduled ?? 0 }}
            </span>
          </div>

          <div class="vbar-chart">
            <div
              v-for="(jb, idx) in jobTypeBars"
              :key="jb.label"
              class="vbar-col"
            >
              <span class="vbar-count" :class="{ 'is-peak': idx === peakJobTypeIndex }">
                {{ jb.value }}
              </span>
              <div class="vbar-track">
                <div
                  class="vbar-fill"
                  :class="{ 'is-peak': idx === peakJobTypeIndex }"
                  :style="{ height: verticalBarHeight(jb.value) }"
                />
              </div>
              <span class="vbar-label" :class="{ 'is-peak': idx === peakJobTypeIndex }">
                {{ jb.label }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Row 3: Service Reports Distribution (Semi-Donut) + Operational Modules Table -->
      <div class="distribution-row">
        <!-- Left: Service Reports Distribution -->
        <div class="sa-card panel-card clickable" @click="router.push('/customer-service/service-reports')">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              </span>
              <h2 class="panel-title">Service Reports</h2>
            </div>
            <span class="panel-pill">Total {{ svc?.service_reports.total ?? 0 }}</span>
          </div>

          <!-- 3 Accent Columns -->
          <div class="dist-kpi-cols">
            <div class="dist-kpi-item">
              <span class="dist-kpi-head">
                <i class="accent-bar" style="background: #4f46e5" />
                Completed
              </span>
              <strong class="dist-kpi-num">{{ svc?.service_reports.completed ?? 0 }}</strong>
            </div>
            <div class="dist-kpi-item">
              <span class="dist-kpi-head">
                <i class="accent-bar" style="background: #0ea5e9" />
                Active
              </span>
              <strong class="dist-kpi-num">{{ srActiveCount }}</strong>
            </div>
            <div class="dist-kpi-item">
              <span class="dist-kpi-head">
                <i class="accent-bar" style="background: #cbd5e1" />
                Draft / Pending
              </span>
              <strong class="dist-kpi-num">{{ srPendingDraftCount }}</strong>
            </div>
          </div>

          <!-- Semi-Donut Gauge -->
          <div class="semi-donut-wrap">
            <svg viewBox="0 0 200 112" class="semi-donut-svg">
              <path
                d="M 24 98 A 76 76 0 0 1 176 98"
                fill="none"
                stroke="#f1f5f9"
                stroke-width="18"
                stroke-linecap="round"
              />
              <path
                d="M 24 98 A 76 76 0 0 1 176 98"
                fill="none"
                stroke="#cbd5e1"
                stroke-width="18"
                :stroke-dasharray="reportArcSegments.pendingDash"
                :stroke-dashoffset="reportArcSegments.pendingOffset"
              />
              <path
                d="M 24 98 A 76 76 0 0 1 176 98"
                fill="none"
                stroke="#0ea5e9"
                stroke-width="18"
                :stroke-dasharray="reportArcSegments.activeDash"
                :stroke-dashoffset="reportArcSegments.activeOffset"
              />
              <path
                d="M 24 98 A 76 76 0 0 1 176 98"
                fill="none"
                stroke="#4f46e5"
                stroke-width="18"
                :stroke-dasharray="reportArcSegments.completedDash"
              />
            </svg>
            <div class="semi-donut-center">
              <span class="semi-donut-pct">{{ serviceCompletionRate }}%</span>
              <span class="semi-donut-sub">Completion Rate</span>
            </div>
          </div>

          <!-- Service Report Types (without Regular / Emergency, Maintenance -> Service Warranty) -->
          <div class="report-types-grid">
            <div v-for="rt in reportTypeItems" :key="rt.label" class="rtype-chip">
              <span class="rtype-name">{{ rt.label }}</span>
              <strong class="rtype-val">{{ rt.value }}</strong>
            </div>
          </div>
        </div>

        <!-- Right: Operational & Master Modules Overview Table -->
        <div class="sa-card panel-card">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                </svg>
              </span>
              <h2 class="panel-title">Module Overview</h2>
            </div>
            <span class="panel-pill">Klik baris untuk membuka menu</span>
          </div>

          <div class="mod-table-wrap">
            <table class="mod-table">
              <thead>
                <tr>
                  <th>MODULE</th>
                  <th>GROUP</th>
                  <th>ACTIVE / COMPLETION</th>
                  <th style="text-align: right">TOTAL</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in moduleOverviewRows"
                  :key="row.name"
                  class="mod-row"
                  @click="router.push(row.route)"
                >
                  <td>
                    <div class="mod-cell-main">
                      <span class="mod-badge-icon" :style="{ background: row.bg, color: row.color }">
                        <svg v-if="row.icon === 'box'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
                        <svg v-else-if="row.icon === 'clipboard'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" /></svg>
                        <svg v-else-if="row.icon === 'layers'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                        <svg v-else-if="row.icon === 'shield'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                        <svg v-else-if="row.icon === 'alert'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                        <svg v-else-if="row.icon === 'pin'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                        <svg v-else-if="row.icon === 'tool'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>
                        <svg v-else-if="row.icon === 'truck'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></svg>
                        <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
                      </span>
                      <div>
                        <div class="mod-name">{{ row.name }}</div>
                        <div class="mod-detail">{{ row.detail }}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="mod-group-tag">{{ row.group }}</span>
                  </td>
                  <td>
                    <div class="mod-rate-wrap">
                      <div class="mod-rate-bar">
                        <div
                          class="mod-rate-fill"
                          :style="{ width: `${row.rate}%`, background: row.color }"
                        />
                      </div>
                      <span class="mod-rate-pct">{{ row.rate }}%</span>
                    </div>
                  </td>
                  <td style="text-align: right">
                    <strong class="mod-total">{{ row.total.toLocaleString('id-ID') }}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Row 4: Products Status Breakdown + Master Data & System -->
      <div class="bottom-row">
        <!-- Left: Products Status -->
        <div class="sa-card panel-card clickable" @click="router.push('/master/units')">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
                </svg>
              </span>
              <h2 class="panel-title">Products Status</h2>
            </div>
            <span class="panel-pill">{{ md?.units.total ?? 0 }} Products</span>
          </div>

          <div class="hbar-list">
            <div v-for="bar in unitStatusBars" :key="bar.label" class="hbar-row">
              <div class="hbar-meta">
                <span class="hbar-label">
                  <i class="legend-dot" :style="{ background: bar.color }" />
                  {{ bar.label }}
                </span>
                <span class="hbar-val">
                  <strong>{{ bar.value }}</strong>
                  <em>({{ pct(bar.value, md?.units.total || 0) }}%)</em>
                </span>
              </div>
              <div class="hbar-track">
                <div
                  class="hbar-fill"
                  :style="{ width: `${pct(bar.value, md?.units.total || 0)}%`, background: bar.color }"
                />
              </div>
            </div>
          </div>

          <div class="summary-tags">
            <span class="summary-tag">Copier: <strong>{{ md?.units.copier ?? 0 }}</strong></span>
            <span class="summary-tag">Computer: <strong>{{ md?.units.computer ?? 0 }}</strong></span>
            <span class="summary-tag">External: <strong>{{ md?.units.external ?? 0 }}</strong></span>
          </div>
        </div>

        <!-- Right: Master Data & System -->
        <div class="sa-card panel-card">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </span>
              <h2 class="panel-title">Master Data &amp; System</h2>
            </div>
            <span class="panel-pill">Setup &amp; Access</span>
          </div>

          <div class="ref-grid">
            <button
              v-for="refCard in referenceMasterCards"
              :key="refCard.label"
              type="button"
              class="ref-tile"
              @click="router.push(refCard.route)"
            >
              <div class="ref-tile-top">
                <span class="ref-tile-val">{{ refCard.count }}</span>
                <span class="ref-tile-arrow">↗</span>
              </div>
              <span class="ref-tile-label">{{ refCard.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sa-dashboard {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-bottom: 24px;
}

/* Header */
.sa-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.sa-title {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #0f172a;
  margin: 0;
}

.sa-subtitle {
  font-size: 13px;
  color: #64748b;
  margin: 3px 0 0;
}

.sa-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.sa-updated-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 999px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  font-size: 12px;
  color: #475569;
  font-weight: 500;
}

.sa-live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16);
}

.sa-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #0f172a;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.sa-refresh-btn:hover:not(:disabled) {
  background: #f8fafc;
  border-color: #cbd5e1;
}

.sa-refresh-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.spin-anim {
  animation: spin 0.8s linear infinite;
}

.sa-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-radius: 14px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  font-size: 13px;
}

/* Base Clean Card */
.sa-card {
  background: #ffffff;
  border: 1px solid #e8eef5;
  border-radius: 16px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 6px 20px rgba(15, 23, 42, 0.02);
}

.clickable {
  cursor: pointer;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.clickable:hover {
  transform: translateY(-2px);
  border-color: #cbd5e1;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
}

/* Row 1: KPI Grid */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.kpi-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.kpi-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.kpi-label-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.kpi-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.kpi-label {
  font-size: 13.5px;
  font-weight: 600;
  color: #334155;
}

.kpi-arrow {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid #e2e8f0;
  color: #64748b;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease;
}

.kpi-card:hover .kpi-arrow {
  background: #0f172a;
  border-color: #0f172a;
  color: #ffffff;
}

.kpi-main {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.kpi-value {
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: #0f172a;
  line-height: 1.05;
}

.kpi-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
}

.badge-mint {
  background: #ecfdf5;
  color: #059669;
}

.badge-amber {
  background: #fffbeb;
  color: #d97706;
}

.badge-rose {
  background: #fef2f2;
  color: #e11d48;
}

.kpi-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: #64748b;
}

.kpi-meta strong {
  color: #1e293b;
  font-weight: 600;
}

.meta-sep {
  color: #cbd5e1;
}

/* Shared Panel Card */
.panel-card {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}

.panel-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
  color: #0f172a;
  margin: 0;
}

.panel-pill {
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
}

.panel-hero {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.panel-hero-val {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: #0f172a;
  line-height: 1;
}

.panel-hero-sub {
  font-size: 12.5px;
  color: #64748b;
}

/* Row 2: Analytics Row */
.analytics-row {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 16px;
}

.stacked-chart {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
  align-items: end;
  padding-top: 8px;
  min-height: 185px;
}

.stacked-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.stacked-total {
  font-size: 12px;
  font-weight: 700;
  color: #334155;
}

.stacked-bars-wrap {
  width: 100%;
  max-width: 58px;
  height: 144px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 3px;
  padding: 4px;
  border-radius: 10px;
  background: #f8fafc;
}

.stack-seg {
  width: 100%;
  border-radius: 5px;
  transition: height 0.35s ease;
}

.seg-indigo {
  background: #4f46e5;
}

.seg-sky {
  background: #0ea5e9;
}

.seg-teal {
  background: #2dd4bf;
}

.seg-empty {
  height: 6px;
  background: #e2e8f0;
}

.stacked-month {
  font-size: 12px;
  color: #64748b;
  font-weight: 500;
  text-align: center;
}

.chart-legend {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 18px;
  padding-top: 4px;
  border-top: 1px solid #f1f5f9;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #475569;
  font-weight: 500;
}

.legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 3px;
  display: inline-block;
}

/* Vertical Gradient Bar Chart */
.vbar-chart {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  align-items: end;
  flex: 1;
  min-height: 195px;
  padding-top: 8px;
}

.vbar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  height: 100%;
  justify-content: flex-end;
}

.vbar-count {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}

.vbar-count.is-peak {
  color: #0f172a;
  font-weight: 700;
}

.vbar-track {
  width: 100%;
  max-width: 44px;
  height: 144px;
  display: flex;
  align-items: flex-end;
  background: transparent;
}

.vbar-fill {
  width: 100%;
  border-radius: 10px;
  background: #eef2f7;
  transition: height 0.35s ease, background 0.2s ease;
}

.vbar-fill.is-peak {
  background: linear-gradient(180deg, #6366f1 0%, #4f46e5 100%);
  box-shadow: 0 6px 16px rgba(79, 70, 229, 0.25);
}

.vbar-col:hover .vbar-fill:not(.is-peak) {
  background: #dbe4f0;
}

.vbar-label {
  font-size: 11.5px;
  color: #64748b;
  font-weight: 500;
  text-align: center;
  line-height: 1.25;
}

.vbar-label.is-peak {
  color: #0f172a;
  font-weight: 700;
}

/* Row 3: Distribution + Module Table */
.distribution-row {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 16px;
}

.dist-kpi-cols {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.dist-kpi-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.dist-kpi-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #64748b;
}

.accent-bar {
  width: 3px;
  height: 12px;
  border-radius: 2px;
  display: inline-block;
}

.dist-kpi-num {
  font-size: 20px;
  font-weight: 700;
  color: #0f172a;
  padding-left: 9px;
}

.semi-donut-wrap {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  margin: 4px 0;
}

.semi-donut-svg {
  width: 220px;
  height: 122px;
  overflow: visible;
}

.semi-donut-center {
  position: absolute;
  bottom: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.semi-donut-pct {
  font-size: 26px;
  font-weight: 700;
  color: #0f172a;
  line-height: 1;
}

.semi-donut-sub {
  font-size: 11.5px;
  color: #64748b;
  margin-top: 4px;
}

.report-types-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: auto;
}

.rtype-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #eef2f6;
}

.rtype-name {
  font-size: 11.5px;
  color: #475569;
  font-weight: 500;
}

.rtype-val {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}

/* Module Overview Table */
.mod-table-wrap {
  overflow-x: auto;
}

.mod-table {
  width: 100%;
  border-collapse: collapse;
}

.mod-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: #64748b;
  padding: 9px 10px;
  background: #f8fafc;
  border-bottom: 1px solid #eef2f6;
}

.mod-table th:first-child {
  border-top-left-radius: 8px;
  border-bottom-left-radius: 8px;
}

.mod-table th:last-child {
  border-top-right-radius: 8px;
  border-bottom-right-radius: 8px;
}

.mod-row {
  cursor: pointer;
  transition: background 0.15s ease;
}

.mod-row:hover {
  background: #f8fafc;
}

.mod-row td {
  padding: 10px;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}

.mod-row:last-child td {
  border-bottom: none;
}

.mod-cell-main {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mod-badge-icon {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.mod-name {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}

.mod-detail {
  font-size: 11.5px;
  color: #64748b;
  margin-top: 1px;
}

.mod-group-tag {
  font-size: 11.5px;
  color: #475569;
  font-weight: 500;
}

.mod-rate-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 130px;
}

.mod-rate-bar {
  flex: 1;
  height: 5px;
  background: #eef2f6;
  border-radius: 999px;
  overflow: hidden;
}

.mod-rate-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.4s ease;
}

.mod-rate-pct {
  font-size: 12px;
  color: #475569;
  font-weight: 500;
  min-width: 34px;
}

.mod-total {
  font-size: 13.5px;
  font-weight: 700;
  color: #0f172a;
}

/* Row 4: Bottom Row */
.bottom-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.hbar-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.hbar-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.hbar-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12.5px;
}

.hbar-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: #334155;
  font-weight: 500;
}

.hbar-val {
  color: #0f172a;
  font-size: 12.5px;
}

.hbar-val em {
  font-style: normal;
  color: #64748b;
  margin-left: 4px;
}

.hbar-track {
  height: 7px;
  background: #f1f5f9;
  border-radius: 999px;
  overflow: hidden;
}

.hbar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.4s ease;
}

.summary-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}

.summary-tag {
  font-size: 12px;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #eef2f6;
  padding: 5px 11px;
  border-radius: 8px;
}

.summary-tag strong {
  color: #0f172a;
}

/* Reference Grid */
.ref-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.ref-tile {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid #eef2f6;
  background: #f8fafc;
  cursor: pointer;
  text-align: left;
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
}

.ref-tile:hover {
  background: #ffffff;
  border-color: #cbd5e1;
  transform: translateY(-1px);
}

.ref-tile-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ref-tile-val {
  font-size: 21px;
  font-weight: 700;
  color: #0f172a;
  line-height: 1;
}

.ref-tile-arrow {
  font-size: 12px;
  color: #94a3b8;
  transition: color 0.15s ease;
}

.ref-tile:hover .ref-tile-arrow {
  color: #4f46e5;
}

.ref-tile-label {
  font-size: 12px;
  font-weight: 500;
  color: #475569;
}

/* Responsive Breakpoints */
@media (max-width: 1180px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .analytics-row,
  .distribution-row,
  .bottom-row {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .kpi-grid {
    grid-template-columns: 1fr;
  }
  .report-types-grid,
  .ref-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .stacked-chart {
    gap: 8px;
  }
  .vbar-chart {
    gap: 6px;
  }
}
</style>
