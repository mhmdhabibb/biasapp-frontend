<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { prefetchRoute } from '@/router'
import { api } from '@/services/api'
import { useMasterStore } from '@/composables/useMasterStore'
import DashboardSkeleton from '@/components/ui/DashboardSkeleton.vue'
import FormModal from '@/components/ui/FormModal.vue'
import type { SuperadminDashboardStats } from '@/types'
import { getAssignedTeamDisplay, isTechnicianAssignedToJob } from '@/utils/jobTechnician'
import { getCached } from '@/utils/requestCache'

type JobCategoryKey =
  | 'service_contract'
  | 'service_external'
  | 'service_warranty'
  | 'delivery'
  | 'visit'
  | 'survey'

interface PersistedSnapshot {
  stats: SuperadminDashboardStats | null
  technicians: any[]
  jobOrders: any[]
  serviceRequests: any[]
  serviceReports?: any[]
}

const STORAGE_KEY = 'bias_sa_exec_dashboard_v3'
let memSnapshot: PersistedSnapshot | null = null

function extractList(res: any): any[] {
  if (!res) return []
  if (Array.isArray(res)) return res
  if (Array.isArray(res.data)) return res.data
  if (Array.isArray(res.data?.items)) return res.data.items
  if (Array.isArray(res.data?.data)) return res.data.data
  if (Array.isArray(res.items)) return res.items
  return []
}

function loadSnapshot(): PersistedSnapshot {
  if (memSnapshot && memSnapshot.stats) return memSnapshot
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedSnapshot
      if (parsed && parsed.stats) {
        memSnapshot = parsed
        return parsed
      }
    }
  } catch {
    /* ignore */
  }
  const cachedStats = (getCached<any>('GET:/dashboard/superadmin')?.data ?? null) as SuperadminDashboardStats | null
  return {
    stats: cachedStats,
    technicians: [],
    jobOrders: [],
    serviceRequests: [],
    serviceReports: [],
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('bias:auth-logout', () => {
    memSnapshot = null
    try {
      sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
  })
}

const router = useRouter()
const masterStore = useMasterStore()
const initial = loadSnapshot()

const stats = ref<SuperadminDashboardStats | null>(initial.stats)
const techList = ref<any[]>(
  initial.technicians.length > 0 ? initial.technicians : ((masterStore.technicians.value as any[]) || []),
)
const jobList = ref<any[]>(
  initial.jobOrders.length > 0 ? initial.jobOrders : ((masterStore.jobOrders.value as any[]) || []),
)
const srList = ref<any[]>(
  initial.serviceRequests.length > 0 ? initial.serviceRequests : ((masterStore.serviceRequests.value as any[]) || []),
)
const reportList = ref<any[]>(
  (initial.serviceReports && initial.serviceReports.length > 0)
    ? initial.serviceReports
    : ((masterStore.serviceReports.value as any[]) || []),
)

function getTodayDateKey(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// Daily & Unfinished Technician Reports filters
const reportDateFilter = ref<string>(getTodayDateKey())
const reportTechFilter = ref<string>('all')
const reportStatusFilter = ref<'all' | 'unfinished' | 'completed'>('all')

const isLoading = ref(!stats.value)
const isRefreshing = ref(false)
const errorMessage = ref('')

// Interactive states for Over SLA inspection & filtering
const showOverSlaModal = ref(false)
const overSlaTechFilter = ref<string>('all')
const overSlaTypeFilter = ref<'all' | JobCategoryKey>('all')
const activeJobTypeHover = ref<JobCategoryKey | null>(null)

async function fetchAllDashboardData(silent = false) {
  if (!silent && !stats.value) isLoading.value = true
  else isRefreshing.value = true
  errorMessage.value = ''

  try {
    const track = !silent && !stats.value
    const [statsRes, techRes, joRes, srRes, repRes] = await Promise.allSettled([
      api.get<{ data: SuperadminDashboardStats }>('/dashboard/superadmin', track, !silent),
      api.get<any>('/technicians/?page=1&limit=200', false, !silent),
      api.get<any>('/job-orders/?page=1&limit=500', false, !silent),
      api.get<any>('/service-requests/?page=1&limit=500', false, !silent),
      api.get<any>('/service-reports/?page=1&limit=500', false, !silent),
    ])

    if (statsRes.status === 'fulfilled') {
      const nextStats = (statsRes.value as any)?.data ?? (statsRes.value as any) ?? null
      if (nextStats) stats.value = nextStats
    } else if (!stats.value) {
      throw statsRes.reason
    }

    if (techRes.status === 'fulfilled') {
      const list = extractList(techRes.value).map((t: any) => ({
        ...t,
        name: t.user?.name || t.name || t.user?.username || 'Teknisi',
      }))
      if (list.length > 0 || techList.value.length === 0) techList.value = list
    }

    if (joRes.status === 'fulfilled') {
      jobList.value = extractList(joRes.value)
    }

    if (srRes.status === 'fulfilled') {
      srList.value = extractList(srRes.value)
    }

    if (repRes.status === 'fulfilled') {
      reportList.value = extractList(repRes.value)
    }

    // Warm customers silently if needed to resolve customer names on Over SLA jobs
    if ((masterStore.customers.value || []).length === 0) {
      void masterStore.refreshOnly(['customers'], false, 60000)
    }

    const nextSnap: PersistedSnapshot = {
      stats: stats.value,
      technicians: techList.value,
      jobOrders: jobList.value,
      serviceRequests: srList.value,
      serviceReports: reportList.value,
    }
    memSnapshot = nextSnap
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(nextSnap))
    } catch {
      /* ignore storage quota */
    }
  } catch (err: any) {
    if (!stats.value) {
      errorMessage.value = err?.message || 'Gagal memuat data Superadmin Dashboard.'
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
  void fetchAllDashboardData(Boolean(stats.value))
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void fetchAllDashboardData(true)
  }, 30000)
})

onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer)
})

function pct(part: number, total: number): number {
  if (!total) return 0
  return Math.round((part / total) * 100)
}

// ============================================================================
// 1. PRODUCTS SUMMARY (Installed [sebelumnya Sold], Rented, Available)
// ============================================================================
const unitsSummary = computed(() => {
  const u = stats.value?.master_data?.units
  const total = u?.total ?? 0
  const available = u?.available ?? 0
  const installed = u?.sold ?? 0
  const rented = u?.rented ?? 0
  return {
    total,
    available,
    installed,
    rented,
    availablePct: pct(available, total),
    installedPct: pct(installed, total),
    rentedPct: pct(rented, total),
  }
})

// ============================================================================
// 2. SERVICES BREAKDOWN (Service Contract, Service External, Service Warranty)
// ============================================================================
const srById = computed(() => {
  const map = new Map<string, any>()
  for (const r of srList.value) {
    if (r?.id != null) map.set(String(r.id), r)
  }
  return map
})

function isWarrantyRequest(r: any): boolean {
  if (!r) return false
  const reqNo = String(r.request_no || '').toUpperCase()
  const problem = String(r.problem_description || '')
  const svcType = String(r.service_type || '').toLowerCase()
  const custCat = String(r.customer_category || '').toLowerCase()
  if (
    reqNo.startsWith('MT-') ||
    problem.includes('[MAINTENANCE_VISIT]') ||
    svcType === 'maintenance' ||
    svcType === 'warranty' ||
    custCat === 'maintenance' ||
    custCat === 'warranty' ||
    custCat === 'service warranty'
  ) {
    return true
  }
  const linkedJo = jobList.value.find((j: any) => String(j.service_request_id || '') === String(r.id))
  const joType = String(linkedJo?.job_type || '').toLowerCase()
  return joType === 'maintenance_visit' || joType === 'maintenance' || joType === 'warranty'
}

