<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { prefetchRoute } from '@/router'
import { api } from '@/services/api'
import DashboardSkeleton from '@/components/ui/DashboardSkeleton.vue'
import type { SuperadminDashboardStats } from '@/types'
import { getCached } from '@/utils/requestCache'

const STORAGE_KEY = 'bias_sa_dashboard_stats_v1'
let lastSuperadminStats: SuperadminDashboardStats | null = null

function loadPersistedStats(): SuperadminDashboardStats | null {
  if (lastSuperadminStats) return lastSuperadminStats
  const memCached = (getCached<any>('GET:/dashboard/superadmin')?.data ?? null) as SuperadminDashboardStats | null
  if (memCached) {
    lastSuperadminStats = memCached
    return memCached
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SuperadminDashboardStats
      if (parsed && parsed.master_data && parsed.service) {
        lastSuperadminStats = parsed
        return parsed
      }
    }
  } catch {
    /* ignore storage parse errors */
  }
  return null
}

if (typeof window !== 'undefined') {
  window.addEventListener('bias:auth-logout', () => {
    lastSuperadminStats = null
    try {
      sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
  })
}

const router = useRouter()
const initialCached = loadPersistedStats()

const isLoading = ref(!initialCached)
const isRefreshing = ref(false)
const errorMessage = ref('')
const stats = ref<SuperadminDashboardStats | null>(initialCached)

// Interactive states (pure client-side exploration of existing stats)
const selectedMonthIdx = ref<number>(-1)
const activeTrendSeries = ref<'all' | 'sr' | 'jo' | 'completed'>('all')
const activeJobBarIdx = ref<number | null>(null)
const activeReportSeg = ref<'completed' | 'active' | 'pending' | null>(null)
const moduleGroupTab = ref<'all' | 'sales_rental' | 'services' | 'master'>('all')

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
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* ignore quota errors */
      }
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

function go(path: string) {
  void router.push(path)
}

function warm(path: string) {
  prefetchRoute(path)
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

watch(
  trendItems,
  (list) => {
    if (!list.length) return
    if (selectedMonthIdx.value >= 0 && selectedMonthIdx.value < list.length) return
    let lastActive = list.length - 1
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]
      if (m && (m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0) > 0) {
        lastActive = i
        break
      }
    }
    selectedMonthIdx.value = lastActive
  },
  { immediate: true },
)

const selectedMonthData = computed(() => {
  const list = trendItems.value
  if (!list.length) return null
  const idx = selectedMonthIdx.value >= 0 && selectedMonthIdx.value < list.length
    ? selectedMonthIdx.value
    : list.length - 1
  return list[idx] || null
})

function monthTotalForFilter(m: any): number {
  if (!m) return 0
  if (activeTrendSeries.value === 'sr') return m.service_requests || 0
  if (activeTrendSeries.value === 'jo') return m.job_orders || 0
  if (activeTrendSeries.value === 'completed') return m.completed_reports || 0
  return (m.service_requests || 0) + (m.job_orders || 0) + (m.completed_reports || 0)
}

const maxTrendStack = computed(() => {
  let max = 1
  for (const m of trendItems.value) {
    const sum = monthTotalForFilter(m)
    if (sum > max) max = sum
  }
  return max
})

function stackSegmentHeight(val: number): string {
  if (!val || val <= 0) return '0px'
  const px = Math.max(6, Math.round((val / maxTrendStack.value) * 80))
  return `${px}px`
}

function toggleTrendSeries(series: 'sr' | 'jo' | 'completed') {
  activeTrendSeries.value = activeTrendSeries.value === series ? 'all' : series
}

const jobTypeBars = computed(() => {
  const bt = svc.value?.job_orders?.by_type
  if (!bt) return []
  return [
    { label: 'Service', value: bt.service, color: '#2563eb', softBg: '#dbeafe', text: '#1d4ed8', route: '/customer-service/service-requests' },
    { label: 'Delivery', value: bt.delivery, color: '#059669', softBg: '#d1fae5', text: '#047857', route: '/accounting/delivery-orders' },
    { label: 'Copier Visit', value: bt.visit, color: '#7c3aed', softBg: '#ede9fe', text: '#6d28d9', route: '/customer-service/copier-reports' },
    { label: 'Service Warranty', value: bt.maintenance, color: '#d97706', softBg: '#fef3c7', text: '#b45309', route: '/customer-service/maintenance' },
    { label: 'Survey', value: bt.survey, color: '#0891b2', softBg: '#cffafe', text: '#0e7490', route: '/customer-service/surveys' },
  ]
})

const maxJobTypeValue = computed(() =>
  Math.max(1, ...jobTypeBars.value.map((b) => b.value)),
)

const activeJobBar = computed(() => {
  if (activeJobBarIdx.value === null) return null
  return jobTypeBars.value[activeJobBarIdx.value] || null
})

