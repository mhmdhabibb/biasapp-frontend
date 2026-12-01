<script setup lang="ts">
// @ts-nocheck
import PageHeader from '@/components/ui/PageHeader.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import FormModal from '@/components/ui/FormModal.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import SignaturePad from '@/components/ui/SignaturePad.vue'
import { useAuth } from '@/composables/useAuth'
import { useMasterStore } from '@/composables/useMasterStore'
import { usePermission } from '@/composables/usePermission'
import { useDemoMode } from '@/composables/useDemoMode'
import { useToast } from '@/composables/useToast'
import { api } from '@/services/api'
import { resources } from '@/services/resource.service'
import { isTechnicianAssignedToJob, isLeadTechnicianForJob, getJobMemberTechIds, isMemberTechnicianForJob } from '@/utils/jobTechnician'
import { isJobOverSla, formatJobSlaLabel } from '@/utils/jobSla'
import { resolveTransactionCustomerType } from '@/utils/customerType'
import { findPreviousServiceReportMeter } from '@/utils/meterReading'
import { hasDeliveryHistory } from '@/utils/printDeliveryHistory'
import { compressSurveyImage, downloadSurveyAttachment, formatFileSize, isImageFile, MAX_SURVEY_FILE_BYTES, normalizeSurveyPhotos, uploadSurveyAttachments } from '@/utils/surveyFiles'
import { normalizeRole } from '@/router/role-access'
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const toast = useToast()
const { can } = usePermission()
const route = useRoute()
const router = useRouter()
const { currentUser } = useAuth()
const userRole = computed(() => normalizeRole(currentUser.value?.role))
const isTechnician = computed(() => userRole.value === 'technician')
const isSuperadminOrAdmin = computed(() => userRole.value === 'admin')
const myTechId = computed(() => getTechnicianIdByUser(currentUser.value?.id || null))
const { isDemoMode, fetchDemoMode } = useDemoMode()

const {
  serviceReports,
  jobOrders,
  contractItems,
  deliveryOrders,
  rents,
  sales,
  findCustomer,
  findUnit,
  findProduct,
  findTechnician,
  getTechnicianIdByUser,
  refreshInBackground,
  refreshOnly,
  formatUnitDisplayName,
} = useMasterStore()

const serviceId = String(route.params.id)
const directJobData = ref<any>(null)
const job = computed(() => {
  if (directJobData.value) return directJobData.value
  const foundJo = jobOrders.value.find(j => String(j.id) === serviceId)
  if (foundJo) return foundJo
  const foundSr = serviceReports.value.find(sr => String(sr.id) === serviceId)
  if (foundSr) {
    const isCopier = String(foundSr.service_type || '').toLowerCase() === 'copier'
    return {
      id: foundSr.id,
      job_order_no: foundSr.report_no || `SR-${foundSr.id}`,
      job_type: isCopier ? 'copier' : (foundSr.service_type || 'service'),
      status: foundSr.status || 'completed',
      technician_id: foundSr.technician_id,
      technician: foundSr.technician || findTechnician(foundSr.technician_id),
      scheduled_date: foundSr.service_date || foundSr.created_at,
      service_date: foundSr.service_date,
      instructions: foundSr.machine_problem || foundSr.repair_action || '',
      problem_description: foundSr.machine_problem,
      customer_id: foundSr.customer_id,
      customer: foundSr.customer || findCustomer(foundSr.customer_id),
      unit_id: foundSr.unit_id,
      unit: foundSr.unit || findUnit(foundSr.unit_id),
      service_report_id: foundSr.id,
      service_report: foundSr,
      is_adapted_sr: true,
      is_copier: isCopier,
    }
  }
  return null
})

function hasDeliveryOrder(j: any): boolean {
  if (!j) return false
  if (j.delivery_order_id) return true
  const d = j.delivery_order
  return !!d && (!!d.id || !!d.do_number)
}
const isDeliveryJob = computed(() => hasDeliveryOrder(job.value))
const isSurveyJob = computed(() => {
  const j: any = job.value
  return String(j?.job_type || '').toLowerCase() === 'survey' || !!j?.survey_id || !!j?.survey
})
const surveyData = computed(() => (directJobData.value as any)?.survey || (job.value as any)?.survey || null)
const surveyCustomer = computed(() => surveyData.value?.customer || findCustomer(surveyData.value?.customer_id || null) || null)

const deliveryOrder = computed(() => {
  const d = (job.value as any)?.delivery_order
  if (d && (d.id || d.do_number)) return d
  const doId = (job.value as any)?.delivery_order_id
  if (doId) {
    return ((deliveryOrders.value || []) as any[]).find((x: any) => String(x.id) === String(doId)) || null
  }
  return null
})
const doCustomer = computed(() => deliveryOrder.value?.customer || findCustomer(deliveryOrder.value?.customer_id || null) || null)

const serviceReportFromStore = computed(() => {
  if (isSurveyJob.value) return null
  const directSr = directJobData.value?.service_report || directJobData.value?.ServiceReport
  if (directSr) return directSr
  return serviceReports.value.find(sr => String(sr.job_order_id) === String(job.value?.id) || String(sr.id) === serviceId)
})
const fullServiceReportData = ref<any>(null)

const serviceReport = computed(() => {
  // Merge: full API data takes priority, store data as fallback
  const storeData = serviceReportFromStore.value
  const apiData = fullServiceReportData.value
  if (apiData && storeData) return { ...storeData, ...apiData }
  return apiData || storeData || null
})

async function fetchFullServiceReport() {
  const sr = serviceReportFromStore.value
  if (!sr) return
  try {
    const res: any = await api.get(`/service-reports/${sr.id}`)
    fullServiceReportData.value = res.data?.data || res.data
  } catch { /* ignore, will use store data */ }
}

const isVisitJob = computed(() => {
  const j: any = job.value
  const sr: any = serviceReport.value
  return (
    String(j?.job_type || '').toLowerCase() === 'visit' ||
    String(j?.taskType || '').toLowerCase() === 'visit' ||
    String(sr?.service_type || '').toLowerCase() === 'copier'
  )
})

const resolvedScheduledDate = computed(() => {
  const j: any = job.value
  const d: any = deliveryOrder.value
  const sr: any = serviceReport.value
  return j?.scheduled_date || d?.delivery_date || sr?.service_date || j?.created_at || ''
})

const toLocalYmd = (raw: any) => {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const isBlockedByScheduleDate = computed(() => {
  if (isDemoMode.value) return false
  if (!isTechnician.value) return false
  const schedYmd = toLocalYmd(resolvedScheduledDate.value)
  if (!schedYmd) return false
  return schedYmd > toLocalYmd(new Date())
})

// ── Delivery jobs (JO dari delivery order) ──
const isDeliveredOrCompleted = computed(() => ['delivered', 'completed'].includes(String(job.value?.status || '').toLowerCase()) || !!job.value?.is_completed)

const isLeadTech = computed(() => {
  if (userRole.value !== 'technician') return true
  if (!job.value || !myTechId.value) return false
  return isLeadTechnicianForJob(job.value, myTechId.value)
})

const isMemberTech = computed(() => {
  if (userRole.value !== 'technician') return false
  if (!job.value || !myTechId.value) return false
  return isMemberTechnicianForJob(job.value, myTechId.value)
})

const isEditable = computed(() => {
  if (isDeliveredOrCompleted.value) return false
  if (isBlockedByScheduleDate.value) return false
  if (userRole.value === 'admin' || userRole.value === 'superadmin') return true
  if (userRole.value === 'technician') {
    // Only the lead technician (Kepala) can fill/edit a job; members and other technicians are read-only
    return isLeadTech.value
  }
  return false
})
const canManageSr = computed(() => isEditable.value && (can('service_report:update') || isTechnician.value || isSuperadminOrAdmin.value))
const canManageDo = computed(() => isEditable.value && (can('delivery_order:update') || isTechnician.value || isSuperadminOrAdmin.value))

const customer = computed(() => findCustomer(job.value?.customer_id || job.value?.service_request?.customer_id || (serviceReport.value as any)?.customer_id || null))
// Job order visit (copier) tidak punya unit_id sendiri — unit ada di service report
// yang terhubung via service_report_id, jadi sertakan sebagai fallback.
const unit = computed(() => findUnit(job.value?.unit_id || job.value?.service_request?.unit_id || (serviceReport.value as any)?.unit_id || null) || (serviceReport.value as any)?.unit || null)
const contract = computed(() => {
  const uid = job.value?.unit_id || job.value?.service_request?.unit_id || (serviceReport.value as any)?.unit_id || (unit.value as any)?.id || null
  if (!uid) return null
  return contractItems.value.find(ci => String(ci.unit_id) === String(uid)) || null
})

const displayJobOrderNo = computed(() => {
  const j: any = job.value
  if (!j) return '-'
  if (isVisitJob.value || String(j.job_order_no || '').startsWith('JOV') || (serviceReport.value as any)?.service_type === 'copier') {
    return (serviceReport.value as any)?.report_no || (j.job_order_no ? j.job_order_no.replace(/^JOV/, 'CPR') : 'CPR')
  }
  return (j.job_order_no || j.service_request?.request_no || j.delivery_order?.do_number || j.survey?.survey_no || '-').replace(/^JOV/, 'CPR')
})

const isPreparingForm = ref(false)
const servicePhotoZoom = ref<string | null>(null)
function isRenderablePhoto(val: any): boolean {
  if (typeof val !== 'string') return false
  const s = val.trim()
  if (!s || s === 'has_photo' || s === 'null' || s === 'undefined') return false
  return s.startsWith('data:image') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/')
}

watchEffect(() => {
  if (userRole.value === 'technician' && job.value && myTechId.value && !isTechnicianAssignedToJob(job.value, myTechId.value)) {
    toast.error('Unauthorized or Service Not Found')
    router.replace('/technician/dashboard')
  }
})

async function fetchDirectJob() {
  if (!serviceId) return
  try {
    const res: any = await api.get(`/job-orders/${serviceId}`, true, false)
    const data = res?.data?.data || res?.data || res
    if (data && data.id) {
      directJobData.value = data
      const doId = data.delivery_order_id || data.delivery_order?.id
      if (doId) {
        try {
          const doRes: any = await api.get(`/delivery-orders/${doId}`)
          const doData = doRes?.data?.data || doRes?.data || doRes
          if (doData && doData.id) {
            directJobData.value.delivery_order = doData
          }
        } catch (e) {
          console.warn('Failed to fetch delivery order directly:', e)
        }
      }
      initDoForm(true)
    }
  } catch (e) {
    console.warn('Failed to fetch job directly:', e)
  }
}

const resolvedDeliveryAddress = computed(() => {
  const d: any = deliveryOrder.value
  const j: any = job.value
  const custId = String(customer.value?.id || doCustomer.value?.id || j?.customer_id || j?.service_request?.customer_id || '')
  const uid = String(unit.value?.id || j?.unit_id || j?.service_request?.unit_id || '')

  // 0. Direct from delivery order / item placement_location (most specific)
  if (d?.delivery_address && String(d.delivery_address).trim()) {
    return String(d.delivery_address).trim()
  }
  const doItemAddr = (d?.delivery_order_items || []).find((it: any) => String(it.delivery_address || '').trim())?.delivery_address
  if (doItemAddr && String(doItemAddr).trim()) {
    return String(doItemAddr).trim()
  }

  // 1. From linked rental on DO or Job (Installation Address)
  if (d?.rental?.installation_address && String(d.rental.installation_address).trim()) {
    return String(d.rental.installation_address).trim()
  }
  if (j?.rental?.installation_address && String(j.rental.installation_address).trim()) {
    return String(j.rental.installation_address).trim()
  }
  if (d?.rental_id) {
    const r = ((rents?.value || []) as any[]).find((rent: any) => String(rent.id) === String(d.rental_id))
    if (r?.installation_address && String(r.installation_address).trim()) return String(r.installation_address).trim()
  }

  // 2. From linked sale on DO or Job
  if (d?.sale?.installation_address && String(d.sale.installation_address).trim()) {
    return String(d.sale.installation_address).trim()
  }
  if (j?.sale?.installation_address && String(j.sale.installation_address).trim()) {
    return String(j.sale.installation_address).trim()
  }
  if (d?.sale_id) {
    const s = ((sales?.value || []) as any[]).find((sale: any) => String(sale.id) === String(d.sale_id))
    if (s?.installation_address && String(s.installation_address).trim()) return String(s.installation_address).trim()
  }

  // 3. Match rents by unit ID
  if (uid) {
    const r = ((rents?.value || []) as any[]).find((rent: any) =>
      (rent.rental_items || []).some((ri: any) => String(ri.unit_id) === uid) ||
      String(rent.unit_id) === uid
    )
    if (r?.installation_address && String(r.installation_address).trim()) return String(r.installation_address).trim()
  }

  // 4. Match sales by unit ID
  if (uid) {
    const s = ((sales?.value || []) as any[]).find((sale: any) =>
      (sale.sale_items || []).some((si: any) => String(si.unit_id) === uid)
    )
    if (s?.installation_address && String(s.installation_address).trim()) return String(s.installation_address).trim()
  }

  // 5. Match rents by customer ID
  if (custId) {
    const r = ((rents?.value || []) as any[]).find((rent: any) => String(rent.customer_id) === custId && String(rent.installation_address || '').trim())
    if (r?.installation_address && String(r.installation_address).trim()) return String(r.installation_address).trim()
  }

  // 6. Match sales by customer ID
  if (custId) {
    const s = ((sales?.value || []) as any[]).find((sale: any) => String(sale.customer_id) === custId && String(sale.installation_address || '').trim())
    if (s?.installation_address && String(s.installation_address).trim()) return String(s.installation_address).trim()
  }

  // 7. Direct from delivery order if set
  if (d?.delivery_address && String(d.delivery_address).trim()) {
    return String(d.delivery_address).trim()
  }

  // 8. Fallback to customer general address
  return customer.value?.address || doCustomer.value?.address || '-'
})
const doItems = computed(() => deliveryOrder.value?.delivery_order_items || [])
function doItemLabel(item: any): string {
  if (item?.unit_id) {
    const u: any = findUnit(item.unit_id)
    const name = item.unit?.model || u?.model || 'Unit'
    const sn = item.unit?.serial_no || u?.serial_no || ''
    return `${name}${sn ? ` (${sn})` : ''} x${item.qty || 1}`
  }
  if (item?.product_id) {
    const p: any = findProduct(item.product_id)
    return `${item.product?.name || p?.name || 'Product'} x${item.qty || 1}`
  }
  return `Item x${item?.qty || 1}`
}

// ── Stand Alone yang sudah dibuat/disim (teknisi) untuk kunjungan ini ──
// Backend tidak menyimpan relasi job_order → delivery_order, jadi
// dicocokkan via customer + teknisi + waktu pembuatan (>= job dibuat).
// Data lama ikut tampil tanpa perlu migrasi.
const standaloneList = computed(() => {
  const j: any = job.value
  if (!j) return []
  const custId = String(j.customer_id || j.service_request?.customer_id || '')
  const techId = String(j.technician_id || '')
  const jobCreated = j.created_at ? new Date(j.created_at).getTime() : 0
  const linkedDoId = String((deliveryOrder.value as any)?.id || '')
  return ((deliveryOrders.value || []) as any[])
    .filter((d: any) => {
      if (String(d.do_type || '').toLowerCase() !== 'service') return false
      if (d.purchase_order_id) return false
      if (linkedDoId && String(d.id) === linkedDoId) return false
      if (custId && String(d.customer_id || '') !== custId) return false
      if (techId && d.technician_id && String(d.technician_id) !== techId) return false
      if (jobCreated && d.created_at && new Date(d.created_at).getTime() < jobCreated) return false
      return true
    })
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
})
function standaloneStatusClass(st: any): string {
  if (st?.status === 'delivered') return 'badge-success'
  if (st?.status === 'in_transit') return 'badge-info'
  return 'badge-warning'
}

function formatTimeWithDate(timeStr: string, dateStr: string) {
  if (!timeStr) return '';
  if (!dateStr) return timeStr;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return timeStr;
    const formattedDate = d.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
    return `${formattedDate}, ${timeStr}`;
  } catch {
    return timeStr;
  }
}