const servicesSummary = computed(() => {
  const apiSr = stats.value?.service?.service_requests
  const apiJoMaint = stats.value?.service?.job_orders?.by_type?.maintenance ?? 0

  if (srList.value.length > 0) {
    let contractCount = 0
    let externalCount = 0
    let warrantyFromSr = 0
    let pendingCount = 0

    for (const r of srList.value) {
      const st = String(r.status || '').toLowerCase()
      if (st === 'pending' || st === 'open') pendingCount++

      if (r.is_external) {
        externalCount++
      } else if (isWarrantyRequest(r)) {
        warrantyFromSr++
      } else {
        contractCount++
      }
    }

    // Count standalone maintenance job orders that don't point to a counted warranty SR
    const standaloneMaintJos = jobList.value.filter((j: any) => {
      const jt = String(j?.job_type || '').toLowerCase()
      const isMaint =
        jt === 'maintenance' ||
        jt === 'maintenance_visit' ||
        String(j?.job_order_no || '').toUpperCase().startsWith('MT-')
      if (!isMaint) return false
      if (!j.service_request_id) return true
      const linked = srById.value.get(String(j.service_request_id))
      return !linked
    }).length

    const warrantyCount = Math.max(warrantyFromSr + standaloneMaintJos, apiJoMaint)
    const total = contractCount + externalCount + warrantyCount
    return {
      total,
      contract: contractCount,
      external: externalCount,
      warranty: warrantyCount,
      pending: pendingCount,
    }
  }

  // Fallback before srList resolves
  const ext = apiSr?.external ?? 0
  const rawInternal = apiSr?.internal ?? 0
  const warranty = apiJoMaint
  const contract = Math.max(0, rawInternal - warranty)
  return {
    total: contract + ext + warranty,
    contract,
    external: ext,
    warranty,
    pending: apiSr?.pending ?? 0,
  }
})

// ============================================================================
// 3. JOB ORDERS CLASSIFICATION, PER-TECHNICIAN MATRIX, & OVER SLA ENGINE
// ============================================================================
const JOB_TYPE_META: Record<
  JobCategoryKey,
  { label: string; shortLabel: string; color: string; bg: string; border: string; route: string }
> = {
  service_contract: {
    label: 'Service Contract',
    shortLabel: 'Service Contract',
    color: '#2563eb',
    bg: '#eff6ff',
    border: '#bfdbfe',
    route: '/customer-service/service-requests?tab=internal',
  },
  service_external: {
    label: 'Service External',
    shortLabel: 'Service External',
    color: '#ea580c',
    bg: '#fff7ed',
    border: '#fed7aa',
    route: '/customer-service/service-requests?tab=external',
  },
  service_warranty: {
    label: 'Service Warranty',
    shortLabel: 'Service Warranty',
    color: '#d97706',
    bg: '#fffbeb',
    border: '#fde68a',
    route: '/customer-service/service-requests?tab=warranty',
  },
  delivery: {
    label: 'Delivery',
    shortLabel: 'Delivery',
    color: '#059669',
    bg: '#ecfdf5',
    border: '#a7f3d0',
    route: '/accounting/delivery-orders',
  },
  visit: {
    label: 'Copier Visit',
    shortLabel: 'Copier Visit',
    color: '#7c3aed',
    bg: '#f5f3ff',
    border: '#ddd6fe',
    route: '/customer-service/copier-reports',
  },
  survey: {
    label: 'Survey',
    shortLabel: 'Survey',
    color: '#0891b2',
    bg: '#ecfeff',
    border: '#a5f3fc',
    route: '/customer-service/surveys',
  },
}

const JOB_TYPE_KEYS: JobCategoryKey[] = [
  'service_contract',
  'service_external',
  'service_warranty',
  'delivery',
  'visit',
  'survey',
]

function classifyJob(j: any): JobCategoryKey {
  const jt = String(j?.job_type || '').toLowerCase()
  if (jt === 'survey' || j?.survey_id || j?.survey) return 'survey'
  if (jt === 'delivery' || j?.delivery_order_id || j?.delivery_order) return 'delivery'
  const sr = j?.service_request || (j?.service_request_id ? srById.value.get(String(j.service_request_id)) : null)
  if (
    jt === 'maintenance' ||
    jt === 'maintenance_visit' ||
    jt === 'warranty' ||
    String(j?.job_order_no || '').toUpperCase().startsWith('MT-') ||
    String(j?.instructions || '').includes('Rutin Maintenance') ||
    isWarrantyRequest(sr)
  ) {
    return 'service_warranty'
  }
  if (jt === 'visit' || jt === 'meter_reading') return 'visit'
  if (sr?.is_external || j?.is_external) return 'service_external'
  return 'service_contract'
}

function isJobDoneOrCancelled(j: any): boolean {
  const st = String(j?.status || '').toLowerCase()
  return st === 'completed' || st === 'done' || st === 'cancelled' || st === 'canceled'
}

function isJobCompleted(j: any): boolean {
  const st = String(j?.status || '').toLowerCase()
  return st === 'completed' || st === 'done'
}

function getJobScheduledDate(j: any): string {
  return (
    j?.scheduled_date ||
    j?.delivery_order?.delivery_date ||
    j?.survey?.scheduled_date ||
    j?.service_report?.service_date ||
    j?.created_at ||
    ''
  )
}

function getJobSlaHours(j: any): number {
  const targetStr = getJobScheduledDate(j)
  if (!targetStr) return 0
  const targetMs = new Date(targetStr).getTime()
  if (Number.isNaN(targetMs)) return 0
  return (Date.now() - targetMs) / (1000 * 60 * 60)
}

function isOverSlaJob(j: any): boolean {
  if (!j || isJobDoneOrCancelled(j)) return false
  return getJobSlaHours(j) > 2
}

function formatOverdueDuration(hours: number): string {
  if (hours <= 0) return '-'
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = Math.round(hours % 24)
    return remHours > 0 ? `Lewat ${days} hari ${remHours} jam` : `Lewat ${days} hari`
  }
  return `Lewat ${hours.toFixed(1)} jam`
}

function findTechById(id: any) {
  if (!id) return undefined
  const s = String(id).trim().toLowerCase()
  return (
    techList.value.find(
      (t: any) =>
        String(t.id || '').trim().toLowerCase() === s ||
        String(t.user_id || '').trim().toLowerCase() === s,
    ) || masterStore.findTechnician(id)
  )
}

function resolveJobCustomerName(j: any): string {
  const sr = j?.service_request || (j?.service_request_id ? srById.value.get(String(j.service_request_id)) : null)
  const doObj = j?.delivery_order
  const surv = j?.survey
  const srpt = j?.service_report
  const direct =
    sr?.customer?.company_name ||
    sr?.customer?.name ||
    doObj?.customer?.company_name ||
    doObj?.customer?.name ||
    surv?.customer?.company_name ||
    surv?.customer?.name ||
    srpt?.customer?.company_name ||
    srpt?.customer?.name ||
    j?.customer?.company_name ||
    j?.customer?.name ||
    j?.customer_name ||
    doObj?.customer_name ||
    doObj?.recipient_name
  if (direct && direct !== '-') return direct

  const cid =
    j?.customer_id ||
    sr?.customer_id ||
    doObj?.customer_id ||
    surv?.customer_id ||
    srpt?.customer_id
  if (cid) {
    const c = masterStore.findCustomer(cid)
    if (c) return c.company_name || c.name || '-'
  }
  return '-'
}

function resolveJobRefNo(j: any): string {
  const sr = j?.service_request || (j?.service_request_id ? srById.value.get(String(j.service_request_id)) : null)
  return (
    j?.job_order_no ||
    j?.delivery_order?.do_number ||
    sr?.request_no ||
    j?.survey?.survey_no ||
    j?.service_report?.report_no ||
    `JO-${String(j?.id || '').slice(0, 6)}`
  )
}

function resolveJobProblem(j: any): string {
  const sr = j?.service_request || (j?.service_request_id ? srById.value.get(String(j.service_request_id)) : null)
  const raw =
    sr?.problem_description ||
    j?.instructions ||
    j?.delivery_order?.notes ||
    j?.survey?.remarks ||
    j?.service_report?.machine_problem ||
    ''
  return String(raw).replace('[MAINTENANCE_VISIT]', '').trim() || '-'
}

const enrichedJobs = computed(() => {
  return jobList.value.map((j: any) => {
    const category = classifyJob(j)
    const slaHours = getJobSlaHours(j)
    const overSla = isOverSlaJob(j)
    const completed = isJobCompleted(j)
    const active = !isJobDoneOrCancelled(j)
    const team = getAssignedTeamDisplay(j, findTechById)
    const hasTech = Boolean(j.technician_id || team.leadName || team.memberNames.length > 0)
    const techLabel = team.leadName
      ? team.memberNames.length > 0
        ? `${team.leadName} (+${team.memberNames.length})`
        : team.leadName
      : 'Belum Ditugaskan'

    return {
      raw: j,
      id: j.id,
      refNo: resolveJobRefNo(j),
      category,
      typeMeta: JOB_TYPE_META[category],
      customerName: resolveJobCustomerName(j),
      problem: resolveJobProblem(j),
      status: String(j.status || 'pending').toLowerCase(),
      scheduledAt: getJobScheduledDate(j),
      slaHours,
      overSla,
      overdueLabel: overSla ? formatOverdueDuration(slaHours) : '',
      completed,
      active,
      hasTech,
      techLabel,
    }
  })
})