function verticalBarHeight(val: number): string {
  if (!val || val <= 0) return '10%'
  return `${Math.max(16, Math.round((val / maxJobTypeValue.value) * 100))}%`
}

// Regular & Emergency dihilangkan, Maintenance diganti menjadi Service Warranty
const reportTypeItems = computed(() => {
  const bt = svc.value?.service_reports?.by_type
  if (!bt) return []
  return [
    { label: 'Repair', value: bt.repair, color: '#2563eb', bg: '#eff6ff' },
    { label: 'Service Warranty', value: bt.maintenance, color: '#d97706', bg: '#fffbeb' },
    { label: 'Installation', value: bt.installation, color: '#059669', bg: '#ecfdf5' },
    { label: 'Meter Reading', value: bt.meter_reading, color: '#0891b2', bg: '#ecfeff' },
    { label: 'Copier Visit', value: bt.copier, color: '#7c3aed', bg: '#f5f3ff' },
    { label: 'Delivery', value: bt.delivery, color: '#0d9488', bg: '#f0fdfa' },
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

const SEMI_ARC_LEN = Math.PI * 74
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

const semiDonutDisplay = computed(() => {
  const sr = svc.value?.service_reports
  const total = sr?.total || 0
  if (activeReportSeg.value === 'completed') {
    return { pct: pct(sr?.completed || 0, total), label: 'Completed', color: '#047857' }
  }
  if (activeReportSeg.value === 'active') {
    return { pct: pct(srActiveCount.value, total), label: 'Active', color: '#1d4ed8' }
  }
  if (activeReportSeg.value === 'pending') {
    return { pct: pct(srPendingDraftCount.value, total), label: 'Draft / Pending', color: '#b45309' }
  }
  return { pct: serviceCompletionRate.value, label: 'Completed', color: '#0f172a' }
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
      tab: 'sales_rental',
      detail: `In Stock: ${p?.in_stock ?? 0} · Low/Habis: ${p?.low_or_out_of_stock ?? 0}`,
      rate: pct(p?.in_stock || 0, p?.total || 0),
      rateLabel: 'In Stock',
      total: p?.total ?? 0,
      color: '#2563eb',
      bg: '#dbeafe',
      icon: 'box',
      route: '/master/products',
    },
    {
      name: 'Contract & Items',
      tab: 'sales_rental',
      detail: `Active: ${c?.active ?? 0} · Expired: ${c?.expired ?? 0}`,
      rate: pct(c?.active || 0, c?.total || 0),
      rateLabel: 'Active',
      total: c?.total ?? 0,
      color: '#7c3aed',
      bg: '#ede9fe',
      icon: 'clipboard',
      route: '/customer-service/contract-items',
    },
    {
      name: 'Rentals',
      tab: 'sales_rental',
      detail: `Active: ${s?.rentals.active ?? 0} · Completed: ${s?.rentals.completed ?? 0}`,
      rate: pct(s?.rentals.active || 0, s?.rentals.total || 0),
      rateLabel: 'Active',
      total: s?.rentals.total ?? 0,
      color: '#0891b2',
      bg: '#cffafe',
      icon: 'layers',
      route: '/customer-service/rentals',
    },
    {
      name: 'Warranties',
      tab: 'sales_rental',
      detail: `Active: ${w?.active ?? 0} · Claimed: ${w?.claimed ?? 0}`,
      rate: pct(w?.active || 0, w?.total || 0),
      rateLabel: 'Active',
      total: w?.total ?? 0,
      color: '#059669',
      bg: '#d1fae5',
      icon: 'shield',
      route: '/master/warranties',
    },
    {
      name: 'Delivery Orders',
      tab: 'services',
      detail: `Pending: ${s?.delivery_orders.pending ?? 0} · Delivered: ${doDone}`,
      rate: pct(doDone, s?.delivery_orders.total || 0),
      rateLabel: 'Delivered',
      total: s?.delivery_orders.total ?? 0,
      color: '#0d9488',
      bg: '#ccfbf1',
      icon: 'truck',
      route: '/accounting/delivery-orders',
    },
    {
      name: 'Survey',
      tab: 'services',
      detail: `Pending: ${s?.surveys.pending ?? 0} · Completed: ${s?.surveys.completed ?? 0}`,
      rate: pct(s?.surveys.completed || 0, s?.surveys.total || 0),
      rateLabel: 'Completed',
      total: s?.surveys.total ?? 0,
      color: '#0284c7',
      bg: '#e0f2fe',
      icon: 'pin',
      route: '/customer-service/surveys',
    },
    {
      name: 'Sparepart Requests',
      tab: 'services',
      detail: `Pending: ${s?.sparepart_requests.pending ?? 0} · Completed: ${s?.sparepart_requests.completed ?? 0}`,
      rate: pct(s?.sparepart_requests.completed || 0, s?.sparepart_requests.total || 0),
      rateLabel: 'Completed',
      total: s?.sparepart_requests.total ?? 0,
      color: '#d97706',
      bg: '#fef3c7',
      icon: 'tool',
      route: '/customer-service/sparepart-request',
    },
    {
      name: 'Warranty Claims',
      tab: 'services',
      detail: `Pending: ${s?.warranty_claims.pending ?? 0} · Completed: ${s?.warranty_claims.completed ?? 0}`,
      rate: pct(s?.warranty_claims.completed || 0, s?.warranty_claims.total || 0),
      rateLabel: 'Completed',
      total: s?.warranty_claims.total ?? 0,
      color: '#e11d48',
      bg: '#ffe4e6',
      icon: 'alert',
      route: '/customer-service/warranty-claims',
    },
    {
      name: 'Technicians',
      tab: 'master',
      detail: `Available: ${t?.available ?? 0} · Inactive: ${t?.inactive ?? 0}`,
      rate: pct(t?.available || 0, t?.total || 0),
      rateLabel: 'Available',
      total: t?.total ?? 0,
      color: '#16a34a',
      bg: '#dcfce7',
      icon: 'users',
      route: '/master/technicians',
    },
  ]
})

const filteredModuleRows = computed(() => {
  if (moduleGroupTab.value === 'all') return moduleOverviewRows.value
  return moduleOverviewRows.value.filter((r) => r.tab === moduleGroupTab.value)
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
    <!-- Compact High-Contrast Header -->
    <div class="sa-header">
      <div class="sa-header-left">
        <h1 class="sa-title">Superadmin Dashboard</h1>
        <p class="sa-subtitle">
          Ringkasan utama Sales, Rental &amp; Contracts, serta operasional Services.
        </p>
      </div>
      <div class="sa-header-actions">
        <span v-if="formattedGeneratedAt" class="sa-updated-pill">
          <span class="sa-live-dot" />
          Update: {{ formattedGeneratedAt }}
        </span>
        <button
          type="button"
          class="sa-refresh-btn"
          :disabled="isRefreshing"
          @click="fetchStats(true)"
        >
          <svg
            :class="{ 'spin-anim': isRefreshing }"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          <span>{{ isRefreshing ? 'Memuat...' : 'Refresh Data' }}</span>
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="sa-error-banner">
      <span>{{ errorMessage }}</span>
      <button type="button" class="sa-refresh-btn" @click="fetchStats(false)">Coba Lagi</button>
    </div>

    <DashboardSkeleton v-else-if="isLoading && !stats" />

    <template v-else-if="stats">
      <!-- ROW 1: 4 Vivid, High-Contrast KPI Cards -->
      <div class="kpi-grid">
        <!-- 1. Customers (Blue) -->
        <div
          class="sa-card kpi-card theme-blue clickable"
          @mouseenter="warm('/master/customers')"
          @click="go('/master/customers')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-blue">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01" />
                </svg>
              </span>
              <span class="kpi-label">Customers</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (md?.customers.total ?? 0).toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-blue">
              {{ pct(md?.customers.corporate || 0, md?.customers.total || 0) }}% Corporate
            </span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-blue">Corporate: <strong>{{ md?.customers.corporate ?? 0 }}</strong></span>
            <span class="sub-chip chip-slate">Government: <strong>{{ md?.customers.government ?? 0 }}</strong></span>
          </div>
        </div>

        <!-- 2. Products (Emerald) -->
        <div
          class="sa-card kpi-card theme-emerald clickable"
          @mouseenter="warm('/master/units')"
          @click="go('/master/units')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-emerald">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
                </svg>
              </span>
              <span class="kpi-label">Products</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (md?.units.total ?? 0).toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-emerald">
              {{ pct(md?.units.available || 0, md?.units.total || 0) }}% Available
            </span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-emerald">Available: <strong>{{ md?.units.available ?? 0 }}</strong></span>
            <span class="sub-chip chip-blue">Sold: <strong>{{ md?.units.sold ?? 0 }}</strong></span>
            <span class="sub-chip chip-violet">Rented: <strong>{{ md?.units.rented ?? 0 }}</strong></span>
          </div>
        </div>

        <!-- 3. Services (Amber) -->
        <div
          class="sa-card kpi-card theme-amber clickable"
          @mouseenter="warm('/customer-service/service-requests')"
          @click="go('/customer-service/service-requests')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-amber">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span class="kpi-label">Services</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (svc?.service_requests.total ?? 0).toLocaleString('id-ID') }}</span>
            <span
              class="kpi-badge"
              :class="(svc?.service_requests.pending || 0) > 0 ? 'badge-amber' : 'badge-emerald'"
            >
              {{ svc?.service_requests.pending ?? 0 }} Pending
            </span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-blue">In Progress: <strong>{{ svc?.service_requests.in_progress ?? 0 }}</strong></span>
            <span class="sub-chip chip-emerald">Completed: <strong>{{ svc?.service_requests.completed ?? 0 }}</strong></span>
            <span class="sub-chip chip-amber">External: <strong>{{ svc?.service_requests.external ?? 0 }}</strong></span>
          </div>
        </div>

        <!-- 4. Job Orders (Violet / Rose SLA Alert) -->
        <div
          class="sa-card kpi-card theme-violet clickable"
          @mouseenter="warm('/customer-service/job-orders')"
          @click="go('/customer-service/job-orders')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-violet">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </span>
              <span class="kpi-label">Job Orders</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ (svc?.job_orders.total ?? 0).toLocaleString('id-ID') }}</span>
            <span
              v-if="(svc?.job_orders.sla_breached || 0) > 0"
              class="kpi-badge badge-rose"
            >
              ⚠ {{ svc?.job_orders.sla_breached }} Over SLA
            </span>
            <span v-else class="kpi-badge badge-emerald">
              {{ joCompletionRate }}% Completed
            </span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-rose">Unassigned: <strong>{{ svc?.job_orders.unassigned ?? 0 }}</strong></span>
            <span class="sub-chip chip-violet">Scheduled: <strong>{{ svc?.job_orders.scheduled ?? 0 }}</strong></span>
            <span class="sub-chip chip-emerald">Completed: <strong>{{ svc?.job_orders.completed ?? 0 }}</strong></span>
          </div>
        </div>
      </div>

      <!-- ROW 2: 3-Column Compact Interactive Analytics -->
      <div class="analytics-grid-3">
        <!-- Col 1: Interactive Monthly Service Overview -->
        <div class="sa-card panel-card">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon icon-blue">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              </span>
              <h2 class="panel-title">Monthly Service Overview</h2>
            </div>
            <span class="panel-pill">6 Bulan Terakhir</span>
          </div>

          <div v-if="selectedMonthData" class="month-inspector">
            <div class="month-inspector-title">
              Bulan <strong>{{ selectedMonthData.label }}</strong>:
            </div>
            <div class="month-inspector-stats">
              <span class="mi-chip mi-indigo">
                Services: <strong>{{ selectedMonthData.service_requests }}</strong>
              </span>
              <span class="mi-chip mi-sky">
                Job Orders: <strong>{{ selectedMonthData.job_orders }}</strong>
              </span>
              <span class="mi-chip mi-emerald">
                Completed: <strong>{{ selectedMonthData.completed_reports }}</strong>
              </span>
            </div>
          </div>

          <div class="stacked-chart">
            <button
              v-for="(m, idx) in trendItems"
              :key="m.month"
              type="button"
              class="stacked-col"
              :class="{ 'is-selected': idx === selectedMonthIdx }"
              @mouseenter="selectedMonthIdx = idx"
              @click="selectedMonthIdx = idx"
            >
              <span class="stacked-total">{{ monthTotalForFilter(m) }}</span>
              <div class="stacked-bars-wrap">
                <div
                  v-if="(activeTrendSeries === 'all' || activeTrendSeries === 'completed') && m.completed_reports > 0"
                  class="stack-seg seg-emerald"
                  :style="{ height: stackSegmentHeight(m.completed_reports) }"
                />
                <div
                  v-if="(activeTrendSeries === 'all' || activeTrendSeries === 'jo') && m.job_orders > 0"
                  class="stack-seg seg-sky"
                  :style="{ height: stackSegmentHeight(m.job_orders) }"
                />
                <div
                  v-if="(activeTrendSeries === 'all' || activeTrendSeries === 'sr') && m.service_requests > 0"
                  class="stack-seg seg-indigo"
                  :style="{ height: stackSegmentHeight(m.service_requests) }"
                />
                <div
                  v-if="monthTotalForFilter(m) === 0"
                  class="stack-seg seg-empty"
                />
              </div>
              <span class="stacked-month">{{ m.label.split(' ')[0] }}</span>
            </button>
          </div>

          <div class="chart-legend">
            <button
              type="button"
              class="legend-btn"
              :class="{ active: activeTrendSeries === 'sr', dimmed: activeTrendSeries !== 'all' && activeTrendSeries !== 'sr' }"
              @click="toggleTrendSeries('sr')"
            >
              <i class="legend-dot" style="background: #4f46e5" />
              Services
            </button>
            <button
              type="button"
              class="legend-btn"
              :class="{ active: activeTrendSeries === 'jo', dimmed: activeTrendSeries !== 'all' && activeTrendSeries !== 'jo' }"
              @click="toggleTrendSeries('jo')"
            >
              <i class="legend-dot" style="background: #0284c7" />
              Job Orders
            </button>
            <button
              type="button"
              class="legend-btn"
              :class="{ active: activeTrendSeries === 'completed', dimmed: activeTrendSeries !== 'all' && activeTrendSeries !== 'completed' }"
              @click="toggleTrendSeries('completed')"
            >
              <i class="legend-dot" style="background: #059669" />
              Service Reports Completed
            </button>
          </div>
        </div>

        <!-- Col 2: Vivid Multi-Color Job Orders Distribution -->
        <div class="sa-card panel-card">
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon icon-violet">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  <rect x="8" y="2" width="8" height="4" rx="1" />
                </svg>
              </span>
              <h2 class="panel-title">Job Orders Distribution</h2>
            </div>
            <span class="panel-pill pill-emerald">{{ joCompletionRate }}% Completed</span>
          </div>

          <div class="job-bar-callout">
            <template v-if="activeJobBar">
              <span class="jbc-dot" :style="{ background: activeJobBar.color }" />
              <strong>{{ activeJobBar.label }}: {{ activeJobBar.value }} Job Orders</strong>
              <span class="jbc-pct">({{ pct(activeJobBar.value, svc?.job_orders.total || 0) }}% dari total)</span>
              <span class="jbc-hint">— Klik untuk buka</span>
            </template>
            <template v-else>
              <span>Total <strong>{{ svc?.job_orders.total ?? 0 }}</strong> Job Orders</span>
              <span class="jbc-pct">· In Progress <strong>{{ svc?.job_orders.in_progress ?? 0 }}</strong> · Scheduled <strong>{{ svc?.job_orders.scheduled ?? 0 }}</strong></span>
            </template>
          </div>

          <div class="vbar-chart">
            <button
              v-for="(jb, idx) in jobTypeBars"
              :key="jb.label"
              type="button"
              class="vbar-col"
              :class="{ 'is-focused': activeJobBarIdx === idx }"
              @mouseenter="activeJobBarIdx = idx; warm(jb.route)"
              @mouseleave="activeJobBarIdx = null"
              @click="go(jb.route)"
            >
              <span class="vbar-count" :style="{ background: jb.softBg, color: jb.text }">
                {{ jb.value }}
              </span>
              <div class="vbar-track">
                <div
                  class="vbar-fill"
                  :style="{ height: verticalBarHeight(jb.value), background: jb.color }"
                />
              </div>
              <span class="vbar-label">{{ jb.label }}</span>
            </button>
          </div>
        </div>

        <!-- Col 3: Service Reports Semi-Donut + Colored Type Chips -->
        <div
          class="sa-card panel-card clickable"
          @mouseenter="warm('/customer-service/service-reports')"
          @click="go('/customer-service/service-reports')"
        >
          <div class="panel-head">
            <div class="panel-title-wrap">
              <span class="panel-icon icon-emerald">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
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

          <div class="sr-top-split">
            <div class="semi-donut-wrap">
              <svg viewBox="0 0 180 100" class="semi-donut-svg">
                <path
                  d="M 16 88 A 74 74 0 0 1 164 88"
                  fill="none"
                  stroke="#e2e8f0"
                  stroke-width="18"
                />
                <path
                  d="M 16 88 A 74 74 0 0 1 164 88"
                  fill="none"
                  stroke="#f59e0b"
                  :stroke-width="activeReportSeg === 'pending' ? 21 : 18"
                  :stroke-dasharray="reportArcSegments.pendingDash"
                  :stroke-dashoffset="reportArcSegments.pendingOffset"
                />
                <path
                  d="M 16 88 A 74 74 0 0 1 164 88"
                  fill="none"
                  stroke="#2563eb"
                  :stroke-width="activeReportSeg === 'active' ? 21 : 18"
                  :stroke-dasharray="reportArcSegments.activeDash"
                  :stroke-dashoffset="reportArcSegments.activeOffset"
                />
                <path
                  d="M 16 88 A 74 74 0 0 1 164 88"
                  fill="none"
                  stroke="#059669"
                  :stroke-width="activeReportSeg === 'completed' ? 21 : 18"
                  :stroke-dasharray="reportArcSegments.completedDash"
                />
              </svg>
              <div class="semi-donut-center">
                <span class="semi-donut-pct" :style="{ color: semiDonutDisplay.color }">{{ semiDonutDisplay.pct }}%</span>
                <span class="semi-donut-sub">{{ semiDonutDisplay.label }}</span>
              </div>
            </div>

            <div class="sr-status-boxes" @mouseleave="activeReportSeg = null">
              <div
                class="sr-stat-box"
                style="background: #ecfdf5; border-color: #a7f3d0"
                @mouseenter="activeReportSeg = 'completed'"
              >
                <span class="sr-stat-lbl" style="color: #065f46">Completed</span>
                <strong class="sr-stat-num" style="color: #047857">{{ svc?.service_reports.completed ?? 0 }}</strong>
              </div>
              <div
                class="sr-stat-box"
                style="background: #eff6ff; border-color: #bfdbfe"
                @mouseenter="activeReportSeg = 'active'"
              >
                <span class="sr-stat-lbl" style="color: #1e40af">Active</span>
                <strong class="sr-stat-num" style="color: #1d4ed8">{{ srActiveCount }}</strong>
              </div>
              <div
                class="sr-stat-box"
                style="background: #fffbeb; border-color: #fde68a"
                @mouseenter="activeReportSeg = 'pending'"
              >
                <span class="sr-stat-lbl" style="color: #92400e">Draft / Pending</span>
                <strong class="sr-stat-num" style="color: #b45309">{{ srPendingDraftCount }}</strong>
              </div>
            </div>
          </div>

          <div class="report-types-grid">
            <div
              v-for="rt in reportTypeItems"
              :key="rt.label"
              class="rtype-chip"
              :style="{ background: rt.bg }"
            >
              <span class="rtype-name">
                <i class="legend-dot" :style="{ background: rt.color }" />
                {{ rt.label }}
              </span>
              <strong class="rtype-val" :style="{ color: rt.color }">{{ rt.value }}</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- ROW 3: Full-Width Compact 3-Column Module Overview Grid -->
      <div class="sa-card panel-card">
        <div class="panel-head wrap-head">
          <div class="panel-title-wrap">
            <span class="panel-icon icon-blue">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
              </svg>
            </span>
            <h2 class="panel-title">Module Overview</h2>
          </div>

          <div class="mod-tabs" role="tablist">
            <button
              type="button"
              class="mod-tab-btn"
              :class="{ active: moduleGroupTab === 'all' }"
              @click="moduleGroupTab = 'all'"
            >
              Semua ({{ moduleOverviewRows.length }})
            </button>
            <button
              type="button"
              class="mod-tab-btn"
              :class="{ active: moduleGroupTab === 'sales_rental' }"
              @click="moduleGroupTab = 'sales_rental'"
            >
              Sales &amp; Rental
            </button>
            <button
              type="button"
              class="mod-tab-btn"
              :class="{ active: moduleGroupTab === 'services' }"
              @click="moduleGroupTab = 'services'"
            >
              Services
            </button>
            <button
              type="button"
              class="mod-tab-btn"
              :class="{ active: moduleGroupTab === 'master' }"
              @click="moduleGroupTab = 'master'"
            >
              Technicians
            </button>
          </div>
        </div>

        <div class="mod-grid-3">
          <button
            v-for="row in filteredModuleRows"
            :key="row.name"
            type="button"
            class="mod-card"
            @mouseenter="warm(row.route)"
            @click="go(row.route)"
          >
            <div class="mod-card-top">
              <div class="mod-item-left">
                <span class="mod-badge-icon" :style="{ background: row.bg, color: row.color }">
                  <svg v-if="row.icon === 'box'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
                  <svg v-else-if="row.icon === 'clipboard'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" /></svg>
                  <svg v-else-if="row.icon === 'layers'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                  <svg v-else-if="row.icon === 'shield'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                  <svg v-else-if="row.icon === 'alert'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                  <svg v-else-if="row.icon === 'pin'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                  <svg v-else-if="row.icon === 'tool'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>
                  <svg v-else-if="row.icon === 'truck'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></svg>
                  <svg v-else width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
                </span>
                <div class="mod-text-wrap">
                  <div class="mod-name">{{ row.name }}</div>
                  <div class="mod-detail">{{ row.detail }}</div>
                </div>
              </div>

              <div class="mod-item-right">
                <span class="mod-total-pill" :style="{ background: row.bg, color: row.color }">
                  {{ row.total.toLocaleString('id-ID') }}
                </span>
                <span class="mod-go-arrow">↗</span>
              </div>
            </div>

            <div class="mod-card-bottom">
              <div class="mod-rate-bar">
                <div
                  class="mod-rate-fill"
                  :style="{ width: `${row.rate}%`, background: row.color }"
                />
              </div>
              <span class="mod-rate-pct">{{ row.rate }}% {{ row.rateLabel }}</span>
            </div>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sa-dashboard {
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding-bottom: 14px;
}