const doForm = ref({
  problem: '',
  action: '',
  time_in: '',
  time_out: '',
  is_tested: false,
  is_completed: false,
  customer_signature: '',
  technician_signature: '',
  customer_name: '',
  technician_name: '',
  customer_category: '',
  photo_before: '',
  photo_progress: '',
  photo_after: '',
})
const fileInputBefore = ref<HTMLInputElement | null>(null)
const fileInputProgress = ref<HTMLInputElement | null>(null)
const fileInputAfter = ref<HTMLInputElement | null>(null)
const isDoFormInit = ref(false)
const isSavingDoForm = ref(false)
const showCompleteDeliveryConfirm = ref(false)
const showNewStandaloneConfirm = ref(false)
const showAcceptDeliveryConfirm = ref(false)

const customerCategoryOptions = [
  { value: 'Corporate', label: 'Corporate' },
  { value: 'Government', label: 'Government' },
]

function initDoForm(force = false) {
  const d: any = deliveryOrder.value
  if (!d || (isDoFormInit.value && !force)) return
  const theCustomer = doCustomer.value || customer.value || d.customer
  doForm.value = {
    problem: d.problem || d.notes || (job.value as any)?.instructions || 'Pengantaran / Delivery barang',
    action: d.action || (d.problem ? '' : 'Pengantaran barang sesuai surat jalan'),
    time_in: d.time_in || doForm.value.time_in || '',
    time_out: d.time_out || doForm.value.time_out || '',
    is_tested: !!d.is_tested,
    is_completed: !!d.is_completed,
    customer_signature: (theCustomer?.signature && theCustomer.signature !== 'signed')
      ? theCustomer.signature
      : ((d.customer_signature && d.customer_signature !== 'signed') ? d.customer_signature : (doForm.value.customer_signature || '')),
    technician_signature: (d.technician_signature && d.technician_signature !== 'signed') ? d.technician_signature : (doForm.value.technician_signature || ''),
    customer_name: theCustomer?.pic_name || theCustomer?.company_name || theCustomer?.name || d.customer_name || d.recipient_name || '',
    technician_name: d.technician_name || currentUser.value?.name || '',
    customer_category: resolveTransactionCustomerType(d),
    photo_before: d.photo_before || doForm.value.photo_before || '',
    photo_progress: d.photo_progress || doForm.value.photo_progress || '',
    photo_after: d.photo_after || doForm.value.photo_after || '',
  }
  if (!doForm.value.customer_signature && (theCustomer?.id || d.customer_id)) {
    const cid = theCustomer?.id || d.customer_id
    api.get<any>(`/customers/${cid}`, false, true).then((res: any) => {
      const cd = res?.data?.data || res?.data || res
      if (cd?.signature && !doForm.value.customer_signature) {
        doForm.value.customer_signature = cd.signature
      }
      if (!doForm.value.customer_name && (cd?.pic_name || cd?.company_name)) {
        doForm.value.customer_name = cd.pic_name || cd.company_name
      }
    }).catch(() => {})
  }
  isDoFormInit.value = true
}

const lastInitJobId = ref<string | null>(null)
watchEffect(() => {
  const jid = String((job.value as any)?.id || '')
  if (jid && lastInitJobId.value !== jid) {
    lastInitJobId.value = jid
    isDoFormInit.value = false
  }
  if (isDeliveryJob.value && deliveryOrder.value && !isDoFormInit.value) initDoForm()
})

const masterDoCustomerSignature = computed(() => {
  const sig = String((doCustomer.value as any)?.signature || '').trim()
  return sig && sig !== 'signed' ? sig : ''
})
const hasMasterDoCustomerSignature = computed(() => !!masterDoCustomerSignature.value)

watch(masterDoCustomerSignature, (sig) => {
  if (!sig) return
  if (!doForm.value.customer_signature || doForm.value.customer_signature === 'signed') doForm.value.customer_signature = sig
  const masterName = String((doCustomer.value as any)?.pic_name || (doCustomer.value as any)?.company_name || (doCustomer.value as any)?.name || '').trim()
  if (masterName) doForm.value.customer_name = masterName
})

const isDeliveryFormCompleted = computed(() => {
  const f = doForm.value
  return !!(f.action || '').trim() && f.is_completed && !!f.customer_signature && !!f.technician_signature && !!(f.customer_name || '').trim()
})