const jobsOverview = computed(() => {
  const apiJo = stats.value?.service?.job_orders
  if (enrichedJobs.value.length > 0) {
    let active = 0
    let inProgress = 0
    let scheduled = 0
    let completed = 0
    let unassigned = 0
    let overSla = 0
    const byType: Record<JobCategoryKey, number> = {
      service_contract: 0,
      service_external: 0,
      service_warranty: 0,
      delivery: 0,
      visit: 0,
      survey: 0,
    }

    for (const item of enrichedJobs.value) {
      byType[item.category]++
      if (item.completed) completed++
      if (item.active) {
        active++
        if (item.status === 'in_progress') inProgress++
        else scheduled++
        if (!item.hasTech) unassigned++
      }
      if (item.overSla) overSla++
    }

    return {
      total: enrichedJobs.value.length,
      active,
      inProgress,
      scheduled,
      completed,
      unassigned,
      overSla,
      byType,
    }
  }

  return {
    total: apiJo?.total ?? 0,
    active: (apiJo?.in_progress ?? 0) + (apiJo?.scheduled ?? 0),
    inProgress: apiJo?.in_progress ?? 0,
    scheduled: apiJo?.scheduled ?? 0,
    completed: apiJo?.completed ?? 0,
    unassigned: apiJo?.unassigned ?? 0,
    overSla: apiJo?.sla_breached ?? 0,
    byType: {
      service_contract: apiJo?.by_type?.service ?? 0,
      service_external: 0,
      service_warranty: apiJo?.by_type?.maintenance ?? 0,
      delivery: apiJo?.by_type?.delivery ?? 0,
      visit: apiJo?.by_type?.visit ?? 0,
      survey: apiJo?.by_type?.survey ?? 0,
    },
  }
})

const jobTypeDistributionBars = computed(() => {
  const bt = jobsOverview.value.byType
  return JOB_TYPE_KEYS.map((key) => ({
    key,
    ...JOB_TYPE_META[key],
    value: bt[key] || 0,
  }))
})

const maxJobTypeBar = computed(() =>
  Math.max(1, ...jobTypeDistributionBars.value.map((b) => b.value)),
)

function barHeightPct(val: number): string {
  if (!val || val <= 0) return '10%'
  return `${Math.max(16, Math.round((val / maxJobTypeBar.value) * 100))}%`
}

// Per-Technician Breakdown Row
const technicianRows = computed(() => {
  return techList.value
    .map((tech: any) => {
      const tid = String(tech.id)
      const myJobs = enrichedJobs.value.filter((item) => isTechnicianAssignedToJob(item.raw, tid))
      const counts: Record<JobCategoryKey, number> = {
        service_contract: 0,
        service_external: 0,
        service_warranty: 0,
        delivery: 0,
        visit: 0,
        survey: 0,
      }
      let activeCount = 0
      let completedCount = 0
      let overSlaCount = 0

      for (const j of myJobs) {
        counts[j.category]++
        if (j.active) activeCount++
        if (j.completed) completedCount++
        if (j.overSla) overSlaCount++
      }

      const rawStatus = String(tech.status || 'available').toLowerCase()
      return {
        id: tid,
        name: tech.user?.name || tech.name || 'Teknisi',
        code: tech.employee_code || '',
        isAvailable: rawStatus === 'available',
        totalJobs: myJobs.length,
        activeCount,
        completedCount,
        overSlaCount,
        counts,
      }
    })
    .sort((a, b) => b.overSlaCount - a.overSlaCount || b.activeCount - a.activeCount || b.totalJobs - a.totalJobs)
})

const techniciansSummary = computed(() => {
  const apiTech = stats.value?.master_data?.technicians
  const total = techList.value.length > 0 ? techList.value.length : (apiTech?.total ?? 0)
  const available =
    techList.value.length > 0
      ? technicianRows.value.filter((t) => t.isAvailable).length
      : (apiTech?.available ?? 0)
  const workingCount = technicianRows.value.filter((t) => t.activeCount > 0).length
  const inactive = Math.max(0, total - available)
  return { total, available, workingCount, inactive }
})

// Over SLA Jobs List & Interactive Modal Filtering
const allOverSlaJobs = computed(() =>
  enrichedJobs.value
    .filter((j) => j.overSla)
    .sort((a, b) => b.slaHours - a.slaHours),
)

const filteredOverSlaJobs = computed(() => {
  return allOverSlaJobs.value.filter((j) => {
    if (overSlaTypeFilter.value !== 'all' && j.category !== overSlaTypeFilter.value) {
      return false
    }
    if (overSlaTechFilter.value === 'unassigned') {
      return !j.hasTech
    }
    if (overSlaTechFilter.value !== 'all') {
      return isTechnicianAssignedToJob(j.raw, overSlaTechFilter.value)
    }
    return true
  })
})

function openOverSlaDetail(techId = 'all', typeKey: 'all' | JobCategoryKey = 'all') {
  overSlaTechFilter.value = techId
  overSlaTypeFilter.value = typeKey
  showOverSlaModal.value = true
  warm('/customer-service/monitoring-service')
}

function openJobInMonitoring(refCode: string) {
  showOverSlaModal.value = false
  void router.push({
    path: '/customer-service/monitoring-service',
    query: refCode ? { q: refCode } : undefined,
  })
}

function formatDateTimeShort(val: string): string {
  if (!val) return '-'
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formattedGeneratedAt = computed(() => {
  if (!stats.value?.generated_at) return ''
  return new Date(stats.value.generated_at).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
})

// ============================================================================
// 5. DAILY TECHNICIAN REPORTS & UNFINISHED REPORTS
// ============================================================================
function toLocalDateKey(val?: string | null): string {
  if (!val) return ''
  const raw = String(val).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isReportCompleted(r: any): boolean {
  const st = String(r?.status || '').trim().toLowerCase()
  return Boolean(r?.is_completed) || st === 'completed' || st === 'done'
}

function formatReportStatusLabel(r: any): string {
  if (isReportCompleted(r)) return 'Selesai'
  const st = String(r?.status || '').trim().toLowerCase()
  if (st === 'in_progress') return 'In Progress'
  if (st === 'pending') return 'Pending'
  if (st === 'open') return 'Open'
  if (st === 'draft') return 'Draft'
  return 'Belum Selesai'
}

const jobById = computed(() => {
  const m = new Map<string, any>()
  for (const j of jobList.value) {
    if (j?.id != null) m.set(String(j.id), j)
  }
  return m
})

const enrichedReports = computed(() => {
  const reportedJobIds = new Set<string>()
  const reportedIds = new Set<string>()

  const items = reportList.value.map((r: any) => {
    if (r?.id != null) reportedIds.add(String(r.id))
    if (r?.job_order_id != null) reportedJobIds.add(String(r.job_order_id))

    const dateRaw = r?.service_date || r?.visit_date || r?.created_at || ''
    const dateKey = toLocalDateKey(dateRaw)
    const linkedJob = r?.job_order || (r?.job_order_id ? jobById.value.get(String(r.job_order_id)) : null)
    const tech = r?.technician || findTechById(r?.technician_id)
    const techId = r?.technician_id || tech?.id || ''
    const techName =
      tech?.user?.name ||
      tech?.name ||
      (linkedJob ? getAssignedTeamDisplay(linkedJob, findTechById).leadName : '') ||
      'Belum Ditentukan'
    const custName =
      r?.customer?.company_name ||
      r?.customer?.name ||
      (r?.customer_id ? masterStore.findCustomer(r.customer_id)?.company_name || masterStore.findCustomer(r.customer_id)?.name : '') ||
      (linkedJob ? resolveJobCustomerName(linkedJob) : '') ||
      '-'
    const completed = isReportCompleted(r)

    return {
      raw: r,
      id: `sr-${r.id}`,
      serviceReportId: r.id,
      reportNo: r.report_no || r.service_report_no || `SR-${String(r.id || '').slice(0, 6)}`,
      dateRaw,
      dateKey,
      serviceType: String(r.service_type || '-').replace(/_/g, ' '),
      techId: techId ? String(techId) : '',
      techName,
      linkedJob,
      customerName: custName,
      problem: String(r.machine_problem || r.repair_action || r.remarks || '-').trim() || '-',
      completed,
      statusLabel: formatReportStatusLabel(r),
    }
  })

  // Also include job orders without a service report yet (especially status === 'draft' or unfinished jobs)
  for (const j of jobList.value) {
    if (!j || j.id == null) continue
    const jId = String(j.id)
    const srId = j?.service_report?.id != null ? String(j.service_report.id) : (j?.service_report_id != null ? String(j.service_report_id) : '')
    if (reportedJobIds.has(jId) || (srId && reportedIds.has(srId))) continue

    const st = String(j.status || '').trim().toLowerCase()
    if (st === 'cancelled' || st === 'canceled') continue

    const dateRaw = getJobScheduledDate(j)
    const dateKey = toLocalDateKey(dateRaw)
    const team = getAssignedTeamDisplay(j, findTechById)
    const techName = team.leadName
      ? (team.memberNames.length > 0 ? `${team.leadName} (+${team.memberNames.length})` : team.leadName)
      : 'Belum Ditugaskan'
    const completed = isJobCompleted(j)
    const statusLabel = completed
      ? 'Selesai'
      : st === 'draft'
        ? 'Draft'
        : st === 'in_progress'
          ? 'In Progress'
          : st === 'scheduled'
            ? 'Scheduled'
            : st === 'pending'
              ? 'Pending'
              : 'Belum Selesai'

    items.push({
      raw: j,
      id: `jo-${j.id}`,
      serviceReportId: srId || null,
      reportNo: resolveJobRefNo(j),
      dateRaw,
      dateKey,
      serviceType: JOB_TYPE_META[classifyJob(j)].label,
      techId: j.technician_id ? String(j.technician_id) : '',
      techName,
      linkedJob: j,
      customerName: resolveJobCustomerName(j),
      problem: resolveJobProblem(j),
      completed,
      statusLabel,
    })
  }

  return items.sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || ''))
})