/* Header */
.sa-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.sa-title {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #0f172a;
  margin: 0;
}

.sa-subtitle {
  font-size: 13.5px;
  color: #334155;
  margin: 2px 0 0;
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
  border: 1.5px solid #cbd5e1;
  font-size: 12.5px;
  color: #1e293b;
  font-weight: 600;
}

.sa-live-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
}

.sa-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 10px;
  border: 1.5px solid #2563eb;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sa-refresh-btn:hover:not(:disabled) {
  background: #2563eb;
  color: #ffffff;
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
  padding: 12px 16px;
  border-radius: 12px;
  background: #fef2f2;
  border: 1.5px solid #fca5a5;
  color: #991b1b;
  font-size: 13.5px;
  font-weight: 600;
}

/* Base Card */
.sa-card {
  background: #ffffff;
  border: 1.5px solid #e2e8f0;
  border-radius: 14px;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
}

.clickable {
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}

.clickable:hover {
  transform: translateY(-2px);
  border-color: #94a3b8;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.08);
}

/* ROW 1: Color-Accented KPI Cards */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.kpi-card {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  border-top-width: 4px;
}

.theme-blue {
  border-top-color: #2563eb;
}
.theme-emerald {
  border-top-color: #059669;
}
.theme-amber {
  border-top-color: #d97706;
}
.theme-violet {
  border-top-color: #7c3aed;
}