function handlePhotoFile(e: Event, type: 'before' | 'progress' | 'after' = 'after') {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (ev) => {
    const img = new Image()
    img.onload = () => {
      let width = img.width
      let height = img.height
      const max = 1024
      if (width > height && width > max) {
        height = Math.round(height * (max / width))
        width = max
      } else if (height > max) {
        width = Math.round(width * (max / height))
        height = max
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')?.drawImage(img, 0, 0, width, height)
      const compressed = canvas.toDataURL('image/jpeg', 0.6)
      if (type === 'before') {
        doForm.value.photo_before = compressed
      } else if (type === 'progress') {
        doForm.value.photo_progress = compressed
      } else {
        doForm.value.photo_after = compressed
      }
    }
    img.src = ev.target?.result as string
  }
  reader.readAsDataURL(file)
  input.value = ''
}

function clearPhoto(type: 'before' | 'progress' | 'after' = 'after') {
  if (type === 'before') {
    doForm.value.photo_before = ''
    if (fileInputBefore.value) fileInputBefore.value.value = ''
  } else if (type === 'progress') {
    doForm.value.photo_progress = ''
    if (fileInputProgress.value) fileInputProgress.value.value = ''
  } else {
    doForm.value.photo_after = ''
    if (fileInputAfter.value) fileInputAfter.value.value = ''
  }
}

function nowHM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function initAcceptDeliveryJob() {
  if (!job.value || !deliveryOrder.value) return
  showAcceptDeliveryConfirm.value = true
}

async function executeAcceptDeliveryJob() {
  showAcceptDeliveryConfirm.value = false
  isSavingDoForm.value = true
  try {
    const timeIn = nowHM()
    await Promise.all([
      api.patch(`/job-orders/${job.value.id}`, { status: 'in_progress' }),
      api.patch(`/delivery-orders/${deliveryOrder.value.id}`, { status: 'in_transit', time_in: timeIn }),
    ])
    doForm.value.time_in = timeIn
    toast.success('Delivery job accepted. Start time recorded.')
    await fetchDirectJob()
    initDoForm(true)
    void refreshOnly(['jobOrders', 'deliveryOrders'])
  } catch (err: any) {
    toast.error(err.message || 'Failed to accept delivery job')
  } finally {
    isSavingDoForm.value = false
  }
}

async function saveDeliveryForm(silent = false, setDraft = true) {
  if (!deliveryOrder.value) return false
  isSavingDoForm.value = true
  try {
    const payload: any = {
      ...doForm.value,
    }
    if (setDraft) {
      payload.status = 'draft'
    }
    if (!payload.customer_category) {
      delete payload.customer_category
    }

    const promises: Promise<any>[] = [
      api.patch(`/delivery-orders/${deliveryOrder.value.id}`, payload),
    ]
    if (setDraft && job.value?.id) {
      promises.push(api.patch(`/job-orders/${job.value.id}`, { status: 'draft' }))
    }
    await Promise.all(promises)

    await fetchDirectJob()
    void refreshOnly(['deliveryOrders', 'jobOrders'])
    if (!silent) toast.success('Pekerjaan berhasil disimpan sebagai draft.')
    return true
  } catch (err: any) {
    toast.error(err.message || 'Gagal menyimpan draft pekerjaan')
    return false
  } finally {
    isSavingDoForm.value = false
  }
}

const isSavingSrDraft = ref(false)
async function saveServiceJobDraft() {
  if (!job.value?.id) return
  isSavingSrDraft.value = true
  try {
    const promises: Promise<any>[] = [
      api.patch(`/job-orders/${job.value.id}`, { status: 'draft' }),
    ]
    if (serviceReport.value?.id) {
      promises.push(api.patch(`/service-reports/${serviceReport.value.id}`, { status: 'draft' }))
    }
    await Promise.all(promises)
    await fetchDirectJob()
    void refreshOnly(['jobOrders', 'serviceReports'])
    toast.success('Pekerjaan berhasil disimpan sebagai draft.')
  } catch (err: any) {
    toast.error(err.message || 'Gagal menyimpan draft')
  } finally {
    isSavingSrDraft.value = false
  }
}

function initCompleteDeliveryJob() {
  if (!job.value || !deliveryOrder.value) return
  if (!isLeadTech.value) {
    toast.warning('Tanda tangan dan penyelesaian pekerjaan hanya dapat dilakukan oleh Kepala Teknisi.')
    return
  }
  if (!isDeliveryFormCompleted.value) {
    toast.warning('Please complete the service history form first (action, foto, tested, completed + signatures).')
    return
  }
  showCompleteDeliveryConfirm.value = true
}

async function executeCompleteDeliveryJob() {
  showCompleteDeliveryConfirm.value = false
  isSavingDoForm.value = true
  try {
    const timeOut = nowHM()
    doForm.value.time_out = timeOut
    const ok = await saveDeliveryForm(true, false)
    if (!ok) return
    await api.patch(`/delivery-orders/${deliveryOrder.value.id}`, { status: 'delivered', time_out: timeOut })
    await api.patch(`/job-orders/${job.value.id}`, { status: 'completed', completed_at: new Date().toISOString() })
    toast.success('Delivery completed. End time recorded.')
    await fetchDirectJob()
    void refreshOnly(['deliveryOrders', 'jobOrders'])
    
    showNewStandaloneConfirm.value = true
  } catch (err: any) {
    toast.error(err.message || 'Failed to complete delivery')
    isSavingDoForm.value = false
  }
}

async function executeNewStandaloneDelivery() {
  showNewStandaloneConfirm.value = false
  isSavingDoForm.value = false
  await createStandalone();
}

function declineNewStandaloneDelivery() {
  showNewStandaloneConfirm.value = false
  isSavingDoForm.value = false
  router.push('/technician/call-services')
}

const slaDurationStr = computed(() => {
  if (!job.value || !job.value.created_at) return '-'
  const created = new Date(job.value.created_at).getTime()
  if (isNaN(created)) return '-'
  const completionTime = job.value.completed_at || job.value.updated_at
  const end = (job.value.status === 'completed' && completionTime)
    ? new Date(completionTime).getTime()
    : Date.now()
  if (isNaN(end)) return '-'
  const hours = Math.max(0, (end - created) / (1000 * 60 * 60))
  return `${hours.toFixed(1)} Hours`
})

// Form states managed in separate pages now
const numVal = (v: any) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
function resolveBeforeMeter(): number {
  const sr: any = serviceReport.value
  const saved = numVal(sr?.meter_reading_before) || numVal(sr?.reading_counter)
  if (saved > 0) return saved
  const previousVisit = findPreviousServiceReportMeter(sr || {
    unit_id: job.value?.unit_id || job.value?.service_request?.unit_id,
    customer_id: job.value?.customer_id || job.value?.service_request?.customer_id,
    service_date: new Date().toISOString(),
  }, serviceReports.value, contractItems.value)
  if (previousVisit !== null) return previousVisit
  const u: any = unit.value
  const fromUnit = numVal(u?.current_meter_bw) || numVal(u?.current_meter_color)
  if (fromUnit > 0) return fromUnit
  const c: any = contract.value
  const fromContract = numVal(c?.start_mono_value) || numVal(c?.start_color_value)
  return fromContract > 0 ? fromContract : 0
}
// Copier Service Report hanya untuk job VISIT — job dari service request
// tidak menampilkan maupun mewajibkan form copier.
// JO service (dari service request) TIDAK memakai form Service Report:
// cukup Technical Report (+ Copier bila copier).
const showCopierForm = computed(() => isVisitJob.value)
const isAllFormsCompleted = computed(() => {
  const sr: any = serviceReport.value
  if (!sr) return false

  // Visit copier: cukup form copier (meter + tanda tangan copier),
  // Technical Report tidak wajib.
  if (isVisitJob.value) {
    const copierOk = (numVal(sr.meter_reading_after) || numVal(sr.reading_counter)) > 0
    const copierSigOk = !!sr?.customer_signature_copier && !!sr?.technician_signature_copier
    return copierOk && copierSigOk
  }

  const techOk = !!(sr.remarks || job.value?.remarks)
  const techSigOk = !!sr?.customer_signature_technical && !!sr?.technician_signature_technical
  return techOk && techSigOk
})

onMounted(async () => {
  await Promise.all([
    fetchDemoMode(true),
    fetchDirectJob(),
  ])
  initDoForm(true)
  if (!isSurveyJob.value) {
    await fetchFullServiceReport()
  }
})

// Re-fetch full data when store updates (e.g., after returning from form pages)
watch(serviceReportFromStore, () => {
  fetchFullServiceReport()
})

// --- Custom confirmation modal state ---
const showAcceptModal = ref(false)
const showCompleteModal = ref(false)
const isCompletingJob = ref(false)
const isCreatingStandalone = ref(false)

// --- Add Unit Form ---
const showAddUnitModal = ref(false)
const isSavingUnit = ref(false)
const unitForm = ref({
  serial_no: '',
  brand_id: null,
  model: '',
})

async function submitUnitForm() {
  if (!unitForm.value.serial_no || !unitForm.value.model || !unitForm.value.brand_id) {
    toast.warning('Silakan isi Serial Number, Brand, dan Model.')
    return
  }
  isSavingUnit.value = true
  try {
    const { brands } = useMasterStore()
    const b: any = brands.find((x: any) => x.id === unitForm.value.brand_id)
    const brandName = b ? b.name : ''
    
    const payload = {
      ...unitForm.value,
      name: `${brandName} ${unitForm.value.model}`,
      is_copier: true,
      is_computer: false,
    }
    await resources.units.create(payload)
    toast.success('Unit berhasil didaftarkan.')
    showAddUnitModal.value = false
    await refreshOnly(['units'])
  } catch (e: any) {
    toast.error('Gagal mendaftarkan unit: ' + e.message)
  } finally {
    isSavingUnit.value = false
  }
}

// --- Edit SN Form ---
const showEditSnModal = ref(false)
const isSavingSn = ref(false)
const editSnForm = ref({
  id: '',
  serial_no: ''
})

function openEditSn(unitObj: any) {
  editSnForm.value.id = String(unitObj.unit_id || unitObj.id)
  editSnForm.value.serial_no = unitObj.unit?.serial_no || unitObj.serial_no || ''
  showEditSnModal.value = true
}

async function submitEditSn() {
  if (!editSnForm.value.serial_no) {
    toast.warning('Silakan isi Serial Number.')
    return
  }
  isSavingSn.value = true
  try {
    await resources.units.update(editSnForm.value.id, { serial_no: editSnForm.value.serial_no })
    toast.success('Serial Number berhasil diupdate.')
    showEditSnModal.value = false
    await refreshOnly(['units'])
  } catch (e: any) {
    toast.error('Gagal update SN: ' + e.message)
  } finally {
    isSavingSn.value = false
  }
}
// --------------------

async function ensureServiceReport(now: string) {
  if (serviceReport.value) return serviceReport.value

  await fetchDirectJob()
  if (serviceReport.value) return serviceReport.value

  const unitId = job.value?.unit_id || job.value?.service_request?.unit_id || unit.value?.id
  const customerId = job.value?.customer_id || job.value?.service_request?.customer_id || customer.value?.id
  if (!unitId || !customerId) {
    throw new Error('Unit or customer on this job is incomplete. Contact admin to complete the data.')
  }

  await api.post('/service-reports', {
    report_no: `SR-${Date.now().toString().slice(-6)}`,
    job_order_id: job.value.id,
    unit_id: String(unitId),
    customer_id: String(customerId),
    customer_category: resolveTransactionCustomerType(job.value),
    technician_id: job.value.technician_id,
    service_type: job.value?.service_request?.service_type || 'preventif',
    status: 'in_progress',
    time_in: now,
    machine_problem: job.value.instructions || job.value.service_request?.problem_description || '-',
    project_name: job.value.service_request?.project_name || '-',
    repair_action: '-',
    service_date: now,
    time_out: '-',
    meter_reading_before: resolveBeforeMeter(),
  })

  await fetchDirectJob()
  if (!serviceReport.value) {
    await refreshOnly(['serviceReports'])
  }
  if (!serviceReport.value) {
    throw new Error('Report created successfully, but it could not be loaded yet. Please try again.')
  }
  return serviceReport.value
}

async function acceptJob() {
  if (!job.value) return
  if (isPreparingForm.value) return
  isPreparingForm.value = true

  if (job.value.status === 'in_progress') {
    try {
      const report = await ensureServiceReport(new Date().toISOString())
      toast.success('Inspection form is ready to use.')
      if (isVisitJob.value) {
        router.push(`/technician/call-services/${report.id}/copier-report`)
      } else if (!isDeliveryJob.value) {
        router.push(`/technician/call-services/${report.id}/technical-report`)
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to prepare inspection form')
    } finally {
      isPreparingForm.value = false
    }
    return
  }
  showAcceptModal.value = true
  isPreparingForm.value = false
}

async function confirmAcceptJob() {
  showAcceptModal.value = false
  isPreparingForm.value = true
  try {
    const now = new Date().toISOString()
    const report = await ensureServiceReport(now)
    await Promise.all([
      api.patch(`/service-reports/${report.id}`, {
        status: 'in_progress',
        time_in: report.time_in || now,
      }),
      api.patch(`/job-orders/${job.value.id}`, { status: 'in_progress' }),
    ])

    toast.success('Job accepted. Start time recorded.')
    await Promise.all([
      fetchDirectJob(),
      fetchFullServiceReport(),
    ])
    void refreshOnly(['jobOrders', 'serviceReports'])

    if (isVisitJob.value) {
      router.push(`/technician/call-services/${report.id}/copier-report`)
    } else if (!isDeliveryJob.value) {
      router.push(`/technician/call-services/${report.id}/technical-report`)
    }
  } catch (err: any) {
    toast.error(err.message || 'Failed to accept job')
  } finally {
    isPreparingForm.value = false
  }
}

function requestSparepart() {
  router.push(`/technician/sparepart-request?service_id=${serviceId}`)
}

async function completeJob() {
  if (!job.value) return
  if (!isAllFormsCompleted.value) {
    toast.warning('Please complete all forms first!')
    return
  }
  showCompleteModal.value = true
}

async function confirmCompleteJob() {
  showCompleteModal.value = false
  isCompletingJob.value = true
  try {
    const now = new Date().toISOString()

    await api.patch(`/job-orders/${job.value.id}`, { status: 'completed', completed_at: now })
    
    if (serviceReport.value) {
      await api.patch(`/service-reports/${serviceReport.value.id}`, {
        status: 'completed',
        is_completed: true,
        service_type: serviceReport.value.service_type || job.value?.service_request?.service_type || 'preventif',
        time_out: nowHM(),
      })
    }

    if (deliveryOrder.value) {
      await api.patch(`/delivery-orders/${deliveryOrder.value.id}`, {
        status: 'delivered',
        is_completed: true,
        time_out: nowHM(),
      })
    }

    if (deliveryOrder.value) {
      toast.success('Pengantaran unit berhasil diselesaikan!')
    } else {
      toast.success('Job completed! Sparepart replacement data queued for Procurement.')
    }
    await Promise.all([
      fetchDirectJob(),
      fetchFullServiceReport(),
    ])
    showNewStandaloneConfirm.value = true
  } catch (err: any) {
    toast.error(err.message || 'Failed to complete job')
  } finally {
    isCompletingJob.value = false
  }
}

function standaloneTitle(st: any): string {
  const items = st?.delivery_order_items || []
  if (items.length > 0) {
    const it = items[0]
    if (it.unit?.model) return `${it.unit.model}${it.unit.serial_no ? ` (${it.unit.serial_no})` : ''}`
    if (it.product?.name) return it.product.name
    if (it.model) return `${it.model}${it.serial_no ? ` (${it.serial_no})` : ''}`
  }
  return st?.project_name || 'Stand Alone Service'
}

async function createStandalone() {
  if (isCreatingStandalone.value) return
  isCreatingStandalone.value = true
  try {
    const d = deliveryOrder.value;
    const sr = serviceReport.value || job.value?.service_request;
    const custId = d?.customer_id || sr?.customer_id || job.value?.customer_id;
    const techId = d?.technician_id || job.value?.technician_id;
    
    const now = new Date()
    const timeIn = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    // Warisi Project Name dari CS (lewati '-' peninggalan data lama).
    const pickName = (...vals: any[]) => vals.map((v) => String(v || '').trim()).find((v) => v && v !== '-') || ''
    let finalProjectName = pickName(d?.project_name, sr?.project_name, job.value?.service_request?.project_name)
    if (!finalProjectName && isDeliveryJob.value) {
      const summary = productSummary(d)
      const addr = resolvedDeliveryAddress.value !== '-' ? resolvedDeliveryAddress.value : (d?.delivery_address || sr?.customer?.address || '')
      finalProjectName = addr ? `Pengantaran ${summary} ke ${addr}` : `Pengantaran ${summary}`
    }

    const masterCust = custId ? findCustomer(custId) : null
    const newDo = await resources.deliveryOrders.create({
        do_type: 'service',
        status: 'pending',
        customer_id: custId,
        customer_category: resolveTransactionCustomerType(d || sr || job.value),
        project_name: finalProjectName,
        delivery_address: resolvedDeliveryAddress.value !== '-' ? resolvedDeliveryAddress.value : (d?.delivery_address || sr?.customer?.address || ''),
        recipient_name: d?.recipient_name || sr?.customer?.pic_name || (masterCust as any)?.pic_name || '',
        recipient_phone: d?.recipient_phone || sr?.customer?.phone || (masterCust as any)?.phone || '',
        technician_id: techId,
        notes: d?.notes || '',
        delivery_date: new Date().toISOString(),
        time_in: timeIn,
        customer_signature: (masterCust as any)?.signature || sr?.customer?.signature || d?.customer_signature || '',
        customer_name: (masterCust as any)?.pic_name || sr?.customer?.pic_name || d?.customer_name || '',
    })
    toast.success('Service History baru (Stand Alone) berhasil dibuat.')
    await refreshOnly(['deliveryOrders'])
    router.push(`/technician/standalone-service-history/${(newDo as any).data.id}`)
  } catch (err: any) {
    toast.error(err.message || 'Gagal membuat form Stand Alone')
  } finally {
    isCreatingStandalone.value = false
  }
}

const standaloneToDelete = ref<any>(null)
const showDeleteStandaloneConfirm = ref(false)
const isDeletingStandalone = ref(false)

function confirmDeleteStandalone(st: any) {
  standaloneToDelete.value = st
  showDeleteStandaloneConfirm.value = true
}

async function handleDeleteStandalone() {
  if (!standaloneToDelete.value) return
  isDeletingStandalone.value = true
  try {
    const doId = standaloneToDelete.value.id
    await api.delete(`/delivery-orders/${doId}`)
    toast.success('Stand Alone berhasil dihapus/dibatalkan.')
    showDeleteStandaloneConfirm.value = false
    standaloneToDelete.value = null
    await refreshOnly(['deliveryOrders'])
  } catch (err: any) {
    toast.error(err.message || 'Gagal menghapus Stand Alone')
  } finally {
    isDeletingStandalone.value = false
  }
}

// --- Survey Job Handler State & Logic ---
const surveyForm = ref({
  recommended_model: '',
  photo_locations: [] as string[],
  attachments: [] as any[],
  technician_notes: '',
})
const pendingSurveyFiles = ref<File[]>([])
const removedAttachmentIds = ref<string[]>([])
const lastSyncedSurveyKey = ref('')
const isSavingSurvey = ref(false)

function syncSurveyFormFromData(force = false) {
  if (!isSurveyJob.value || !surveyData.value) return
  const s = surveyData.value
  const syncKey = `${s.id || ''}:${s.updated_at || ''}`
  if (!force && lastSyncedSurveyKey.value === syncKey) return
  lastSyncedSurveyKey.value = syncKey
  const unitLabel = s.unit ? formatUnitDisplayName(s.unit) : ''
  surveyForm.value = {
    recommended_model: s.recommended_model || unitLabel || s.unit?.model || '',
    photo_locations: normalizeSurveyPhotos(s),
    attachments: Array.isArray(s.attachments) ? [...s.attachments] : [],
    technician_notes: s.technician_notes || '',
  }
  pendingSurveyFiles.value = []
  removedAttachmentIds.value = []
}

watchEffect(() => {
  syncSurveyFormFromData(false)
})

const visibleSurveyAttachments = computed(() => {
  const removed = new Set(removedAttachmentIds.value)
  return (surveyForm.value.attachments || []).filter((a: any) => !removed.has(String(a.id)))
})

async function acceptSurveyJob() {
  try {
    await api.patch(`/job-orders/${job.value.id}`, { status: 'in_progress' })
    directJobData.value = { ...(directJobData.value || job.value), status: 'in_progress' }
    const sid = surveyData.value?.id || job.value?.survey_id
    if (sid) {
      await api.put(`/surveys/${sid}`, { status: 'in_progress' }).catch(() => {})
    }
    window.dispatchEvent(new CustomEvent('bias:data-mutated'))
    toast.success('Job survey diterima! Status: In Progress.')
    await fetchDirectJob()
  } catch (e: any) {
    toast.error(e.message || 'Gagal menerima job survey')
  }
}

async function persistSurveyData(markCompleted: boolean) {
  isSavingSurvey.value = true
  try {
    const sid = surveyData.value?.id || job.value?.survey_id
    if (sid) {
      await api.put(`/surveys/${sid}`, {
        recommended_model: surveyForm.value.recommended_model,
        photo_locations: surveyForm.value.photo_locations,
        photo_location: surveyForm.value.photo_locations[0] || '',
        technician_notes: surveyForm.value.technician_notes,
        ...(markCompleted ? { status: 'completed' } : {}),
      })
      for (const attId of removedAttachmentIds.value) {
        await api.delete(`/surveys/${sid}/attachments/${attId}`).catch(() => {})
      }
      if (pendingSurveyFiles.value.length > 0) {
        await uploadSurveyAttachments(String(sid), pendingSurveyFiles.value)
      }
    }
    if (markCompleted) {
      await api.patch(`/job-orders/${job.value.id}`, { status: 'completed', completed_at: new Date().toISOString() })
      toast.success('Survey lapangan berhasil diselesaikan!')
    } else {
      toast.success('Draft hasil survey berhasil disimpan!')
    }
    window.dispatchEvent(new CustomEvent('bias:data-mutated'))
    lastSyncedSurveyKey.value = ''
    await fetchDirectJob()
    syncSurveyFormFromData(true)
    if (markCompleted) {
      router.push('/technician/call-services')
    }
  } catch (err: any) {
    toast.error(err.message || 'Gagal menyelesaikan survey')
  } finally {
    isSavingSurvey.value = false
  }
}

async function handleSurveyPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (!files.length) return
  for (const file of files) {
    if (!isImageFile(file)) {
      toast.error(`File "${file.name}" bukan gambar. Gunakan form dokumen di bawah untuk file selain gambar.`)
      continue
    }
    try {
      const dataUrl = await compressSurveyImage(file)
      surveyForm.value.photo_locations.push(dataUrl)
    } catch (err: any) {
      toast.error(err?.message || `Gagal memproses foto ${file.name}`)
    }
  }
  input.value = ''
}

function removeSurveyPhoto(index: number) {
  surveyForm.value.photo_locations.splice(index, 1)
}

function handleSurveyNonImageFiles(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (!files.length) return
  for (const file of files) {
    if (isImageFile(file)) {
      toast.error(`File "${file.name}" bertipe gambar. Silakan unggah melalui form Dokumentasi Foto di atas.`)
      continue
    }
    if (file.size <= 0) {
      toast.error(`File "${file.name}" kosong.`)
      continue
    }
    if (file.size > MAX_SURVEY_FILE_BYTES) {
      toast.error(`Ukuran file "${file.name}" melebihi batas 15MB.`)
      continue
    }
    pendingSurveyFiles.value.push(file)
  }
  input.value = ''
}

function removePendingSurveyFile(index: number) {
  pendingSurveyFiles.value.splice(index, 1)
}

function markExistingAttachmentRemoved(attachmentId: string) {
  if (!removedAttachmentIds.value.includes(attachmentId)) {
    removedAttachmentIds.value.push(attachmentId)
  }
}

function previewPendingFile(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function handleDownloadSavedAttachment(att: any) {
  const sid = surveyData.value?.id || job.value?.survey_id
  if (!sid) return
  try {
    await downloadSurveyAttachment(String(sid), att)
  } catch (err: any) {
    toast.error(err?.message || 'Gagal mengunduh file lampiran')
  }
}
</script>

<template>
  <div class="tech-job-detail" v-if="job">
    <PageHeader :title="isSurveyJob ? 'Survey Job Detail' : isDeliveryJob ? 'Delivery Job Detail' : 'Call Service Detail'" :back-button="true" @back="router.back()" />

    <div v-if="isDemoMode" style="background: #fef3c7; border: 1.5px solid #f59e0b; color: #92400e; padding: 0.65rem 1rem; border-radius: 10px; margin-bottom: 1rem; font-size: 0.85rem; display: flex; align-items: center; gap: 0.5rem;">
      <span>🧪</span>
      <span><strong>Demo Mode Aktif:</strong> Job dapat dikerjakan pada tanggal berapapun tanpa batasan tanggal assign.</span>
    </div>
    <div v-else-if="isBlockedByScheduleDate" style="background: #fee2e2; border: 1.5px solid #ef4444; color: #991b1b; padding: 0.75rem 1rem; border-radius: 10px; margin-bottom: 1rem; font-size: 0.85rem; display: flex; align-items: center; gap: 0.5rem;">
      <span>⏳</span>
      <span>Job ini dijadwalkan untuk tanggal <strong>{{ resolvedScheduledDate ? new Date(resolvedScheduledDate).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : '-' }}</strong>. Belum dapat dikerjakan sebelum tanggal assign (aktifkan Demo Mode di Superadmin jika ingin tes alur sekarang).</span>
    </div>

    <!-- Survey Job View -->
    <div v-if="isSurveyJob" class="grid-2">
      <!-- Info Section (Survey Data) -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Informasi Survey Lapangan</h2>
        <div class="info-list">
          <div class="info-item">
            <span class="info-label">Job Order No</span>
            <span class="info-value font-bold">{{ job.job_order_no }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Survey No</span>
            <span class="info-value font-bold">{{ surveyData?.survey_no || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Customer</span>
            <span class="info-value font-bold">{{ surveyCustomer?.company_name || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Alamat Survey</span>
            <span class="info-value">{{ surveyData?.survey_address || surveyCustomer?.address || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">PIC & Kontak</span>
            <span class="info-value">{{ surveyData?.contact_person || surveyCustomer?.pic_name || '-' }} ({{ surveyData?.contact_phone || surveyCustomer?.phone || '-' }})</span>
          </div>
          <div class="info-item">
            <span class="info-label">Jadwal Survey</span>
            <span class="info-value">{{ surveyData?.scheduled_date ? new Date(surveyData.scheduled_date).toLocaleString('id-ID') : '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Unit Minat Awal</span>
            <span class="info-value">{{ surveyData?.unit ? formatUnitDisplayName(surveyData.unit) : '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Status Job</span>
            <span class="badge" :class="job.status === 'completed' ? 'badge-success' : job.status === 'in_progress' ? 'badge-info' : job.status === 'draft' ? 'badge-secondary' : 'badge-warning'">
              {{ job.status.toUpperCase().replace('_', ' ') }}
            </span>
          </div>
        </div>

        <div class="mt-lg pt-md" style="border-top: 1px solid var(--color-border-light)">
          <h3 class="text-md font-bold mb-sm">Instruksi dari CS</h3>
          <p class="text-sm p-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
            {{ job.instructions || surveyData?.remarks || 'Tidak ada instruksi khusus.' }}
          </p>
        </div>
      </div>

      <!-- Action Section (Form Hasil Survey Lapangan) -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Form Laporan Survey Lapangan</h2>

        <div v-if="isMemberTech" class="alert alert-info mb-md" style="display: flex; align-items: flex-start; gap: 8px;">
          <span>ℹ️</span>
          <div>
            <strong>Mode Anggota Tim (Read-Only):</strong> Anda ditugaskan sebagai anggota teknisi. Hanya Kepala Teknisi yang dapat mengisi dan menyelesaikan form survey ini.
          </div>
        </div>

        <div v-if="job.status === 'assigned' || job.status === 'pending' || job.status === 'scheduled'" class="text-center py-xl">
          <p class="mb-lg text-muted">{{ isMemberTech ? 'Menunggu Kepala Teknisi menerima job survey ini.' : 'Anda belum menerima job survey ini.' }}</p>
          <button v-if="isEditable" class="btn btn-primary" style="padding: var(--space-md) var(--space-xl); font-size: 16px;" @click="acceptSurveyJob">
            Terima Job Survey
          </button>
        </div>

        <div v-else>
          <div class="form-group mb-md">
            <label class="form-label font-bold">Rekomendasi Tipe Unit / Mesin Yang Pas</label>
            <input v-model="surveyForm.recommended_model" type="text" class="form-input" placeholder="cth: Canon iR-ADV DX 4725i / Kyocera TaskAlfa 3212i" :disabled="!isEditable || job.status === 'completed'" />
          </div>

          <div class="form-group mb-md">
            <label class="form-label font-bold">Catatan Hasil Survey</label>
            <textarea v-model="surveyForm.technician_notes" class="form-textarea" rows="3" placeholder="Catatan teknis lainnya dari hasil kunjungan lapangan..." :disabled="!isEditable || job.status === 'completed'"></textarea>
          </div>

          <div class="form-group mb-lg">
            <label class="form-label font-bold">Dokumentasi Foto Lokasi Survey (Multi Upload)</label>
            <div
              v-if="surveyForm.photo_locations.length > 0"
              style="display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; margin-bottom: 10px;"
            >
              <div
                v-for="(photo, idx) in surveyForm.photo_locations"
                :key="idx"
                style="position: relative; border: 1px solid var(--color-border); border-radius: 6px; overflow: hidden;"
              >
                <img
                  :src="photo"
                  :alt="`Foto Lokasi ${idx + 1}`"
                  style="width: 100%; height: 130px; object-fit: cover; cursor: pointer; display: block;"
                  @click="servicePhotoZoom = photo"
                />
                <button
                  v-if="isEditable && job.status !== 'completed'"
                  type="button"
                  class="btn btn-danger btn-xs"
                  style="position: absolute; top: 4px; right: 4px;"
                  @click="removeSurveyPhoto(idx)"
                >
                  ✕
                </button>
              </div>
            </div>
            <div v-if="isEditable && job.status !== 'completed'" style="display: flex; gap: 8px; flex-wrap: wrap;">
              <label class="btn btn-outline" style="cursor: pointer; display: flex; align-items: center; gap: 6px;">
                📷 Ambil Foto
                <input type="file" accept="image/*" capture="environment" multiple style="display: none;" @change="handleSurveyPhoto" />
              </label>
              <label class="btn btn-outline" style="cursor: pointer; display: flex; align-items: center; gap: 6px;">
                📁 Pilih Foto (Multi)
                <input type="file" accept="image/*" multiple style="display: none;" @change="handleSurveyPhoto" />
              </label>
            </div>
          </div>

          <div class="form-group mb-lg">
            <label class="form-label font-bold">Upload File / Dokumen Pendukung (Selain Gambar)</label>
            <p class="text-xs text-muted mb-2" style="margin-top: -2px;">
              Mendukung PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP/RAR, dll. (selain gambar, maks. 15MB per file, multi upload).
            </p>

            <div
              v-if="visibleSurveyAttachments.length > 0 || pendingSurveyFiles.length > 0"
              style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px;"
            >
              <div
                v-for="att in visibleSurveyAttachments"
                :key="att.id"
                style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-surface-sunken);"
              >
                <div style="min-width: 0; flex: 1;">
                  <div class="text-sm font-medium" style="word-break: break-word;">📎 {{ att.file_name }}</div>
                  <div class="text-xs text-muted">{{ formatFileSize(att.file_size) }} &bull; {{ att.mime_type || 'Dokumen' }}</div>
                </div>
                <div style="display: flex; gap: 6px; flex-shrink: 0;">
                  <button type="button" class="btn btn-xs btn-outline" @click="handleDownloadSavedAttachment(att)">
                    ⬇ Unduh
                  </button>
                  <button
                    v-if="isEditable && job.status !== 'completed'"
                    type="button"
                    class="btn btn-xs btn-danger"
                    @click="markExistingAttachmentRemoved(String(att.id))"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div
                v-for="(file, idx) in pendingSurveyFiles"
                :key="`${file.name}-${idx}`"
                style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px dashed var(--color-primary); border-radius: 6px; background: rgba(59, 130, 246, 0.05);"
              >
                <div style="min-width: 0; flex: 1;">
                  <div class="text-sm font-medium" style="word-break: break-word;">📄 {{ file.name }} <span class="badge badge-info" style="margin-left: 4px; font-size: 10px;">Baru</span></div>
                  <div class="text-xs text-muted">{{ formatFileSize(file.size) }} &bull; {{ file.type || 'Dokumen' }}</div>
                </div>
                <div style="display: flex; gap: 6px; flex-shrink: 0;">
                  <button type="button" class="btn btn-xs btn-outline" @click="previewPendingFile(file)">
                    ⬇ Cek
                  </button>
                  <button
                    v-if="isEditable && job.status !== 'completed'"
                    type="button"
                    class="btn btn-xs btn-danger"
                    @click="removePendingSurveyFile(idx)"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>

            <div v-if="isEditable && job.status !== 'completed'" style="display: flex; gap: 8px;">
              <label class="btn btn-outline" style="cursor: pointer; display: flex; align-items: center; gap: 6px;">
                📄 Pilih Dokumen (Non-Gambar, Multi)
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,.dwg,application/*,text/*"
                  style="display: none;"
                  @change="handleSurveyNonImageFiles"
                />
              </label>
            </div>
          </div>

          <div v-if="isEditable && job.status !== 'completed'" class="pt-md" style="border-top: 1px solid var(--color-border-light); display: flex; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" style="flex: 1; padding: 12px; font-weight: 600;" :disabled="isSavingSurvey" @click="persistSurveyData(false)">
              {{ isSavingSurvey ? 'Menyimpan...' : '💾 Simpan Draft' }}
            </button>
            <button type="button" class="btn btn-primary" style="flex: 2; padding: 12px; font-size: 16px; font-weight: bold;" :disabled="isSavingSurvey" @click="persistSurveyData(true)">
              {{ isSavingSurvey ? 'Menyimpan...' : '✔ Complete Survey' }}
            </button>
          </div>
          <div v-else-if="job.status === 'completed'" class="alert alert-success mt-md" style="padding: 10px; border-radius: 6px; font-size: 13px;">
            ✓ Job survey ini telah diselesaikan. Hasil survey sudah tersinkronisasi ke CS.
          </div>
        </div>
      </div>
    </div>

    <!-- Delivery Job View -->
    <div v-else-if="isDeliveryJob" class="grid-2">
      <!-- Info Section (Delivery Order data) -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Delivery Information</h2>
        <div class="info-list">
          <div class="info-item">
            <span class="info-label">Job Order No</span>
            <span class="info-value font-bold">{{ displayJobOrderNo }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">DO Number</span>
            <span class="info-value font-bold">{{ deliveryOrder?.do_number || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Customer</span>
            <span class="info-value">{{ doCustomer?.company_name || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Installation Address</span>
            <span class="info-value">{{ resolvedDeliveryAddress }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Recipient & Contact</span>
            <span class="info-value">{{ deliveryOrder?.recipient_name || '-' }} ({{ deliveryOrder?.recipient_phone || '-' }})</span>
          </div>
          <div class="info-item">
            <span class="info-label">Scheduled / Delivery Date</span>
            <span class="info-value">{{ resolvedScheduledDate ? new Date(resolvedScheduledDate).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Kepala Teknisi</span>
            <span class="info-value font-bold">{{ findTechnician(job?.technician_id)?.user?.name || findTechnician(job?.technician_id)?.name || '-' }}</span>
          </div>
          <div class="info-item" v-if="getJobMemberTechIds(job).length > 0">
            <span class="info-label">Anggota Teknisi</span>
            <div class="info-value" style="display: flex; flex-wrap: wrap; gap: 4px;">
              <span v-for="mid in getJobMemberTechIds(job)" :key="mid" class="badge" style="background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; font-size: 11px;">
                {{ findTechnician(mid)?.user?.name || findTechnician(mid)?.name || mid }}
              </span>
            </div>
          </div>
          <div class="info-item">
            <span class="info-label">DO Status</span>
            <span class="badge" :class="'badge-' + (deliveryOrder?.status === 'delivered' ? 'success' : deliveryOrder?.status === 'in_transit' ? 'info' : deliveryOrder?.status === 'draft' ? 'secondary' : 'warning')">
              {{ String(deliveryOrder?.status || '-').toUpperCase().replace('_', ' ') }}
            </span>
          </div>
          <div class="info-item">
            <span class="info-label">Job Status</span>
            <span class="badge" :class="'badge-' + (job.status === 'completed' ? 'success' : job.status === 'in_progress' ? 'info' : job.status === 'draft' ? 'secondary' : 'warning')">
              {{ job.status.toUpperCase().replace('_', ' ') }}
            </span>
          </div>
          <div class="info-item">
            <span class="info-label">Duration / SLA</span>
            <span class="info-value" style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span>{{ slaDurationStr }} (Limit: 2 Hours)</span>
              <span v-if="isJobOverSla(job)" class="badge badge-danger" style="font-size: 11px;">
                ⚠️ Over SLA ({{ formatJobSlaLabel(job) }})
              </span>
            </span>
          </div>
        </div>

        <div class="mt-lg pt-md" style="border-top: 1px solid var(--color-border-light)">
          <h3 class="text-md font-bold mb-sm">Items ({{ doItems.length }})</h3>
          <div v-if="doItems.length > 0">
            <div v-for="(it, idx) in doItems" :key="idx" class="text-sm p-md mb-sm" style="background: var(--color-surface-sunken); border-radius: var(--radius-md); display: flex; justify-content: space-between; align-items: center;">
              <span>{{ idx + 1 }}. {{ doItemLabel(it) }} <span v-if="it.is_first_installation" class="badge badge-success" style="margin-left:6px;font-size:10px;">First Installation</span></span>
              <button v-if="it.unit_id && (job.status === 'in_progress' || job.status === 'draft')" class="btn btn-outline btn-sm" style="padding: 2px 8px; font-size: 0.7rem;" @click="openEditSn(it)">Edit SN</button>
            </div>
          </div>
          <p v-else class="text-sm text-muted">No items.</p>
          <div class="mt-md" v-if="job.status === 'in_progress' || job.status === 'draft'">
            <button class="btn btn-outline btn-sm w-full" @click="showAddUnitModal = true">
              ➕ Tambah / Daftarkan Unit Baru
            </button>
          </div>
        </div>

        <div class="mt-lg pt-md" style="border-top: 1px solid var(--color-border-light)">
          <h3 class="text-md font-bold mb-sm">Instructions</h3>
          <p class="text-sm p-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
            {{ job.instructions || deliveryOrder?.notes || 'No notes.' }}
          </p>
        </div>
      </div>

      <!-- Action Section (Service History form) -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Service History Form</h2>

        <div v-if="isMemberTech" class="alert alert-info mb-md" style="display: flex; align-items: flex-start; gap: 8px;">
          <span style="font-size: 1.2rem;">ℹ️</span>
          <div>
            <strong>Penugasan Tim:</strong> Anda ditugaskan sebagai <strong>Anggota Teknisi</strong> pada pekerjaan ini (Kepala: <strong>{{ findTechnician(job?.technician_id)?.user?.name || findTechnician(job?.technician_id)?.name || 'Lead' }}</strong>).<br>
            Seluruh pengisian form, dokumentasi foto, dan tanda tangan dilakukan oleh Kepala Teknisi. Pekerjaan ini otomatis tercatat di Riwayat Pekerjaan Anda.
          </div>
        </div>

        <div v-if="job.status === 'assigned' || job.status === 'pending' || job.status === 'scheduled'" class="text-center py-xl">
          <p class="mb-lg text-muted">You have not accepted this delivery yet.</p>
          <button v-if="!isMemberTech && canManageDo" class="btn btn-primary" style="padding: var(--space-md) var(--space-xl); font-size: 16px;" :disabled="isSavingDoForm" @click="initAcceptDeliveryJob">
            {{ isSavingDoForm ? 'Accepting...' : 'Accept Delivery Job' }}
          </button>
          <div v-else-if="isMemberTech" class="alert alert-info" style="display: inline-block; max-width: 500px; text-align: left;">
            ⏳ Menunggu <strong>Kepala Teknisi ({{ findTechnician(job.technician_id)?.user?.name || findTechnician(job.technician_id)?.name || 'Lead' }})</strong> memulai pengerjaan. Status akan otomatis diperbarui saat pekerjaan dimulai.
          </div>
        </div>

        <div v-else-if="job.status === 'in_progress' || job.status === 'draft'">
          <div class="form-group">
            <label class="form-label">Problem</label>
            <textarea v-model="doForm.problem" class="form-textarea" rows="3" placeholder="Describe the problem..." :disabled="!isEditable"></textarea>
          </div>
          <div class="form-group">
            <label class="form-label">Customer Type</label>
            <CustomSelect v-model="doForm.customer_category" class="form-select" :options="customerCategoryOptions" disabled title="Customer type follows the delivery order data" />
          </div>
          <div class="form-group">
            <label class="form-label">Action / Repair <span class="text-danger">*</span></label>
            <textarea v-model="doForm.action" class="form-textarea" rows="3" placeholder="Action taken..." :disabled="!isEditable"></textarea>
          </div>
          <div class="responsive-flex mb-md">
            <div class="form-group" style="flex: 1;">
              <label class="form-label">Time In (Auto)</label>
              <input v-if="isTechnician || isEditable" v-model="doForm.time_in" type="time" class="form-input" readonly disabled>
              <input v-else :value="formatTimeWithDate(doForm.time_in, job?.created_at)" type="text" class="form-input" readonly disabled />
            </div>
            <div class="form-group" style="flex: 1;">
              <label class="form-label">Time Out (Auto)</label>
              <input v-if="isTechnician || isEditable" v-model="doForm.time_out" type="time" class="form-input" readonly disabled placeholder="Auto at completion">
              <input v-else :value="formatTimeWithDate(doForm.time_out, job?.updated_at)" type="text" class="form-input" readonly disabled />
            </div>
          </div>
          <div class="responsive-flex mb-md align-center">
            <label style="display: flex; align-items: center; gap: 0.5rem;" :style="{ opacity: isEditable ? 1 : 0.7, pointerEvents: isEditable ? 'auto' : 'none' }">
              <input type="checkbox" v-model="doForm.is_tested" :disabled="!isEditable"> Is Tested? (opsional)
            </label>
            <label style="display: flex; align-items: center; gap: 0.5rem;" :style="{ opacity: isEditable ? 1 : 0.7, pointerEvents: isEditable ? 'auto' : 'none' }">
              <input type="checkbox" v-model="doForm.is_completed" :disabled="!isEditable"> Is Completed?
            </label>
          </div>
          <!-- 3 Foto Teknisi: 1. Foto Pengantaran/Problem, 2. Foto Instal/Service, 3. Foto Selesai -->
          <div class="form-group mt-md">
            <label class="form-label font-bold" style="font-size: 14px; margin-bottom: 6px; display: block;">Dokumentasi Foto Pekerjaan</label>
            <p class="text-xs text-muted mb-sm">Lampirkan foto pengantaran/problem, instalasi/service, dan foto selesai.</p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;">
              <!-- 1. Foto Pengantaran / Problem -->
              <div class="photo-upload-card" style="border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 10px; background: var(--color-surface-sunken);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <span class="text-xs font-bold">1. Foto Pengantaran / Problem</span>
                  <button v-if="doForm.photo_before && isEditable" type="button" class="btn btn-danger btn-xs" style="border-radius: 50%; width: 22px; height: 22px; padding: 0; line-height: 1;" @click="clearPhoto('before')" title="Hapus foto">✕</button>
                </div>
                <div v-if="doForm.photo_before" style="position: relative; cursor: pointer; text-align: center; border-radius: 6px; overflow: hidden; background: #000; height: 130px; display: flex; align-items: center; justify-content: center;" @click="servicePhotoZoom = doForm.photo_before">
                  <img :src="doForm.photo_before" alt="1. Foto Pengantaran / Problem" style="width: 100%; height: 100%; object-fit: contain;">
                  <span style="position: absolute; bottom: 0; left: 0; right: 0; background: rgba(0,0,0,0.6); color: #fff; font-size: 10px; padding: 2px;">🔍 Klik perbesar</span>
                </div>
                <div v-else-if="isEditable" style="display: flex; gap: 6px; height: 130px; align-items: center; justify-content: center;">
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                    <span>Ambil Foto</span>
                    <input ref="fileInputBefore" type="file" accept="image/*" capture="environment" style="display: none;" @change="e => handlePhotoFile(e, 'before')" />
                  </label>
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.2 15c.7-1.2 1-2.5.7-3.9-.6-2-2.4-3.5-4.4-3.5h-1.2c-.7-3-3.2-5.2-6.2-5.6-3-.3-5.9 1.3-7.3 4-1.2 2.5-1 6.5.5 8.8m8.7-1.6V21"/><path d="M16 16l-4-4-4 4"/></svg>
                    <span>Pilih File</span>
                    <input type="file" accept="image/*" style="display: none;" @change="e => handlePhotoFile(e, 'before')" />
                  </label>
                </div>
                <div v-else class="text-xs text-muted text-center" style="height: 130px; display: flex; align-items: center; justify-content: center;">-</div>
              </div>

              <!-- 2. Foto Instal / Service -->
              <div class="photo-upload-card" style="border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 10px; background: var(--color-surface-sunken);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <span class="text-xs font-bold">2. Foto Instal / Service</span>
                  <button v-if="doForm.photo_progress && isEditable" type="button" class="btn btn-danger btn-xs" style="border-radius: 50%; width: 22px; height: 22px; padding: 0; line-height: 1;" @click="clearPhoto('progress')" title="Hapus foto">✕</button>
                </div>
                <div v-if="doForm.photo_progress" style="position: relative; cursor: pointer; text-align: center; border-radius: 6px; overflow: hidden; background: #000; height: 130px; display: flex; align-items: center; justify-content: center;" @click="servicePhotoZoom = doForm.photo_progress">
                  <img :src="doForm.photo_progress" alt="2. Foto Instal / Service" style="width: 100%; height: 100%; object-fit: contain;">
                  <span style="position: absolute; bottom: 0; left: 0; right: 0; background: rgba(0,0,0,0.6); color: #fff; font-size: 10px; padding: 2px;">🔍 Klik perbesar</span>
                </div>
                <div v-else-if="isEditable" style="display: flex; gap: 6px; height: 130px; align-items: center; justify-content: center;">
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                    <span>Ambil Foto</span>
                    <input ref="fileInputProgress" type="file" accept="image/*" capture="environment" style="display: none;" @change="e => handlePhotoFile(e, 'progress')" />
                  </label>
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.2 15c.7-1.2 1-2.5.7-3.9-.6-2-2.4-3.5-4.4-3.5h-1.2c-.7-3-3.2-5.2-6.2-5.6-3-.3-5.9 1.3-7.3 4-1.2 2.5-1 6.5.5 8.8m8.7-1.6V21"/><path d="M16 16l-4-4-4 4"/></svg>
                    <span>Pilih File</span>
                    <input type="file" accept="image/*" style="display: none;" @change="e => handlePhotoFile(e, 'progress')" />
                  </label>
                </div>
                <div v-else class="text-xs text-muted text-center" style="height: 130px; display: flex; align-items: center; justify-content: center;">-</div>
              </div>

              <!-- 3. Foto Selesai -->
              <div class="photo-upload-card" style="border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 10px; background: var(--color-surface-sunken);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <span class="text-xs font-bold">3. Foto Selesai</span>
                  <button v-if="doForm.photo_after && isEditable" type="button" class="btn btn-danger btn-xs" style="border-radius: 50%; width: 22px; height: 22px; padding: 0; line-height: 1;" @click="clearPhoto('after')" title="Hapus foto">✕</button>
                </div>
                <div v-if="doForm.photo_after" style="position: relative; cursor: pointer; text-align: center; border-radius: 6px; overflow: hidden; background: #000; height: 130px; display: flex; align-items: center; justify-content: center;" @click="servicePhotoZoom = doForm.photo_after">
                  <img :src="doForm.photo_after" alt="3. Foto Selesai" style="width: 100%; height: 100%; object-fit: contain;">
                  <span style="position: absolute; bottom: 0; left: 0; right: 0; background: rgba(0,0,0,0.6); color: #fff; font-size: 10px; padding: 2px;">🔍 Klik perbesar</span>
                </div>
                <div v-else-if="isEditable" style="display: flex; gap: 6px; height: 130px; align-items: center; justify-content: center;">
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                    <span>Ambil Foto</span>
                    <input ref="fileInputAfter" type="file" accept="image/*" capture="environment" style="display: none;" @change="e => handlePhotoFile(e, 'after')" />
                  </label>
                  <label class="btn btn-outline flex-1 cursor-pointer" style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px 6px; font-size: 11px; height: 100%; text-align: center;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.2 15c.7-1.2 1-2.5.7-3.9-.6-2-2.4-3.5-4.4-3.5h-1.2c-.7-3-3.2-5.2-6.2-5.6-3-.3-5.9 1.3-7.3 4-1.2 2.5-1 6.5.5 8.8m8.7-1.6V21"/><path d="M16 16l-4-4-4 4"/></svg>
                    <span>Pilih File</span>
                    <input type="file" accept="image/*" style="display: none;" @change="e => handlePhotoFile(e, 'after')" />
                  </label>
                </div>
                <div v-else class="text-xs text-muted text-center" style="height: 130px; display: flex; align-items: center; justify-content: center;">-</div>
              </div>
            </div>
          </div>
          <div class="responsive-flex mt-md">
            <div class="form-group" style="flex: 1;">
              <label class="form-label">Technician Name</label>
              <input v-model="doForm.technician_name" type="text" class="form-input" readonly disabled>
              <div v-if="!isLeadTech && job?.technician_id" style="margin-top: 4px; display: inline-flex; align-items: center; gap: 4px;" class="badge badge-warning">
                Anggota (Kepala: {{ findTechnician(job.technician_id)?.user?.name || findTechnician(job.technician_id)?.name || 'Lead' }})
              </div>
              <label class="form-label mt-sm">Technician Signature <span v-if="isLeadTech" class="text-danger">*</span></label>
              <div v-if="isLeadTech">
                <SignaturePad
                  v-model="doForm.technician_signature"
                  height="150px"
                  :allow-image-upload="isLeadTech"
                />
              </div>
              <div v-else class="sig-pad-placeholder">
                <div v-if="doForm.technician_signature" style="border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 8px; text-align: center; background: #fff;">
                  <img :src="doForm.technician_signature" alt="Technician Signature" style="max-height: 120px;" />
                  <div class="text-xs text-muted mt-xs">Ditandatangani oleh Kepala Teknisi ({{ findTechnician(job?.technician_id)?.user?.name || 'Lead' }})</div>
                </div>
                <div v-else style="padding: 24px; text-align: center; background: var(--color-bg-secondary, #f8f9fa); border: 1px dashed var(--color-border); border-radius: var(--radius-sm); color: var(--color-text-muted);">
                  🔒 Anda ditugaskan sebagai <strong>Anggota Teknisi</strong>. Tanda tangan teknisi hanya dapat diberikan oleh <strong>Kepala Teknisi ({{ findTechnician(job?.technician_id)?.user?.name || 'Lead' }})</strong>.
                </div>
              </div>
            </div>
            <div class="form-group" style="flex: 1;">
              <label class="form-label">Customer / PIC Name <span v-if="isEditable && !hasMasterDoCustomerSignature" class="text-danger">*</span></label>
              <input v-model="doForm.customer_name" type="text" class="form-input" :readonly="hasMasterDoCustomerSignature" :disabled="!isEditable || hasMasterDoCustomerSignature" placeholder="Customer PIC name">
              <label class="form-label mt-sm">Customer Signature <span v-if="isEditable" class="text-danger">*</span></label>
              <div v-if="hasMasterDoCustomerSignature" style="border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 8px; text-align: center; background: #fff; pointer-events: none;">
                <img :src="masterDoCustomerSignature" alt="Customer Signature" style="max-height: 120px;" />
                <div class="text-xs text-muted mt-xs">Tanda tangan customer (dari master/pengaturan awal)</div>
              </div>
              <div v-else :style="{ pointerEvents: isEditable ? 'auto' : 'none' }">
                <SignaturePad v-model="doForm.customer_signature" height="150px" />
              </div>
            </div>
          </div>
          <div class="mt-lg responsive-flex">
            <button v-if="canManageDo" class="btn btn-outline" style="flex: 1; padding: var(--space-md);" :disabled="isSavingDoForm" @click="saveDeliveryForm()">
              {{ isSavingDoForm ? 'Saving...' : 'Save Draft' }}
            </button>
            <button v-if="canManageDo" class="btn btn-primary" style="flex: 2; padding: var(--space-md); font-size: 16px;" :disabled="isSavingDoForm || !isDeliveryFormCompleted" @click="initCompleteDeliveryJob">
              {{ isSavingDoForm ? 'Saving...' : (isDeliveryFormCompleted ? '✅ Complete Delivery' : '🔒 Complete Form First') }}
            </button>
            <div v-if="isMemberTech" class="alert alert-info" style="flex: 100%; margin: 0; font-size: 13px;">
              ℹ️ Anda bertugas sebagai <strong>Anggota Teknisi</strong>. Pengisian form dan penyelesaian pekerjaan dilakukan oleh <strong>Kepala Teknisi ({{ findTechnician(job?.technician_id)?.user?.name || findTechnician(job?.technician_id)?.name || 'Lead' }})</strong>.
            </div>
          </div>
        </div>

        <div v-else-if="job.status === 'completed'">
          <div class="form-group mt-md mb-md" v-if="deliveryOrder?.photo_before || deliveryOrder?.photo_progress || deliveryOrder?.photo_after" style="padding: 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-md);">
            <div class="text-sm font-bold mb-sm">Dokumentasi Foto Pengantaran / Service</div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
              <div v-if="deliveryOrder.photo_before" style="text-align: center;">
                <div class="text-xs text-muted mb-xs">1. Foto Pengantaran / Problem</div>
                <img :src="deliveryOrder.photo_before" alt="1. Foto Pengantaran / Problem" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = deliveryOrder.photo_before">
              </div>
              <div v-if="deliveryOrder.photo_progress" style="text-align: center;">
                <div class="text-xs text-muted mb-xs">2. Foto Instal / Service</div>
                <img :src="deliveryOrder.photo_progress" alt="2. Foto Instal / Service" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = deliveryOrder.photo_progress">
              </div>
              <div v-if="deliveryOrder.photo_after" style="text-align: center;">
                <div class="text-xs text-muted mb-xs">3. Foto Selesai</div>
                <img :src="deliveryOrder.photo_after" alt="3. Foto Selesai" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = deliveryOrder.photo_after">
              </div>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Problem</label>
            <div class="p-sm text-sm" style="background: var(--color-surface-sunken); border-radius: var(--radius-sm); white-space: pre-wrap;">{{ deliveryOrder?.problem || '-' }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Action / Repair</label>
            <div class="p-sm text-sm" style="background: var(--color-surface-sunken); border-radius: var(--radius-sm); white-space: pre-wrap;">{{ deliveryOrder?.action || '-' }}</div>
          </div>
          <div class="form-group mt-md" style="padding: 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-md);">
            <div class="text-sm font-bold mb-xs">Timestamps</div>
            <div class="text-sm text-muted">Start (Time In): <strong>{{ deliveryOrder?.time_in || '-' }}</strong></div>
            <div class="text-sm text-muted">End (Time Out): <strong>{{ deliveryOrder?.time_out || '-' }}</strong></div>
          </div>
          <div class="form-group mt-md" style="padding: 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-md);">
            <div class="text-sm font-bold mb-xs">Signatures</div>
            <div class="text-sm text-muted">Technician: <strong>{{ deliveryOrder?.technician_name || '-' }} ({{ deliveryOrder?.technician_signature ? 'Signed' : '-' }})</strong></div>
            <div class="text-sm text-muted">Customer: <strong>{{ deliveryOrder?.customer_name || '-' }} ({{ deliveryOrder?.customer_signature ? 'Signed' : '-' }})</strong></div>
          </div>
          <div class="mt-md text-success font-bold flex items-center gap-sm">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            Delivery completed on {{ job.completed_at ? new Date(job.completed_at).toLocaleString('en-GB') : '-' }}
          </div>
        </div>
      </div>
    </div>

    <div v-else class="grid-2">
      <!-- Info Section -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Service Information</h2>
        <div class="info-list">
          <div class="info-item">
            <span class="info-label">Job Order No</span>
            <span class="info-value font-bold">{{ displayJobOrderNo }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Customer</span>
            <span class="info-value">{{ customer?.company_name || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Installation Address</span>
            <span class="info-value">{{ resolvedDeliveryAddress }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">PIC & Contact</span>
            <span class="info-value">{{ customer?.name || '-' }} ({{ customer?.phone || '-' }})</span>
          </div>
          <div class="info-item">
            <span class="info-label">Scheduled Date</span>
            <span class="info-value font-bold">{{ resolvedScheduledDate ? new Date(resolvedScheduledDate).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Unit</span>
            <span class="info-value">{{ unit ? formatUnitDisplayName(unit) : '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Serial Number</span>
            <span class="info-value">
              {{ unit?.serial_no || '-' }}
              <button v-if="unit?.id && (job.status === 'in_progress' || job.status === 'draft')" class="btn btn-outline btn-sm" style="margin-left: 8px; padding: 2px 8px; font-size: 0.7rem;" @click="openEditSn(unit)">Edit</button>
            </span>
          </div>
          <div class="info-item">
            <span class="info-label">Contract</span>
            <span class="info-value">{{ contract?.contract_no || '-' }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Status</span>
            <span class="badge" :class="'badge-' + (job.status === 'completed' ? 'success' : job.status === 'in_progress' ? 'info' : job.status === 'draft' ? 'secondary' : 'warning')">
              {{ job.status.toUpperCase().replace('_', ' ') }}
            </span>
          </div>
          <div class="info-item">
            <span class="info-label">Duration / SLA</span>
            <span class="info-value" style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span>{{ slaDurationStr }} (Limit: 2 Hours)</span>
              <span v-if="isJobOverSla(job)" class="badge badge-danger" style="font-size: 11px;">
                ⚠️ Over SLA ({{ formatJobSlaLabel(job) }})
              </span>
            </span>
          </div>
        </div>

        <div class="mt-lg pt-md" style="border-top: 1px solid var(--color-border-light)">
          <h3 class="text-md font-bold mb-sm">Instructions / Complaint</h3>
          <p class="text-sm p-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
            {{ job.instructions || job.service_request?.problem_description || 'No notes.' }}
          </p>
        </div>
      </div>

      <!-- Action Section -->
      <div class="card p-lg">
        <h2 class="card-title mb-md">Inspection Form</h2>

        <div v-if="job.status === 'assigned' || job.status === 'pending' || job.status === 'scheduled'" class="text-center py-xl">
          <p class="mb-lg text-muted">You have not accepted this job yet.</p>
          <button v-if="canManageSr" class="btn btn-primary" style="padding: var(--space-md) var(--space-xl); font-size: 16px;" @click="acceptJob">
            {{ isPreparingForm ? 'Preparing form...' : 'Accept Job' }}
          </button>
        </div>

        <div v-else-if="job.status === 'in_progress' || job.status === 'draft'">
          <div v-if="!serviceReport" class="mb-lg p-md text-center text-muted" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
            <p class="text-sm mb-sm">Inspection form is not available yet.</p>
            <button v-if="canManageSr" class="btn btn-outline" :disabled="isPreparingForm" @click="acceptJob">
              {{ isPreparingForm ? 'Preparing form...' : 'Try Preparing Form' }}
            </button>
          </div>
          <div v-else>
            <div class="mb-lg p-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
              <p class="font-bold mb-xs">Complete Service Forms</p>
              <p class="text-sm text-muted">Open and fill in each form below. Status will turn into a checklist (✅) once completed.</p>
            </div>
          </div>

          <div class="form-list" v-if="serviceReport">
            <button v-if="!isVisitJob" class="btn btn-outline w-full mb-sm text-left flex justify-between items-center p-md" @click="router.push(`/technician/call-services/${serviceReport?.id}/technical-report`)">
              <span class="font-bold"><span v-if="serviceReport?.remarks && (serviceReport?.customer_signature_technical || serviceReport?.technician_signature_technical || serviceReport?.status === 'completed')">✅</span><span v-else>📝</span> 1. Technical Report</span>
              <span>></span>
            </button>
            <button
              v-if="showCopierForm && serviceReport?.status !== 'draft'"
              class="btn btn-outline w-full mb-sm text-left flex justify-between items-center p-md"
              @click="router.push(`/technician/call-services/${serviceReport?.id}/copier-report`)"
            >
              <span class="font-bold"><span v-if="serviceReport?.meter_reading_after || serviceReport?.reading_counter">✅</span><span v-else>📝</span> 1. Copier Service Report</span>
              <span>></span>
            </button>
            <div
              v-else-if="showCopierForm"
              class="p-md text-sm text-muted"
              style="background: var(--color-surface-sunken); border-radius: var(--radius-md); margin-bottom: 8px;"
            >
              📋 Copier visit is <b>draft</b> (not assigned yet). Visit akan muncul setelah di-assign oleh CS.
            </div>
          </div>

          <!-- Dokumentasi Foto Service (bila sudah ada foto tersimpan) -->
          <div v-if="isRenderablePhoto(serviceReport?.photo_before) || isRenderablePhoto(serviceReport?.photo_progress) || isRenderablePhoto(serviceReport?.photo_after)" class="mt-md p-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md); border: 1px dashed var(--color-border);">
            <p class="font-bold mb-xs text-sm">Dokumentasi Foto Service Terlampir</p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px;">
              <div v-if="isRenderablePhoto(serviceReport?.photo_before)" style="text-align: center;">
                <span class="text-xs text-muted mb-xs" style="display: block;">1. Foto Pengantaran / Problem</span>
                <img :src="serviceReport.photo_before" alt="1. Foto Pengantaran / Problem" style="max-height: 100px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = serviceReport.photo_before" @error="(e: any) => e.target.style.display = 'none'" />
              </div>
              <div v-if="isRenderablePhoto(serviceReport?.photo_progress)" style="text-align: center;">
                <span class="text-xs text-muted mb-xs" style="display: block;">2. Foto Instal / Service</span>
                <img :src="serviceReport.photo_progress" alt="2. Foto Instal / Service" style="max-height: 100px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = serviceReport.photo_progress" @error="(e: any) => e.target.style.display = 'none'" />
              </div>
              <div v-if="isRenderablePhoto(serviceReport?.photo_after)" style="text-align: center;">
                <span class="text-xs text-muted mb-xs" style="display: block;">3. Foto Selesai</span>
                <img :src="serviceReport.photo_after" alt="3. Foto Selesai" style="max-height: 100px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer;" @click="servicePhotoZoom = serviceReport.photo_after" @error="(e: any) => e.target.style.display = 'none'" />
              </div>
            </div>
          </div>

          <div class="mt-xl pt-md" style="border-top: 1px solid var(--color-border-light)">
            <div v-if="standaloneList.length" class="mb-md">
              <p class="font-bold mb-xs text-sm">Stand Alone yang sudah dibuat ({{ standaloneList.length }})</p>
              <div
                v-for="st in standaloneList"
                :key="st.id"
                class="flex items-center gap-xs mb-sm"
              >
                <button
                  type="button"
                  class="btn btn-outline flex-1 text-left flex justify-between items-center p-md m-0"
                  @click="router.push(`/technician/standalone-service-history/${st.id}`)"
                >
                  <span class="font-bold">
                    <span v-if="hasDeliveryHistory(st)">✅</span><span v-else>📝</span>
                    {{ standaloneTitle(st) }}
                    <span class="badge" :class="standaloneStatusClass(st)" style="margin-left: 6px;">
                      {{ String(st.status || '-').toUpperCase().replace('_', ' ') }}
                    </span>
                  </span>
                  <span>></span>
                </button>
                <button
                  v-if="isEditable"
                  type="button"
                  class="btn btn-outline p-md"
                  style="border-color: var(--color-danger); color: var(--color-danger); min-width: 44px; display: flex; align-items: center; justify-content: center;"
                  title="Hapus / Batal Stand Alone"
                  @click.stop="confirmDeleteStandalone(st)"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                  </svg>
                </button>
              </div>
            </div>
            <button v-if="isEditable" class="btn btn-outline w-full mb-md" style="padding: var(--space-md); font-size: 16px; border-color: var(--color-primary); color: var(--color-primary);" :disabled="isCreatingStandalone" @click="createStandalone">
              {{ isCreatingStandalone ? 'Membuat form...' : '➕ Tambah Unit Bermasalah (Stand Alone)' }}
            </button>
            <div class="responsive-flex">
              <button v-if="canManageSr" class="btn btn-outline" style="flex: 1; padding: var(--space-md);" :disabled="isSavingSrDraft" @click="saveServiceJobDraft">
                {{ isSavingSrDraft ? 'Saving...' : 'Save Draft' }}
              </button>
              <button v-if="canManageSr" class="btn btn-primary" :disabled="!isAllFormsCompleted" style="flex: 2; padding: var(--space-md); font-size: 16px;" @click="completeJob">
                {{ isAllFormsCompleted ? '✅ Complete Service' : '🔒 Complete Forms First' }}
              </button>
            </div>
          </div>
        </div>

        <div v-else-if="job.status === 'completed'">
          <div class="form-group">
            <label class="form-label">Inspection Result</label>
            <div class="p-sm text-sm" style="background: var(--color-surface-sunken); border-radius: var(--radius-sm); white-space: pre-wrap;">{{ serviceReport?.remarks || '-' }}</div>
          </div>
          <div class="form-group" v-if="serviceReport?.repair_action && serviceReport.repair_action !== '-'">
            <label class="form-label">Repair Action</label>
            <div class="p-sm text-sm" style="background: var(--color-surface-sunken); border-radius: var(--radius-sm)">{{ serviceReport?.repair_action }}</div>
          </div>
                    <div class="form-group mt-md" style="padding: 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-md);">
            <label class="form-label">Direct Component Replacement</label>
            <div v-if="serviceReport?.service_spareparts && serviceReport.service_spareparts.length > 0">
              <div v-for="sp in serviceReport.service_spareparts" :key="sp.id" class="text-sm p-sm" style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <span>
                  {{ sp.item_name || sp.product?.name || findProduct(sp.product_id)?.name || '-' }}
                  <span v-if="!sp.product_id && sp.item_name" class="badge" style="background: #e0f2fe; color: #0369a1; font-size: 10px; padding: 1px 4px; border-radius: 4px; margin-left: 4px;">Manual</span>
                </span>
                <span class="font-bold">x {{ sp.qty }}</span>
              </div>
            </div>
            <div v-else class="text-sm text-muted">No component replacement.</div>
          </div>

          <!-- Dokumentasi Foto Service -->
          <div class="form-group mt-md" v-if="isRenderablePhoto(serviceReport?.photo_before) || isRenderablePhoto(serviceReport?.photo_progress) || isRenderablePhoto(serviceReport?.photo_after)" style="padding: 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-sunken);">
            <div class="text-sm font-bold mb-sm">Dokumentasi Foto Service</div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
              <div v-if="isRenderablePhoto(serviceReport?.photo_before)" style="text-align: center;">
                <div class="text-xs text-muted mb-xs font-semibold">1. Foto Pengantaran / Problem</div>
                <img :src="serviceReport.photo_before" alt="1. Foto Pengantaran / Problem" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer; background: var(--color-surface);" @click="servicePhotoZoom = serviceReport.photo_before" @error="(e: any) => e.target.style.display = 'none'" title="Klik untuk perbesar">
              </div>
              <div v-if="isRenderablePhoto(serviceReport?.photo_progress)" style="text-align: center;">
                <div class="text-xs text-muted mb-xs font-semibold">2. Foto Instal / Service</div>
                <img :src="serviceReport.photo_progress" alt="2. Foto Instal / Service" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer; background: var(--color-surface);" @click="servicePhotoZoom = serviceReport.photo_progress" @error="(e: any) => e.target.style.display = 'none'" title="Klik untuk perbesar">
              </div>
              <div v-if="isRenderablePhoto(serviceReport?.photo_after)" style="text-align: center;">
                <div class="text-xs text-muted mb-xs font-semibold">3. Foto Selesai</div>
                <img :src="serviceReport.photo_after" alt="3. Foto Selesai" style="max-height: 140px; border-radius: 6px; object-fit: contain; width: 100%; border: 1px solid var(--color-border); cursor: pointer; background: var(--color-surface);" @click="servicePhotoZoom = serviceReport.photo_after" @error="(e: any) => e.target.style.display = 'none'" title="Klik untuk perbesar">
              </div>
            </div>
          </div>

          <div class="mt-md text-success font-bold flex items-center gap-sm">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            Job was completed on {{ job.completed_at ? new Date(job.completed_at).toLocaleString('en-GB') : '-' }}
          </div>

          <div class="mt-lg">
            <button class="btn btn-primary w-full" style="padding: var(--space-md); font-size: 16px;" @click="router.push(`/shared/service-reports/${serviceReport?.id}`)">
              📄 View Full Report (Digital)
            </button>
          </div>

          <div v-if="standaloneList.length" class="mt-lg pt-md" style="border-top: 1px solid var(--color-border-light)">
            <p class="font-bold mb-xs text-sm">Stand Alone yang sudah dibuat ({{ standaloneList.length }})</p>
            <div
              v-for="st in standaloneList"
              :key="st.id"
              class="flex items-center gap-xs mb-sm"
            >
              <button
                type="button"
                class="btn btn-outline flex-1 text-left flex justify-between items-center p-md m-0"
                @click="router.push(`/technician/standalone-service-history/${st.id}`)"
              >
                <span class="font-bold">
                  <span v-if="hasDeliveryHistory(st)">✅</span><span v-else>📝</span>
                  {{ standaloneTitle(st) }}
                  <span class="badge" :class="standaloneStatusClass(st)" style="margin-left: 6px;">
                    {{ String(st.status || '-').toUpperCase().replace('_', ' ') }}
                  </span>
                </span>
                <span>></span>
              </button>
              <button
                v-if="isEditable"
                type="button"
                class="btn btn-outline p-md"
                style="border-color: var(--color-danger); color: var(--color-danger); min-width: 44px; display: flex; align-items: center; justify-content: center;"
                title="Hapus / Batal Stand Alone"
                @click.stop="confirmDeleteStandalone(st)"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  <line x1="10" y1="11" x2="10" y2="17"></line>
                  <line x1="14" y1="11" x2="14" y2="17"></line>
                </svg>
              </button>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- ========== ACCEPT JOB MODAL ========== -->
    <Teleport to="body">
      <Transition name="confirm-modal">
        <div v-if="showAcceptModal" class="confirm-overlay" @click.self="showAcceptModal = false">
          <div class="confirm-dialog">
            <div class="confirm-ribbon confirm-ribbon--blue"></div>
            <div class="confirm-body">
              <div class="confirm-icon-circle confirm-icon--blue">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polygon points="5 3 19 12 5 21 5 3"/>
                </svg>
              </div>
              <h3 class="confirm-heading">Accept This Job?</h3>
              <p class="confirm-text">
                Start time <strong>(time_in)</strong> will be recorded once you accept.
                Make sure you are ready to begin the service.
              </p>
              <div class="confirm-info-card">
                <div class="confirm-info-row">
                  <span class="confirm-info-label">Job Order</span>
                  <span class="confirm-info-value">{{ displayJobOrderNo }}</span>
                </div>
                <div class="confirm-info-row">
                  <span class="confirm-info-label">Customer</span>
                  <span class="confirm-info-value">{{ customer?.company_name || '-' }}</span>
                </div>
              </div>
              <div class="confirm-buttons">
                <button class="confirm-btn-cancel" @click="showAcceptModal = false">Cancel</button>
                <button class="confirm-btn-primary confirm-btn--blue" @click="confirmAcceptJob">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                  Accept &amp; Start
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ========== COMPLETE JOB MODAL ========== -->
    <Teleport to="body">
      <Transition name="confirm-modal">
        <div v-if="showCompleteModal" class="confirm-overlay" @click.self="showCompleteModal = false">
          <div class="confirm-dialog">
            <div class="confirm-ribbon confirm-ribbon--green"></div>
            <div class="confirm-body">
              <div class="confirm-icon-circle confirm-icon--green">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
              </div>
              <h3 class="confirm-heading">Complete This Job?</h3>
              <p class="confirm-text">
                Finish time <strong>(time_out)</strong> will be recorded and the job
                will be marked as <strong>completed</strong>. This action cannot be undone.
              </p>
              <div class="confirm-info-card">
                <div class="confirm-info-row">
                  <span class="confirm-info-label">Job Order</span>
                  <span class="confirm-info-value">{{ displayJobOrderNo }}</span>
                </div>
                <div class="confirm-info-row">
                  <span class="confirm-info-label">Customer</span>
                  <span class="confirm-info-value">{{ customer?.company_name || '-' }}</span>
                </div>
                <div class="confirm-info-row">
                  <span class="confirm-info-label">Duration</span>
                  <span class="confirm-info-value">{{ slaDurationStr }}</span>
                </div>
              </div>
              <div class="confirm-buttons">
                <button class="confirm-btn-cancel" @click="showCompleteModal = false">Cancel</button>
                <button class="confirm-btn-primary confirm-btn--green" :disabled="isCompletingJob" @click="confirmCompleteJob">
                  <svg v-if="!isCompletingJob" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  <span v-if="isCompletingJob" class="confirm-loading-spinner"></span>
                  {{ isCompletingJob ? 'Completing...' : 'Yes, Complete Job' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ========== ADD UNIT MODAL ========== -->
    <FormModal :open="showAddUnitModal" title="Daftarkan Unit Baru (DO)" @close="showAddUnitModal = false" @submit="submitUnitForm">
      <div class="form-group">
        <label class="form-label">Serial Number <span class="text-danger">*</span></label>
        <input v-model="unitForm.serial_no" @input="unitForm.serial_no = ($event.target as HTMLInputElement).value.toUpperCase()" type="text" class="form-input" style="text-transform: uppercase;" placeholder="Masukkan Serial Number">
      </div>
      <div class="form-group mt-sm">
        <label class="form-label">Brand <span class="text-danger">*</span></label>
        <CustomSelect v-model="unitForm.brand_id" :options="useMasterStore().brands.map((b: any) => ({ value: b.id, label: b.name }))" placeholder="-- Pilih Brand --" />
      </div>
      <div class="form-group mt-sm">
        <label class="form-label">Model <span class="text-danger">*</span></label>
        <input v-model="unitForm.model" type="text" class="form-input" placeholder="Masukkan Model Mesin">
      </div>
      <template #footer>
        <button class="btn btn-outline" @click="showAddUnitModal = false">Batal</button>
        <button class="btn btn-primary" :disabled="isSavingUnit" @click="submitUnitForm">
          {{ isSavingUnit ? 'Menyimpan...' : 'Simpan Unit' }}
        </button>
      </template>
    </FormModal>

    <!-- ========== EDIT SN MODAL ========== -->
    <FormModal :open="showEditSnModal" title="Edit Serial Number Unit" @close="showEditSnModal = false" @submit="submitEditSn">
      <div class="form-group">
        <label class="form-label">Serial Number Baru <span class="text-danger">*</span></label>
        <input v-model="editSnForm.serial_no" @input="editSnForm.serial_no = ($event.target as HTMLInputElement).value.toUpperCase()" type="text" class="form-input" style="text-transform: uppercase;" placeholder="Masukkan Serial Number">
      </div>
      <template #footer>
        <button class="btn btn-outline" @click="showEditSnModal = false">Batal</button>
        <button class="btn btn-primary" :disabled="isSavingSn" @click="submitEditSn">
          {{ isSavingSn ? 'Menyimpan...' : 'Update SN' }}
        </button>
      </template>
    </FormModal>

    <ConfirmDialog
      :open="showAcceptDeliveryConfirm"
      title="Accept Delivery Job?"
      message="Are you sure you want to accept this delivery job now? Start time (time_in) will be recorded."
      variant="info"
      confirmLabel="Yes, Accept"
      @close="showAcceptDeliveryConfirm = false"
      @confirm="executeAcceptDeliveryJob"
    />
    <ConfirmDialog
      :open="showCompleteDeliveryConfirm"
      title="Complete Delivery?"
      message="Are you sure you want to complete this delivery? End time (time_out) will be recorded."
      variant="success"
      confirmLabel="Yes, Complete"
      @close="showCompleteDeliveryConfirm = false"
      @confirm="executeCompleteDeliveryJob"
    />
    <ConfirmDialog
      :open="showNewStandaloneConfirm"
      title="Job berhasil diselesaikan!"
      message="Apakah ada tambahan servis unit lain (Buat SH Stand Alone) di lokasi ini?"
      variant="success"
      confirmLabel="Ya, Buat Baru"
      cancelLabel="Tidak, Kembali"
      @close="declineNewStandaloneDelivery"
      @confirm="executeNewStandaloneDelivery"
    />
    <ConfirmDialog
      :open="showDeleteStandaloneConfirm"
      title="Batalkan / Hapus Stand Alone"
      :message="`Apakah Anda yakin ingin membatalkan/menghapus Stand Alone '${standaloneTitle(standaloneToDelete)}'? Data form stand alone ini akan dihapus.`"
      variant="danger"
      confirmLabel="Ya, Hapus"
      cancelLabel="Batal"
      :loading="isDeletingStandalone"
      @close="showDeleteStandaloneConfirm = false"
      @confirm="handleDeleteStandalone"
    />

    <!-- Service Photo Zoom Modal -->
    <Teleport to="body">
      <div v-if="servicePhotoZoom" class="confirm-overlay" @click="servicePhotoZoom = null" style="background: rgba(0, 0, 0, 0.75);">
        <div style="position: relative; max-width: 90vw; max-height: 90vh; display: flex; flex-direction: column; align-items: center; background: var(--color-surface); padding: 12px; border-radius: 8px;" @click.stop>
          <img :src="servicePhotoZoom" alt="Zoom Foto" style="max-width: 85vw; max-height: 80vh; object-fit: contain; border-radius: 6px;" />
          <button type="button" class="btn btn-outline btn-sm mt-sm" @click="servicePhotoZoom = null">✕ Tutup</button>
        </div>
      </div>
    </Teleport>

  </div>
</template>

<style scoped>
.grid-2 {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-lg);
}
@media (min-width: 1024px) {
  .grid-2 {
    grid-template-columns: 1fr 1.5fr;
  }
}
.info-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.info-item {
  display: flex;
  flex-direction: column;
}
.info-label {
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
  margin-bottom: 2px;
}
.info-value {
  font-size: var(--font-size-sm);
  color: var(--color-text);
}
</style>

<!-- Non-scoped: modal is Teleported to body -->
<style>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.confirm-dialog {
  background: var(--color-surface, #fff);
  border-radius: 20px;
  width: 100%;
  max-width: 400px;
  box-shadow:
    0 24px 48px -12px rgba(0, 0, 0, 0.25),
    0 0 0 1px rgba(0, 0, 0, 0.05);
  overflow: hidden;
}

.confirm-ribbon {
  height: 5px;
  width: 100%;
}
.confirm-ribbon--blue {
  background: linear-gradient(90deg, #3b82f6, #6366f1, #8b5cf6);
}
.confirm-ribbon--green {
  background: linear-gradient(90deg, #10b981, #059669, #047857);
}

.confirm-body {
  padding: 28px 24px 24px;
  text-align: center;
}

.confirm-icon-circle {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
  animation: confirmBounceIn 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.confirm-icon--blue {
  background: linear-gradient(135deg, #eff6ff, #dbeafe);
  color: #3b82f6;
  box-shadow: 0 0 0 6px rgba(59, 130, 246, 0.08);
}
.confirm-icon--green {
  background: linear-gradient(135deg, #ecfdf5, #d1fae5);
  color: #059669;
  box-shadow: 0 0 0 6px rgba(16, 185, 129, 0.08);
}

@keyframes confirmBounceIn {
  0% { transform: scale(0); opacity: 0; }
  60% { transform: scale(1.15); }
  100% { transform: scale(1); opacity: 1; }
}

.confirm-heading {
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text, #111827);
  margin: 0 0 8px;
  letter-spacing: -0.2px;
}

.confirm-text {
  font-size: 13.5px;
  color: var(--color-text-secondary, #6b7280);
  margin: 0 0 20px;
  line-height: 1.55;
}

.confirm-info-card {
  background: var(--color-surface-sunken, #f8fafc);
  border: 1px solid var(--color-border-light, #f1f5f9);
  border-radius: 12px;
  padding: 12px 16px;
  margin-bottom: 20px;
}

.confirm-info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 0;
}
.confirm-info-row + .confirm-info-row {
  border-top: 1px solid var(--color-border-light, #f1f5f9);
}

.confirm-info-label {
  font-size: 11.5px;
  color: var(--color-text-muted, #9ca3af);
  text-transform: uppercase;
  letter-spacing: 0.6px;
  font-weight: 600;
}

.confirm-info-value {
  font-size: 13px;
  color: var(--color-text, #111827);
  font-weight: 600;
  max-width: 55%;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.confirm-buttons {
  display: flex;
  gap: 10px;
}

.confirm-btn-cancel,
.confirm-btn-primary {
  flex: 1;
  padding: 11px 16px;
  border-radius: 12px;
  font-size: 13.5px;
  font-weight: 600;
  border: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.2s ease;
  min-height: 44px;
}

.confirm-btn-cancel {
  background: var(--color-surface-sunken, #f1f5f9);
  color: var(--color-text-secondary, #64748b);
}
.confirm-btn-cancel:hover {
  background: #e2e8f0;
  color: var(--color-text, #111827);
}

.confirm-btn--blue {
  background: linear-gradient(135deg, #3b82f6, #6366f1);
  color: #fff;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.25);
}
.confirm-btn--blue:hover {
  box-shadow: 0 6px 20px rgba(59, 130, 246, 0.4);
  transform: translateY(-1px);
}

.confirm-btn--green {
  background: linear-gradient(135deg, #10b981, #059669);
  color: #fff;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.25);
}
.confirm-btn--green:hover {
  box-shadow: 0 6px 20px rgba(16, 185, 129, 0.4);
  transform: translateY(-1px);
}
.confirm-btn--green:disabled {
  opacity: 0.65;
  cursor: not-allowed;
  transform: none !important;
}

.confirm-loading-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: confirmSpin 0.65s linear infinite;
}

@keyframes confirmSpin {
  to { transform: rotate(360deg); }
}

/* Transition */
.confirm-modal-enter-active {
  transition: opacity 0.25s ease;
}
.confirm-modal-enter-active .confirm-dialog {
  transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.25s ease;
}
.confirm-modal-leave-active {
  transition: opacity 0.2s ease;
}
.confirm-modal-leave-active .confirm-dialog {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.confirm-modal-enter-from {
  opacity: 0;
}
.confirm-modal-enter-from .confirm-dialog {
  transform: scale(0.92) translateY(12px);
  opacity: 0;
}
.confirm-modal-leave-to {
  opacity: 0;
}
.confirm-modal-leave-to .confirm-dialog {
  transform: scale(0.96) translateY(6px);
  opacity: 0;
}

.responsive-flex {
  display: flex;
  gap: 1rem;
}

.responsive-flex.align-center {
  align-items: center;
}

@media (max-width: 768px) {
  .responsive-flex {
    flex-direction: column;
    gap: 1rem;
  }
  .responsive-flex.align-center {
    align-items: flex-start;
  }
}
</style>