function matchesReportTech(item: any, filterTechId: string): boolean {
  if (filterTechId === 'all') return true
  if (item.techId && String(item.techId) === String(filterTechId)) return true
  if (item.linkedJob) {
    const tObj = findTechById(filterTechId)
    if (tObj && isTechnicianAssignedToJob(item.linkedJob, tObj)) return true
  }
  return false
}

const reportCountsForDateAndTech = computed(() => {
  const base = enrichedReports.value.filter((item) => {
    if (reportDateFilter.value && item.dateKey !== reportDateFilter.value) return false
    return matchesReportTech(item, reportTechFilter.value)
  })
  const completed = base.filter((i) => i.completed).length
  const unfinished = base.length - completed
  return { all: base.length, completed, unfinished }
})

const totalUnfinishedReportsCount = computed(
  () => enrichedReports.value.filter((i) => !i.completed).length,
)

const filteredReports = computed(() => {
  return enrichedReports.value.filter((item) => {
    if (reportDateFilter.value && item.dateKey !== reportDateFilter.value) return false
    if (!matchesReportTech(item, reportTechFilter.value)) return false
    if (reportStatusFilter.value === 'unfinished' && item.completed) return false
    if (reportStatusFilter.value === 'completed' && !item.completed) return false
    return true
  })
})

function showAllUnfinishedReports() {
  reportDateFilter.value = ''
  reportTechFilter.value = 'all'
  reportStatusFilter.value = 'unfinished'
}

function resetReportFiltersToday() {
  reportDateFilter.value = getTodayDateKey()
  reportTechFilter.value = 'all'
  reportStatusFilter.value = 'all'
}
</script>