.kpi-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.kpi-label-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}

.kpi-icon,
.panel-icon {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.icon-blue {
  background: #dbeafe;
  color: #1d4ed8;
}
.icon-emerald {
  background: #d1fae5;
  color: #047857;
}
.icon-amber {
  background: #fef3c7;
  color: #b45309;
}
.icon-violet {
  background: #ede9fe;
  color: #6d28d9;
}

.kpi-label {
  font-size: 14.5px;
  font-weight: 700;
  color: #0f172a;
}

.kpi-open-chip {
  font-size: 11.5px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #334155;
  transition: all 0.15s ease;
}

.kpi-card:hover .kpi-open-chip {
  background: #0f172a;
  color: #ffffff;
}

.kpi-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.kpi-value {
  font-size: 31px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #0f172a;
  line-height: 1;
}

.kpi-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.badge-blue {
  background: #dbeafe;
  color: #1e40af;
}
.badge-emerald {
  background: #d1fae5;
  color: #065f46;
}
.badge-amber {
  background: #fef3c7;
  color: #92400e;
}
.badge-rose {
  background: #fee2e2;
  color: #b91c1c;
  border: 1px solid #fca5a5;
}

.kpi-chips-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.sub-chip {
  font-size: 12px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 6px;
}

.sub-chip strong {
  font-weight: 800;
}

.chip-blue {
  background: #eff6ff;
  color: #1e40af;
}
.chip-emerald {
  background: #ecfdf5;
  color: #065f46;
}
.chip-violet {
  background: #f5f3ff;
  color: #5b21b6;
}
.chip-amber {
  background: #fffbeb;
  color: #92400e;
}
.chip-rose {
  background: #fef2f2;
  color: #991b1b;
}
.chip-slate {
  background: #f1f5f9;
  color: #1e293b;
}

/* Shared Panel Card */
.panel-card {
  padding: 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wrap-head {
  flex-wrap: wrap;
}

.panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.panel-title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}

.panel-pill {
  font-size: 12px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 7px;
  background: #f1f5f9;
  color: #1e293b;
}

.pill-emerald {
  background: #d1fae5;
  color: #065f46;
}

/* ROW 2: 3-Column Analytics Grid */
.analytics-grid-3 {
  display: grid;
  grid-template-columns: 1.15fr 1fr 1fr;
  gap: 12px;
}

.month-inspector {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 9px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  font-size: 12px;
  color: #1e293b;
}

.month-inspector-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mi-chip {
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 11.5px;
  font-weight: 600;
}

.mi-indigo {
  background: #eef2ff;
  color: #3730a3;
}
.mi-sky {
  background: #e0f2fe;
  color: #075985;
}
.mi-emerald {
  background: #d1fae5;
  color: #065f46;
}

.stacked-chart {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
}

.stacked-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 6px 4px;
  border-radius: 10px;
  border: 1.5px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: all 0.15s ease;
}

.stacked-col:hover,
.stacked-col.is-selected {
  background: #eff6ff;
  border-color: #93c5fd;
}

.stacked-total {
  font-size: 13px;
  font-weight: 800;
  color: #0f172a;
}

.stacked-bars-wrap {
  width: 100%;
  max-width: 44px;
  height: 104px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 3px;
  padding: 4px;
  border-radius: 8px;
  background: #f1f5f9;
}

.stack-seg {
  width: 100%;
  border-radius: 4px;
  transition: height 0.3s ease;
}

.seg-indigo {
  background: #4f46e5;
}
.seg-sky {
  background: #0284c7;
}
.seg-emerald {
  background: #059669;
}
.seg-empty {
  height: 5px;
  background: #cbd5e1;
}

.stacked-month {
  font-size: 12px;
  color: #1e293b;
  font-weight: 700;
}

.chart-legend {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: auto;
}

.legend-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  font-size: 11.5px;
  font-weight: 700;
  color: #1e293b;
  cursor: pointer;
  transition: all 0.15s ease;
}

.legend-btn:hover {
  border-color: #4f46e5;
  background: #f8fafc;
}

.legend-btn.active {
  background: #0f172a;
  color: #ffffff;
  border-color: #0f172a;
}

.legend-btn.dimmed {
  opacity: 0.48;
}

.legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  display: inline-block;
  flex-shrink: 0;
}

/* Vivid Job Orders Vertical Chart */
.job-bar-callout {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 9px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  font-size: 12px;
  color: #1e293b;
  min-height: 34px;
}

.jbc-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.jbc-pct {
  color: #334155;
  font-weight: 600;
}

.jbc-hint {
  color: #2563eb;
  font-weight: 700;
}

.vbar-chart {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
  flex: 1;
}

.vbar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px 4px;
  border-radius: 10px;
  border: 1.5px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: all 0.15s ease;
}

.vbar-col:hover,
.vbar-col.is-focused {
  background: #f8fafc;
  border-color: #94a3b8;
  transform: translateY(-2px);
}

.vbar-count {
  font-size: 13px;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
}

.vbar-track {
  width: 100%;
  max-width: 38px;
  height: 112px;
  display: flex;
  align-items: flex-end;
  background: #f1f5f9;
  border-radius: 9px;
  padding: 3px;
}

.vbar-fill {
  width: 100%;
  border-radius: 7px;
  transition: height 0.3s ease;
}

.vbar-label {
  font-size: 11.5px;
  color: #0f172a;
  font-weight: 700;
  text-align: center;
  line-height: 1.2;
}

/* Service Reports Compact Split */
.sr-top-split {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.semi-donut-wrap {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
}

.semi-donut-svg {
  width: 158px;
  height: 90px;
  overflow: visible;
}

.semi-donut-center {
  position: absolute;
  bottom: 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.semi-donut-pct {
  font-size: 24px;
  font-weight: 800;
  color: #0f172a;
  line-height: 1;
}

.semi-donut-sub {
  font-size: 11.5px;
  font-weight: 700;
  color: #475569;
  margin-top: 2px;
}

.sr-status-boxes {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sr-stat-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}

.sr-stat-box:hover {
  transform: translateX(-2px);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08);
}

.sr-stat-lbl {
  font-size: 12px;
  font-weight: 700;
}

.sr-stat-num {
  font-size: 15px;
  font-weight: 800;
}

.report-types-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: auto;
}