<template>
  <div class="sa-dashboard">
    <!-- Header -->
    <div class="sa-header">
      <div>
        <h1 class="sa-title">Superadmin Dashboard</h1>
        <p class="sa-subtitle">
          Ringkasan Products, Services, Teknisi &amp; beban kerja per tipe, serta pemantauan Job Over SLA.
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
          @click="fetchAllDashboardData(true)"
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
      <button type="button" class="sa-refresh-btn" @click="fetchAllDashboardData(false)">Coba Lagi</button>
    </div>

    <DashboardSkeleton v-else-if="isLoading && !stats" />

    <template v-else-if="stats">
      <!-- ROW 1: 4 Fokus Utama (Products, Services, Technicians, Job Dikerjakan & Over SLA) -->
      <div class="kpi-grid">
        <!-- 1. Products -->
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
              <span class="kpi-label">Total Products</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ unitsSummary.total.toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-emerald">{{ unitsSummary.availablePct }}% Available</span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-blue">Installed: <strong>{{ unitsSummary.installed }}</strong></span>
            <span class="sub-chip chip-violet">Rented: <strong>{{ unitsSummary.rented }}</strong></span>
            <span class="sub-chip chip-emerald">Available: <strong>{{ unitsSummary.available }}</strong></span>
          </div>
        </div>

        <!-- 2. Services -->
        <div
          class="sa-card kpi-card theme-blue clickable"
          @mouseenter="warm('/customer-service/service-requests')"
          @click="go('/customer-service/service-requests')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-blue">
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
            <span class="kpi-value">{{ servicesSummary.total.toLocaleString('id-ID') }}</span>
            <span
              class="kpi-badge"
              :class="servicesSummary.pending > 0 ? 'badge-amber' : 'badge-emerald'"
            >
              {{ servicesSummary.pending }} Pending
            </span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-blue">Service Contract: <strong>{{ servicesSummary.contract }}</strong></span>
            <span class="sub-chip chip-orange">Service External: <strong>{{ servicesSummary.external }}</strong></span>
            <span class="sub-chip chip-amber">Service Warranty: <strong>{{ servicesSummary.warranty }}</strong></span>
          </div>
        </div>

        <!-- 3. Technicians -->
        <div
          class="sa-card kpi-card theme-cyan clickable"
          @mouseenter="warm('/master/technicians')"
          @click="go('/master/technicians')"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon icon-cyan">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span class="kpi-label">Jumlah Teknisi</span>
            </div>
            <span class="kpi-open-chip">Buka ↗</span>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ techniciansSummary.total.toLocaleString('id-ID') }}</span>
            <span class="kpi-badge badge-cyan">{{ techniciansSummary.workingCount }} Aktif Bertugas</span>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-emerald">Available: <strong>{{ techniciansSummary.available }}</strong></span>
            <span class="sub-chip chip-blue">Pegang Job: <strong>{{ techniciansSummary.workingCount }}</strong></span>
            <span class="sub-chip chip-slate">Inactive: <strong>{{ techniciansSummary.inactive }}</strong></span>
          </div>
        </div>

        <!-- 4. Job Dikerjakan & Over SLA (Klik Over SLA untuk lihat daftar job!) -->
        <div
          class="sa-card kpi-card"
          :class="jobsOverview.overSla > 0 ? 'theme-rose' : 'theme-violet'"
        >
          <div class="kpi-top">
            <div class="kpi-label-wrap">
              <span class="kpi-icon" :class="jobsOverview.overSla > 0 ? 'icon-rose' : 'icon-violet'">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </span>
              <span class="kpi-label">Job Orders &amp; SLA</span>
            </div>
            <button
              type="button"
              class="kpi-open-chip btn-chip"
              @mouseenter="warm('/customer-service/job-orders')"
              @click="go('/customer-service/job-orders')"
            >
              Semua Job ↗
            </button>
          </div>
          <div class="kpi-main">
            <span class="kpi-value">{{ jobsOverview.total.toLocaleString('id-ID') }}</span>
            <button
              type="button"
              class="sla-trigger-btn"
              :class="jobsOverview.overSla > 0 ? 'is-danger' : 'is-safe'"
              @click="openOverSlaDetail('all', 'all')"
            >
              <template v-if="jobsOverview.overSla > 0">
                ⚠ {{ jobsOverview.overSla }} Over SLA · Klik Lihat
              </template>
              <template v-else>
                ✓ 0 Over SLA
              </template>
            </button>
          </div>
          <div class="kpi-chips-row">
            <span class="sub-chip chip-blue">Dikerjakan (Aktif): <strong>{{ jobsOverview.active }}</strong></span>
            <span class="sub-chip chip-emerald">Selesai: <strong>{{ jobsOverview.completed }}</strong></span>
            <span v-if="jobsOverview.unassigned > 0" class="sub-chip chip-rose">
              Belum Assign: <strong>{{ jobsOverview.unassigned }}</strong>
            </span>
          </div>
        </div>
      </div>

      <!-- ROW 2: Rincian Visual Products + Services (Kiri) & Distribusi Job per Tipe + Ringkasan SLA (Kanan) -->
      <div class="mid-grid-2">
        <!-- Left Panel: Products & Pembagian Services -->
        <div class="sa-card panel-card">
          <div class="split-block">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <span class="panel-icon icon-emerald">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                    <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
                  </svg>
                </span>
                <h2 class="panel-title">Status Products ({{ unitsSummary.total }})</h2>
              </div>
              <button type="button" class="link-pill" @click="go('/master/units')">Kelola Products ↗</button>
            </div>

            <div class="three-stat-cards">
              <div class="stat-box box-blue" @click="go('/master/units')">
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Installed</span>
                  <span class="stat-box-pct">{{ unitsSummary.installedPct }}%</span>
                </div>
                <strong class="stat-box-num">{{ unitsSummary.installed }}</strong>
                <div class="stat-bar-track">
                  <div class="stat-bar-fill" :style="{ width: `${unitsSummary.installedPct}%`, background: '#2563eb' }" />
                </div>
              </div>

              <div class="stat-box box-violet" @click="go('/master/units')">
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Rented</span>
                  <span class="stat-box-pct">{{ unitsSummary.rentedPct }}%</span>
                </div>
                <strong class="stat-box-num">{{ unitsSummary.rented }}</strong>
                <div class="stat-bar-track">
                  <div class="stat-bar-fill" :style="{ width: `${unitsSummary.rentedPct}%`, background: '#7c3aed' }" />
                </div>
              </div>

              <div class="stat-box box-emerald" @click="go('/master/units')">
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Available</span>
                  <span class="stat-box-pct">{{ unitsSummary.availablePct }}%</span>
                </div>
                <strong class="stat-box-num">{{ unitsSummary.available }}</strong>
                <div class="stat-bar-track">
                  <div class="stat-bar-fill" :style="{ width: `${unitsSummary.availablePct}%`, background: '#059669' }" />
                </div>
              </div>
            </div>
          </div>

          <div class="section-divider" />

          <div class="split-block">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <span class="panel-icon icon-blue">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </span>
                <h2 class="panel-title">Pembagian Services ({{ servicesSummary.total }})</h2>
              </div>
              <button type="button" class="link-pill" @click="go('/customer-service/service-requests')">Buka Services ↗</button>
            </div>

            <div class="three-stat-cards">
              <button
                type="button"
                class="stat-box box-blue btn-reset"
                @click="go('/customer-service/service-requests?tab=internal')"
              >
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Service Contract</span>
                  <span class="stat-box-pct">{{ pct(servicesSummary.contract, servicesSummary.total) }}%</span>
                </div>
                <strong class="stat-box-num">{{ servicesSummary.contract }}</strong>
                <span class="stat-box-sub">Buka Tab Contract ↗</span>
              </button>

              <button
                type="button"
                class="stat-box box-orange btn-reset"
                @click="go('/customer-service/service-requests?tab=external')"
              >
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Service External</span>
                  <span class="stat-box-pct">{{ pct(servicesSummary.external, servicesSummary.total) }}%</span>
                </div>
                <strong class="stat-box-num">{{ servicesSummary.external }}</strong>
                <span class="stat-box-sub">Buka Tab External ↗</span>
              </button>

              <button
                type="button"
                class="stat-box box-amber btn-reset"
                @click="go('/customer-service/service-requests?tab=warranty')"
              >
                <div class="stat-box-top">
                  <span class="stat-box-lbl">Service Warranty</span>
                  <span class="stat-box-pct">{{ pct(servicesSummary.warranty, servicesSummary.total) }}%</span>
                </div>
                <strong class="stat-box-num">{{ servicesSummary.warranty }}</strong>
                <span class="stat-box-sub">Buka Service Warranty ↗</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Right Panel: Job yang Dikerjakan & Grafik Tipe Job + Klik Over SLA -->
        <div class="sa-card panel-card">
          <div class="panel-head wrap-head">
            <div class="panel-title-wrap">
              <span class="panel-icon icon-violet">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              </span>
              <h2 class="panel-title">Job yang Dikerjakan Sesuai Tipe ({{ jobsOverview.total }})</h2>
            </div>

            <button
              type="button"
              class="sla-header-btn"
              :class="{ 'has-breach': jobsOverview.overSla > 0 }"
              @click="openOverSlaDetail('all', 'all')"
            >
              <span>⚠ Over SLA: <strong>{{ jobsOverview.overSla }} Job</strong></span>
              <span class="sla-header-cta">Lihat Daftar →</span>
            </button>
          </div>

          <!-- 3 Angka Status Pengerjaan -->
          <div class="job-progress-strip">
            <div class="jps-item jps-active">
              <span class="jps-lbl">Sedang Dikerjakan (Aktif)</span>
              <strong class="jps-val">{{ jobsOverview.active }}</strong>
              <span class="jps-note">In Progress: {{ jobsOverview.inProgress }} · Terjadwal: {{ jobsOverview.scheduled }}</span>
            </div>
            <div class="jps-item jps-done">
              <span class="jps-lbl">Selesai Dikerjakan</span>
              <strong class="jps-val">{{ jobsOverview.completed }}</strong>
              <span class="jps-note">{{ pct(jobsOverview.completed, jobsOverview.total) }}% dari total job</span>
            </div>
            <button
              type="button"
              class="jps-item jps-sla btn-reset"
              @click="openOverSlaDetail('all', 'all')"
            >
              <span class="jps-lbl">Melewati Batas SLA</span>
              <strong class="jps-val">{{ jobsOverview.overSla }}</strong>
              <span class="jps-note jps-cta-link">Klik untuk lihat job Over SLA ↗</span>
            </button>
          </div>

          <!-- Grafik 6 Tipe Job Berwarna Jelas -->
          <div class="vbar-chart-6">
            <button
              v-for="bar in jobTypeDistributionBars"
              :key="bar.key"
              type="button"
              class="vbar-col"
              :class="{ 'is-focused': activeJobTypeHover === bar.key }"
              @mouseenter="activeJobTypeHover = bar.key; warm(bar.route)"
              @mouseleave="activeJobTypeHover = null"
              @click="go(bar.route)"
            >
              <span class="vbar-count" :style="{ background: bar.bg, color: bar.color, borderColor: bar.border }">
                {{ bar.value }}
              </span>
              <div class="vbar-track">
                <div
                  class="vbar-fill"
                  :style="{ height: barHeightPct(bar.value), background: bar.color }"
                />
              </div>
              <span class="vbar-label">{{ bar.shortLabel }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ROW 3: Tabel Lengkap Teknisi & Job yang Dikerjakan Sesuai Tipe Masing-Masing + Over SLA per Teknisi -->
      <div class="sa-card panel-card">
        <div class="panel-head wrap-head">
          <div class="panel-title-wrap">
            <span class="panel-icon icon-cyan">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
              </svg>
            </span>
            <div>
              <h2 class="panel-title">
                Daftar Teknisi ({{ techniciansSummary.total }}) &amp; Job yang Dikerjakan per Tipe
              </h2>
              <p class="panel-desc">
                Klik tombol merah <strong>Over SLA</strong> pada baris teknisi untuk melihat pekerjaan teknisi tersebut yang melewati batas waktu.
              </p>
            </div>
          </div>

          <div class="tech-head-badges">
            <span class="th-pill pill-blue">Aktif Dikerjakan: <strong>{{ jobsOverview.active }} Job</strong></span>
            <button
              v-if="jobsOverview.unassigned > 0"
              type="button"
              class="th-pill pill-amber clickable-pill"
              @click="go('/customer-service/job-orders')"
            >
              Belum Ditugaskan: <strong>{{ jobsOverview.unassigned }} Job ↗</strong>
            </button>
            <button
              type="button"
              class="th-pill pill-rose clickable-pill"
              @click="openOverSlaDetail('all', 'all')"
            >
              ⚠ Total Over SLA: <strong>{{ jobsOverview.overSla }} Job (Klik Lihat)</strong>
            </button>
          </div>
        </div>

        <div class="tech-table-wrap">
          <table class="tech-matrix-table">
            <thead>
              <tr>
                <th class="col-tech">Nama Teknisi</th>
                <th class="col-num">Service Contract</th>
                <th class="col-num">Service External</th>
                <th class="col-num">Service Warranty</th>
                <th class="col-num">Delivery</th>
                <th class="col-num">Copier Visit</th>
                <th class="col-num">Survey</th>
                <th class="col-work">Dikerjakan / Total</th>
                <th class="col-sla">Status Over SLA</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="technicianRows.length === 0">
                <td colspan="9" class="empty-row">Belum ada data teknisi.</td>
              </tr>
              <tr v-for="tech in technicianRows" :key="tech.id">
                <td class="col-tech">
                  <div class="tech-identity">
                    <span class="tech-avatar" :class="tech.isAvailable ? 'av-green' : 'av-slate'">
                      {{ tech.name.slice(0, 1).toUpperCase() }}
                    </span>
                    <div>
                      <div class="tech-name">{{ tech.name }}</div>
                      <span class="tech-status-dot" :class="tech.isAvailable ? 'st-avail' : 'st-off'">
                        {{ tech.isAvailable ? 'Available' : 'Inactive' }}
                      </span>
                    </div>
                  </div>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.service_contract > 0" class="type-count tc-blue">
                    {{ tech.counts.service_contract }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.service_external > 0" class="type-count tc-orange">
                    {{ tech.counts.service_external }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.service_warranty > 0" class="type-count tc-amber">
                    {{ tech.counts.service_warranty }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.delivery > 0" class="type-count tc-emerald">
                    {{ tech.counts.delivery }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.visit > 0" class="type-count tc-violet">
                    {{ tech.counts.visit }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-num">
                  <span v-if="tech.counts.survey > 0" class="type-count tc-cyan">
                    {{ tech.counts.survey }}
                  </span>
                  <span v-else class="type-zero">0</span>
                </td>

                <td class="col-work">
                  <div class="work-summary-cell">
                    <span class="ws-active">{{ tech.activeCount }} Aktif</span>
                    <span class="ws-sep">·</span>
                    <span class="ws-done">{{ tech.completedCount }} Selesai</span>
                    <span class="ws-total">({{ tech.totalJobs }})</span>
                  </div>
                </td>

                <td class="col-sla">
                  <button
                    v-if="tech.overSlaCount > 0"
                    type="button"
                    class="tech-sla-btn"
                    @click="openOverSlaDetail(tech.id, 'all')"
                  >
                    ⚠ {{ tech.overSlaCount }} Over SLA · Lihat
                  </button>
                  <span v-else class="tech-sla-safe">✓ Aman (0)</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ================================================================
           LAPORAN TEKNISI HARIAN & LAPORAN BELUM SELESAI
           ================================================================ -->
      <div class="surface-card reports-card">
        <div class="surface-card-head reports-head">
          <div>
            <h2 class="card-title">Laporan Teknisi Harian &amp; Belum Selesai</h2>
            <p class="card-desc">
              Pantau laporan kerja teknisi per hari (perorangan atau keseluruhan) serta laporan yang belum selesai
            </p>
          </div>

          <div class="reports-head-actions">
            <button
              type="button"
              class="unfinished-quick-btn"
              :class="{ active: reportStatusFilter === 'unfinished' && !reportDateFilter }"
              @click="showAllUnfinishedReports"
            >
              ⏳ Semua Belum Selesai ({{ totalUnfinishedReportsCount }})
            </button>
            <button
              type="button"
              class="link-pill"
              @mouseenter="warm('/customer-service/service-reports')"
              @click="go('/customer-service/service-reports')"
            >
              Service Reports →
            </button>
          </div>
        </div>

        <!-- Filter Bar -->
        <div class="reports-filter-bar">
          <div class="rep-filter-group">
            <label class="rep-filter-lbl" for="rep-date">Tanggal</label>
            <input
              id="rep-date"
              v-model="reportDateFilter"
              type="date"
              class="rep-input"
            />
            <div class="rep-segmented">
              <button
                type="button"
                class="rep-seg-btn"
                :class="{ active: reportDateFilter === getTodayDateKey() }"
                @click="resetReportFiltersToday"
              >
                Hari Ini
              </button>
              <button
                type="button"
                class="rep-seg-btn"
                :class="{ active: !reportDateFilter }"
                @click="reportDateFilter = ''"
              >
                Semua
              </button>
            </div>
          </div>

          <div class="rep-filter-group">
            <label class="rep-filter-lbl" for="rep-tech">Teknisi</label>
            <select id="rep-tech" v-model="reportTechFilter" class="rep-select">
              <option value="all">Semua Teknisi (Keseluruhan)</option>
              <option v-for="t in technicianRows" :key="t.id" :value="t.id">
                {{ t.name }}
              </option>
            </select>
          </div>

          <div class="rep-status-tabs">
            <button
              type="button"
              class="rep-tab"
              :class="{ active: reportStatusFilter === 'all' }"
              @click="reportStatusFilter = 'all'"
            >
              Semua ({{ reportCountsForDateAndTech.all }})
            </button>
            <button
              type="button"
              class="rep-tab tab-warn"
              :class="{ active: reportStatusFilter === 'unfinished' }"
              @click="reportStatusFilter = 'unfinished'"
            >
              Belum Selesai ({{ reportCountsForDateAndTech.unfinished }})
            </button>
            <button
              type="button"
              class="rep-tab tab-ok"
              :class="{ active: reportStatusFilter === 'completed' }"
              @click="reportStatusFilter = 'completed'"
            >
              Selesai ({{ reportCountsForDateAndTech.completed }})
            </button>
          </div>
        </div>

        <div class="tech-table-wrap">
          <table class="tech-matrix-table reports-table">
            <thead>
              <tr>
                <th>No. Laporan</th>
                <th>Tanggal</th>
                <th>Teknisi</th>
                <th>Customer</th>
                <th>Tipe / Masalah</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="filteredReports.length === 0">
                <td colspan="7" class="empty-row">
                  Tidak ada laporan untuk filter tanggal, teknisi, dan status yang dipilih.
                </td>
              </tr>
              <tr v-for="rep in filteredReports.slice(0, 50)" :key="rep.id">
                <td class="mono-bold">{{ rep.reportNo }}</td>
                <td class="rep-date-cell">{{ rep.dateKey || '-' }}</td>
                <td>
                  <span class="sla-tech-assigned">{{ rep.techName }}</span>
                </td>
                <td class="sla-cust-name">{{ rep.customerName }}</td>
                <td>
                  <div class="rep-type-sub">{{ rep.serviceType }}</div>
                  <div class="sla-prob-text">{{ rep.problem }}</div>
                </td>
                <td>
                  <span
                    class="rep-status-pill"
                    :class="rep.completed ? 'st-done' : 'st-unfinished'"
                  >
                    {{ rep.statusLabel }}
                  </span>
                </td>
                <td>
                  <button
                    v-if="rep.serviceReportId"
                    type="button"
                    class="sla-open-job-btn"
                    @click="go(`/shared/service-reports/${rep.serviceReportId}`)"
                  >
                    Lihat Form ↗
                  </button>
                  <button
                    v-else
                    type="button"
                    class="sla-open-job-btn"
                    @click="openJobInMonitoring(rep.reportNo)"
                  >
                    Buka Job ↗
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <!-- MODAL DETAIL DAFTAR PEKERJAAN OVER SLA -->
    <FormModal
      :open="showOverSlaModal"
      title="Daftar Pekerjaan Over SLA"
      max-width="1020px"
      @close="showOverSlaModal = false"
    >
      <div class="sla-modal-body">
        <!-- Filter Bar -->
        <div class="sla-filter-bar">
          <div class="sla-filter-group">
            <label class="sla-filter-lbl">Filter Teknisi:</label>
            <select v-model="overSlaTechFilter" class="sla-select">
              <option value="all">Semua Teknisi &amp; Unassigned ({{ allOverSlaJobs.length }})</option>
              <option value="unassigned">Belum Ditugaskan</option>
              <option v-for="t in technicianRows" :key="t.id" :value="t.id">
                {{ t.name }} ({{ t.overSlaCount }} Over SLA)
              </option>
            </select>
          </div>

          <div class="sla-filter-group">
            <label class="sla-filter-lbl">Tipe Job:</label>
            <select v-model="overSlaTypeFilter" class="sla-select">
              <option value="all">Semua Tipe Job</option>
              <option v-for="key in JOB_TYPE_KEYS" :key="key" :value="key">
                {{ JOB_TYPE_META[key].label }}
              </option>
            </select>
          </div>

          <div class="sla-count-summary">
            Menampilkan <strong>{{ filteredOverSlaJobs.length }}</strong> pekerjaan Over SLA
          </div>
        </div>

        <div v-if="filteredOverSlaJobs.length === 0" class="sla-empty">
          Tidak ada pekerjaan Over SLA untuk filter yang dipilih.
        </div>

        <div v-else class="sla-list-scroll">
          <table class="sla-detail-table">
            <thead>
              <tr>
                <th>No. Job / Ref</th>
                <th>Tipe Job</th>
                <th>Customer &amp; Keterangan</th>
                <th>Teknisi</th>
                <th>Jadwal &amp; Keterlambatan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in filteredOverSlaJobs" :key="item.id">
                <td class="mono-bold">{{ item.refNo }}</td>
                <td>
                  <span
                    class="sla-type-pill"
                    :style="{ background: item.typeMeta.bg, color: item.typeMeta.color, borderColor: item.typeMeta.border }"
                  >
                    {{ item.typeMeta.label }}
                  </span>
                </td>
                <td>
                  <div class="sla-cust-name">{{ item.customerName }}</div>
                  <div class="sla-prob-text">{{ item.problem }}</div>
                </td>
                <td>
                  <span :class="item.hasTech ? 'sla-tech-assigned' : 'sla-tech-unassigned'">
                    {{ item.techLabel }}
                  </span>
                </td>
                <td>
                  <div class="sla-sched-date">{{ formatDateTimeShort(item.scheduledAt) }}</div>
                  <span class="sla-overdue-badge">{{ item.overdueLabel }}</span>
                </td>
                <td>
                  <button
                    type="button"
                    class="sla-open-job-btn"
                    @mouseenter="warm('/customer-service/monitoring-service')"
                    @click="openJobInMonitoring(item.refNo)"
                  >
                    Buka Job ↗
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <template #footer>
        <button type="button" class="sa-refresh-btn" @click="openJobInMonitoring('')">
          Buka Halaman Monitoring Service ↗
        </button>
        <button type="button" class="sla-close-btn" @click="showOverSlaModal = false">
          Tutup
        </button>
      </template>
    </FormModal>
  </div>
</template>

<style scoped>
.sa-dashboard {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 18px;
}

.btn-reset {
  font-family: inherit;
  text-align: left;
  cursor: pointer;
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

/* ROW 1: 4 KPI Cards */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.kpi-card {
  padding: 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top-width: 4px;
}

.theme-blue { border-top-color: #2563eb; }
.theme-emerald { border-top-color: #059669; }
.theme-cyan { border-top-color: #0891b2; }
.theme-violet { border-top-color: #7c3aed; }
.theme-rose { border-top-color: #dc2626; }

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

.icon-blue { background: #dbeafe; color: #1d4ed8; }
.icon-emerald { background: #d1fae5; color: #047857; }
.icon-cyan { background: #cffafe; color: #0e7490; }
.icon-violet { background: #ede9fe; color: #6d28d9; }
.icon-rose { background: #fee2e2; color: #b91c1c; }

.kpi-label {
  font-size: 14.5px;
  font-weight: 700;
  color: #0f172a;
}

.kpi-open-chip {
  font-size: 11.5px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #334155;
  border: 1px solid #e2e8f0;
  transition: all 0.15s ease;
}

.btn-chip {
  cursor: pointer;
}

.kpi-card:hover .kpi-open-chip,
.btn-chip:hover {
  background: #0f172a;
  color: #ffffff;
  border-color: #0f172a;
}

.kpi-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.kpi-value {
  font-size: 32px;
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

.badge-emerald { background: #d1fae5; color: #065f46; }
.badge-amber { background: #fef3c7; color: #92400e; }
.badge-cyan { background: #cffafe; color: #155e75; }

.sla-trigger-btn {
  display: inline-flex;
  align-items: center;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.sla-trigger-btn.is-danger {
  background: #dc2626;
  color: #ffffff;
  border: 1.5px solid #b91c1c;
  box-shadow: 0 2px 8px rgba(220, 38, 38, 0.28);
}

.sla-trigger-btn.is-danger:hover {
  background: #b91c1c;
  transform: scale(1.03);
}

.sla-trigger-btn.is-safe {
  background: #d1fae5;
  color: #065f46;
  border: 1px solid #a7f3d0;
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

.sub-chip strong { font-weight: 800; }

.chip-blue { background: #eff6ff; color: #1e40af; }
.chip-emerald { background: #ecfdf5; color: #065f46; }
.chip-violet { background: #f5f3ff; color: #5b21b6; }
.chip-orange { background: #fff7ed; color: #c2410c; }
.chip-amber { background: #fffbeb; color: #92400e; }
.chip-rose { background: #fef2f2; color: #991b1b; }
.chip-slate { background: #f1f5f9; color: #1e293b; }

/* ROW 2: Mid 2-Column Breakdown */
.mid-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 12px;
}

.panel-card {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.split-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-divider {
  height: 1px;
  background: #e2e8f0;
  margin: 2px 0;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.wrap-head {
  flex-wrap: wrap;
}

.panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}

.panel-title {
  font-size: 15.5px;
  font-weight: 800;
  color: #0f172a;
  margin: 0;
}

.panel-desc {
  font-size: 12.5px;
  color: #334155;
  margin: 2px 0 0;
}

.link-pill {
  font-size: 12px;
  font-weight: 700;
  color: #1d4ed8;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 4px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.link-pill:hover {
  background: #2563eb;
  color: #ffffff;
}

.three-stat-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}

.stat-box {
  padding: 11px 12px;
  border-radius: 11px;
  border: 1.5px solid;
  display: flex;
  flex-direction: column;
  gap: 5px;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.stat-box:hover {
  transform: translateY(-2px);
  box-shadow: 0 5px 12px rgba(15, 23, 42, 0.08);
}

.box-blue { background: #eff6ff; border-color: #bfdbfe; color: #1e3a8a; }
.box-violet { background: #f5f3ff; border-color: #ddd6fe; color: #4c1d95; }
.box-emerald { background: #ecfdf5; border-color: #a7f3d0; color: #064e3b; }
.box-orange { background: #fff7ed; border-color: #fed7aa; color: #7c2d12; }
.box-amber { background: #fffbeb; border-color: #fde68a; color: #78350f; }

.stat-box-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.stat-box-lbl {
  font-size: 12.5px;
  font-weight: 800;
}

.stat-box-pct {
  font-size: 11.5px;
  font-weight: 700;
  opacity: 0.85;
}

.stat-box-num {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.05;
  color: #0f172a;
}

.stat-box-sub {
  font-size: 11px;
  font-weight: 700;
  opacity: 0.9;
}

.stat-bar-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.1);
  overflow: hidden;
}

.stat-bar-fill {
  height: 100%;
  border-radius: 999px;
}

/* Right Panel: Job Progress + 6-Bar Type Chart */
.sla-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 9px;
  border: 1.5px solid #cbd5e1;
  background: #f8fafc;
  color: #1e293b;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sla-header-btn.has-breach {
  background: #fef2f2;
  border-color: #f87171;
  color: #b91c1c;
}

.sla-header-btn.has-breach:hover {
  background: #dc2626;
  color: #ffffff;
  border-color: #dc2626;
}

.sla-header-cta {
  font-weight: 800;
  text-decoration: underline;
}

.job-progress-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}

.jps-item {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1.5px solid;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.jps-active { background: #eff6ff; border-color: #bfdbfe; color: #1e3a8a; }
.jps-done { background: #ecfdf5; border-color: #a7f3d0; color: #064e3b; }
.jps-sla {
  background: #fef2f2;
  border-color: #fca5a5;
  color: #991b1b;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.jps-sla:hover {
  transform: translateY(-2px);
  border-color: #dc2626;
  box-shadow: 0 4px 12px rgba(220, 38, 38, 0.15);
}

.jps-lbl {
  font-size: 12px;
  font-weight: 700;
}

.jps-val {
  font-size: 24px;
  font-weight: 800;
  color: #0f172a;
  line-height: 1.1;
}

.jps-sla .jps-val {
  color: #dc2626;
}

.jps-note {
  font-size: 11.5px;
  font-weight: 600;
  color: #334155;
}

.jps-cta-link {
  color: #b91c1c;
  font-weight: 800;
  text-decoration: underline;
}

.vbar-chart-6 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
  flex: 1;
  padding-top: 4px;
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
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid;
}

.vbar-track {
  width: 100%;
  max-width: 38px;
  height: 106px;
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

/* ROW 3: Technician Workload & Over SLA Matrix Table */
.tech-head-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.th-pill {
  font-size: 12.5px;
  font-weight: 700;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1.5px solid;
}

.pill-blue { background: #eff6ff; color: #1e40af; border-color: #bfdbfe; }
.pill-amber { background: #fffbeb; color: #92400e; border-color: #fde68a; }
.pill-rose { background: #fef2f2; color: #b91c1c; border-color: #fca5a5; }

.clickable-pill {
  cursor: pointer;
  transition: all 0.15s ease;
}

.clickable-pill:hover {
  filter: brightness(0.96);
  transform: translateY(-1px);
}

.tech-table-wrap {
  overflow-x: auto;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
}

.tech-matrix-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13.5px;
}

.tech-matrix-table th {
  background: #f8fafc;
  color: #0f172a;
  font-size: 12.5px;
  font-weight: 800;
  padding: 11px 10px;
  border-bottom: 2px solid #cbd5e1;
  white-space: nowrap;
}

.tech-matrix-table td {
  padding: 10px;
  border-bottom: 1px solid #e2e8f0;
  vertical-align: middle;
}

.tech-matrix-table tbody tr:last-child td {
  border-bottom: none;
}

.tech-matrix-table tbody tr:hover {
  background: #f8fafc;
}

.col-tech {
  text-align: left;
  min-width: 175px;
}

.col-num {
  text-align: center;
  width: 10%;
}

.col-work {
  text-align: center;
  min-width: 165px;
  white-space: nowrap;
}

.col-sla {
  text-align: center;
  min-width: 155px;
  white-space: nowrap;
}

.tech-identity {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tech-avatar {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 800;
  flex-shrink: 0;
}

.av-green { background: #d1fae5; color: #065f46; }
.av-slate { background: #e2e8f0; color: #475569; }

.tech-name {
  font-size: 14px;
  font-weight: 800;
  color: #0f172a;
}

.tech-status-dot {
  font-size: 11.5px;
  font-weight: 700;
}

.st-avail { color: #059669; }
.st-off { color: #64748b; }

.type-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 800;
}

.tc-blue { background: #dbeafe; color: #1e40af; }
.tc-orange { background: #ffedd5; color: #c2410c; }
.tc-amber { background: #fef3c7; color: #92400e; }
.tc-emerald { background: #d1fae5; color: #065f46; }
.tc-violet { background: #ede9fe; color: #5b21b6; }
.tc-cyan { background: #cffafe; color: #155e75; }

.type-zero {
  color: #94a3b8;
  font-weight: 600;
  font-size: 13px;
}

.work-summary-cell {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
}

.ws-active {
  font-weight: 800;
  color: #1d4ed8;
}

.ws-sep {
  color: #94a3b8;
}

.ws-done {
  font-weight: 700;
  color: #047857;
}

.ws-total {
  font-weight: 700;
  color: #475569;
}

.tech-sla-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: 999px;
  background: #fee2e2;
  color: #b91c1c;
  border: 1.5px solid #f87171;
  font-size: 12.5px;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tech-sla-btn:hover {
  background: #dc2626;
  color: #ffffff;
  border-color: #dc2626;
}

.tech-sla-safe {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #047857;
  font-size: 12px;
  font-weight: 700;
}

.empty-row {
  text-align: center;
  color: #64748b;
  padding: 24px !important;
}

/* OVER SLA DETAIL MODAL */
.sla-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sla-filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
}

.sla-filter-group {
  display: flex;
  align-items: center;
  gap: 7px;
}

.sla-filter-lbl {
  font-size: 12.5px;
  font-weight: 800;
  color: #0f172a;
}

.sla-select {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1.5px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 13px;
  font-weight: 600;
}

.sla-count-summary {
  margin-left: auto;
  font-size: 13px;
  color: #b91c1c;
  font-weight: 700;
}

.sla-empty {
  padding: 28px;
  text-align: center;
  background: #ecfdf5;
  color: #065f46;
  font-weight: 700;
  border-radius: 10px;
}

.sla-list-scroll {
  max-height: 60vh;
  overflow-y: auto;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.sla-detail-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.sla-detail-table th {
  position: sticky;
  top: 0;
  background: #f1f5f9;
  color: #0f172a;
  font-weight: 800;
  padding: 10px 12px;
  text-align: left;
  border-bottom: 2px solid #cbd5e1;
}

.sla-detail-table td {
  padding: 10px 12px;
  border-bottom: 1px solid #e2e8f0;
  vertical-align: middle;
}

.mono-bold {
  font-family: monospace;
  font-weight: 800;
  color: #0f172a;
  white-space: nowrap;
}

.sla-type-pill {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid;
  font-size: 11.5px;
  font-weight: 800;
  white-space: nowrap;
}

.sla-cust-name {
  font-weight: 800;
  color: #0f172a;
}

.sla-prob-text {
  font-size: 12px;
  color: #475569;
  margin-top: 2px;
}

.sla-tech-assigned {
  font-weight: 700;
  color: #1e293b;
}

.sla-tech-unassigned {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  background: #fee2e2;
  color: #b91c1c;
  font-size: 11.5px;
  font-weight: 800;
}

.sla-sched-date {
  font-size: 12px;
  color: #334155;
  font-weight: 600;
}

.sla-overdue-badge {
  display: inline-block;
  margin-top: 3px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #dc2626;
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 800;
}

.sla-open-job-btn {
  padding: 5px 11px;
  border-radius: 8px;
  background: #eff6ff;
  border: 1px solid #93c5fd;
  color: #1d4ed8;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
}

.sla-open-job-btn:hover {
  background: #2563eb;
  color: #ffffff;
}

.sla-close-btn {
  padding: 7px 16px;
  border-radius: 10px;
  border: 1.5px solid #cbd5e1;
  background: #ffffff;
  color: #1e293b;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

/* Daily & Unfinished Reports Card */
.reports-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: nowrap;
}

.reports-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.unfinished-quick-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1.5px solid #fcd34d;
  background: #fef3c7;
  color: #b45309;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.unfinished-quick-btn.active,
.unfinished-quick-btn:hover {
  background: #f59e0b;
  border-color: #d97706;
  color: #ffffff;
}

.reports-head-actions .link-pill {
  height: 32px;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}

.reports-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  margin-bottom: 12px;
}

.rep-filter-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.rep-filter-lbl {
  font-size: 12.5px;
  font-weight: 700;
  color: #475569;
}

.rep-input,
.rep-select {
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1.5px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 12.5px;
  font-weight: 600;
}

.rep-select {
  min-width: 210px;
}

.rep-segmented {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 2px;
  border-radius: 8px;
  border: 1.5px solid #cbd5e1;
  background: #ffffff;
  gap: 2px;
}

.rep-seg-btn {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #475569;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.rep-seg-btn.active {
  background: #0f172a;
  color: #ffffff;
}

.rep-status-tabs {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.rep-tab {
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1.5px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.rep-tab.active {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.rep-tab.tab-warn.active {
  background: #d97706;
  border-color: #d97706;
  color: #ffffff;
}

.rep-tab.tab-ok.active {
  background: #059669;
  border-color: #059669;
  color: #ffffff;
}

.reports-table th,
.reports-table td {
  text-align: left;
  vertical-align: middle;
}

.reports-table th:nth-child(6),
.reports-table td:nth-child(6),
.reports-table th:nth-child(7),
.reports-table td:nth-child(7) {
  text-align: center;
}

.reports-table .empty-row {
  text-align: center;
  padding: 28px 16px;
  color: #64748b;
  font-size: 13px;
}

.rep-date-cell {
  font-size: 12.5px;
  font-weight: 600;
  color: #334155;
  white-space: nowrap;
}

.rep-type-sub {
  font-size: 11.5px;
  font-weight: 700;
  text-transform: capitalize;
  color: #2563eb;
  margin-bottom: 2px;
}

.rep-status-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}

.rep-status-pill.st-done {
  background: #dcfce7;
  color: #15803d;
}

.rep-status-pill.st-unfinished {
  background: #fef3c7;
  color: #b45309;
}

@media (max-width: 900px) {
  .reports-head {
    flex-wrap: wrap;
  }
}

/* Responsive */
@media (max-width: 1240px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .mid-grid-2 {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .kpi-grid,
  .three-stat-cards,
  .job-progress-strip {
    grid-template-columns: 1fr;
  }
  .vbar-chart-6 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