.rtype-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.06);
}

.rtype-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: #1e293b;
  font-weight: 700;
}

.rtype-val {
  font-size: 13.5px;
  font-weight: 800;
}

/* ROW 3: Full-Width 3-Column Module Overview */
.mod-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  background: #f1f5f9;
  padding: 3px;
  border-radius: 9px;
}

.mod-tab-btn {
  padding: 4px 11px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: #334155;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.mod-tab-btn.active {
  background: #2563eb;
  color: #ffffff;
  box-shadow: 0 1px 3px rgba(37, 99, 235, 0.3);
}

.mod-grid-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.mod-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 13px;
  border-radius: 11px;
  border: 1.5px solid #e2e8f0;
  background: #ffffff;
  cursor: pointer;
  text-align: left;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.mod-card:hover {
  background: #f8fafc;
  border-color: #93c5fd;
  transform: translateY(-2px);
  box-shadow: 0 6px 14px rgba(15, 23, 42, 0.06);
}

.mod-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mod-item-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.mod-text-wrap {
  min-width: 0;
}

.mod-badge-icon {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.mod-name {
  font-size: 13.5px;
  font-weight: 700;
  color: #0f172a;
}

.mod-detail {
  font-size: 12px;
  color: #334155;
  font-weight: 500;
  margin-top: 1px;
}

.mod-item-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.mod-total-pill {
  font-size: 14.5px;
  font-weight: 800;
  padding: 4px 10px;
  border-radius: 8px;
  min-width: 38px;
  text-align: center;
}

.mod-go-arrow {
  font-size: 13px;
  font-weight: 800;
  color: #64748b;
  transition: transform 0.15s ease, color 0.15s ease;
}

.mod-card:hover .mod-go-arrow {
  color: #2563eb;
  transform: translate(2px, -2px);
}

.mod-card-bottom {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mod-rate-bar {
  flex: 1;
  height: 7px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
}

.mod-rate-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
}

.mod-rate-pct {
  font-size: 11.5px;
  color: #334155;
  font-weight: 700;
  white-space: nowrap;
}

/* Responsive Breakpoints */
@media (max-width: 1240px) {
  .kpi-grid,
  .mod-grid-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .analytics-grid-3 {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .kpi-grid,
  .mod-grid-3 {
    grid-template-columns: 1fr;
  }
  .report-types-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
