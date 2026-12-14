<script setup lang="ts">
// @ts-nocheck
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import DataTable from '@/components/ui/DataTable.vue'
import FormModal from '@/components/ui/FormModal.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import SignaturePad from '@/components/ui/SignaturePad.vue'
import ServiceTypeTrigger from '@/components/ui/ServiceTypeTrigger.vue'
import { useMasterStore } from '@/composables/useMasterStore'
import { useAuth } from '@/composables/useAuth'
import { usePermission } from '@/composables/usePermission'
import { useToast } from '@/composables/useToast'
import { useResourcesStore } from '@/stores/resources.store'
import { useRouter } from 'vue-router'
import { api } from '@/services/api'
import { hasDeliveryHistory, printDeliveryServiceHistory } from '@/utils/printDeliveryHistory'
import { printDeliveryOrder } from '@/utils/printDeliveryOrder'
import { printPurchaseOrder } from '@/utils/printPurchaseOrder'
import { getJobMemberTechIds } from '@/utils/jobTechnician'
import { formatDeliveryOrderItemLabel } from '@/utils/deliveryOrderItems'
import type { TableColumn, ServiceReport, SparepartRequest } from '@/types'

const { can } = usePermission()
const router = useRouter()
const route = useRoute()
const toast = useToast()
const masterStore = useMasterStore()
const { ensureResourcesLoaded } = masterStore
const resources = useResourcesStore()
const { currentUser } = useAuth()

const {
  serviceReports: data,
  deliveryOrders,
  jobOrders,
  contractItems,
  customers,
  technicians,
  units,
  products,
  sparepartRequests,
  sales,
  warranties,
  findContractItem,
  findCustomer,
  findTechnician,
  findProduct,
  findUnit,
  findBrand,
  findUnitType,
  findServiceReport,
  formatUnitDisplayName,
  formatProductDisplayName,
} = useMasterStore()

const customerOptions = computed(() =>
  (customers.value as any[]).map((c: any) => ({
    value: c.id,
    label: c.company_name || c.name,
  })),
)

const unitOptions = computed(() =>
  (units.value as any[]).map((u: any) => {
    const sn = u.serial_no || u.serial_number || ''
    return {
      value: u.id,
      label: `${formatUnitDisplayName(u)}${sn ? ` (SN: ${sn})` : ''}`,
    }
  }),
)

const serviceTypeOptions = [
  { value: 'repair', label: 'Repair' },
  { value: 'maintenance', label: 'Service Warranty' },
  { value: 'copier', label: 'Copier' },
  { value: 'corrective', label: 'Corrective' },
  { value: 'preventive', label: 'Preventive' },
  { value: 'troubleshooting', label: 'Troubleshooting' },
  { value: 'installation', label: 'Installation' },
  { value: 'delivery', label: 'Delivery' },
]

const technicianOptions = computed(() =>
  (technicians.value as any[]).map((t: any) => ({
    value: t.id,
    label: t.name,
  })),
)

const statusOptions = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'Continue (In Progress)' },
  { value: 'completed', label: 'Done (Test OK)' },
  { value: 'cancelled', label: 'Cancelled' },
]

const sparepartProductOptions = computed(() =>
  (products.value as any[]).map((p: any) => ({
    value: p.id,
    label: p.name,
  })),
)

const printTypeOptions = [
  {
    value: 'technical' as ReportType,
    title: 'Technical Report Form',
    desc: 'Laporan teknis servis lengkap (detail masalah unit, tindakan perbaikan, pergantian sparepart & tanda tangan).',
    badge: 'Standard',
    icon: 'technical'
  },
  {
    value: 'history' as ReportType,
    title: 'Service History Form',
    desc: 'Ringkasan riwayat pengerjaan servis unit & verifikasi pengujian mesin (Tested & Completed status).',
    badge: 'Summary',
    icon: 'history'
  },
  {
    value: 'copier' as ReportType,
    title: 'Copier Service Report',
    desc: 'Format khusus mesin fotokopi dengan pencatatan counter meter (Black/White & Color).',
    badge: 'Mesin Copier',
    icon: 'copier'
  },
]

// Tab: service reports | delivery history | sparepart requests | first installation
const activeTab = ref<'service' | 'delivery' | 'sparepart' | 'first_installation'>('service')
const isLoadingFirstInstallations = ref(false)

// Filter customer berlaku untuk semua tab (service, delivery, sparepart).
const customerFilter = ref('')
const statusFilter = ref('')
const initialSearchQuery = ref(String(route.query.q || ''))
const customerFilterOptions = computed(() => [
  { value: '', label: 'All Customers' },
  ...(customers.value as any[]).map((c: any) => ({
    value: String(c.id),
    label: c.company_name || c.name || '-',
  })),
])

function matchesCustomer(id: any): boolean {
  if (!customerFilter.value) return true
  return String(id) === customerFilter.value
}

const statusFilterOptions = computed(() => [
  { value: '', label: 'All Status' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending', label: 'Pending' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'open', label: 'Open (legacy)' },
])

const serviceTypeFilter = ref('')
const serviceTypeFilterOptions = computed(() => [
  { value: '', label: 'All Service Types' },
  { value: 'copier', label: 'Copier' },
  { value: 'repair', label: 'Repair' },
  { value: 'maintenance', label: 'Service Warranty' },
  { value: 'corrective', label: 'Corrective' },
  { value: 'preventive', label: 'Preventive' },
  { value: 'troubleshooting', label: 'Troubleshooting' },
  { value: 'installation', label: 'Installation' },
  { value: 'delivery', label: 'Delivery' },
])

const doTypeFilter = ref('')
const doTypeFilterOptions = computed(() => [
  { value: '', label: 'All Types' },
  { value: 'rental', label: 'Rental' },
  { value: 'service', label: 'Service' },
  { value: 'sale', label: 'Sales' },
  { value: 'replacement', label: 'Replacement' },
  { value: 'return', label: 'Return' },
])

let srRefreshTimer: any = null

function hasOpenModal(): boolean {
  return Boolean(
    showModal.value ||
    showConfirm.value ||
    showCreatePOModal.value ||
    showSrDetail.value ||
    showSprDetail.value ||
    showDoDetail.value ||
    printModalOpen.value
  )
}

async function silentRefresh(bypassCache = true) {
  if (hasOpenModal()) return
  if (document.visibilityState !== 'visible') return
  try {
    await masterStore.refreshOnly(['serviceReports', 'deliveryOrders', 'sparepartRequests', 'sales'], bypassCache)
  } catch (err) {
    // silent background refresh
  }
}

function onFocusOrVisible() {
  if (document.visibilityState === 'visible') {
    void silentRefresh(true)
  }
}

function onDataMutated() {
  void silentRefresh(true)
}

onMounted(async () => {
  const requestedTab = String(route.query.tab || '')
  if (['service', 'delivery', 'sparepart', 'first_installation'].includes(requestedTab)) {
    activeTab.value = requestedTab as typeof activeTab.value
  }
  if (route.query.customer_id) {
    customerFilter.value = String(route.query.customer_id)
  }
  if (route.query.q) {
    initialSearchQuery.value = String(route.query.q)
  }
  await ensureResourcesLoaded(route.path)
  void silentRefresh(true)

  // Auto-reload setiap 10 detik agar data baru selalu muncul otomatis
  srRefreshTimer = setInterval(() => void silentRefresh(true), 10000)

  window.addEventListener('focus', onFocusOrVisible)
  window.addEventListener('bias:data-mutated', onDataMutated)
  document.addEventListener('visibilitychange', onFocusOrVisible)
})

onUnmounted(() => {
  if (srRefreshTimer) {
    clearInterval(srRefreshTimer)
    srRefreshTimer = null
  }
  window.removeEventListener('focus', onFocusOrVisible)
  window.removeEventListener('bias:data-mutated', onDataMutated)
  document.removeEventListener('visibilitychange', onFocusOrVisible)
})

watch(() => route.query.q, (val) => {
  initialSearchQuery.value = String(val || '')
})

watch(() => route.query.tab, (val) => {
  const requestedTab = String(val || '')
  if (['service', 'delivery', 'sparepart', 'first_installation'].includes(requestedTab)) {
    activeTab.value = requestedTab as typeof activeTab.value
  }
})

watch(activeTab, (tab) => {
  if (tab === 'delivery') {
    void masterStore.refreshOnly(['deliveryOrders'], true)
  } else if (tab === 'sparepart') {
    void masterStore.refreshOnly(['sparepartRequests', 'purchaseOrders', 'technicians', 'serviceReports'], true)
  } else if (tab === 'service') {
    void masterStore.refreshOnly(['serviceReports'], true)
  }
})

// Sparepart request tidak menyimpan customer_id langsung — ditelusuri
// lewat service_report_id → service report → customer_id.
function sparepartCustomerId(row: any): any {
  const sr = (row as any)?.service_report || findServiceReport(row?.service_report_id as any)
  return sr?.customer_id
}

// ── Sparepart Requests (Procurement) ───────────────────────────────────────
const sprColumns: TableColumn[] = [
  { key: 'request_no', label: 'Request No' },
  { key: 'service_report_id', label: 'Service No' },
  { key: 'technician_id', label: 'Requested By' },
  { key: 'product_id', label: 'Sparepart' },
  { key: 'qty', label: 'Qty' },
  { key: 'status', label: 'Status' },
  { key: 'created_at', label: 'Date' },
]

const creatingId = ref<string | number | null>(null)

function getProduct(row: any) {
  if (row?.item_name) return row.item_name
  const id = row?.product_id ?? row
  return (
    (row as any)?.product?.name ||
    findProduct(id as any)?.name ||
    row?.item_name ||
    '-'
  )
}

function getSR(row: any) {
  const id = row?.service_report_id ?? row
  const sr = (row as any)?.service_report || findServiceReport(id as any)
  return sr ? formatReportNo(sr) : '-'
}

function formatReportNo(row: any): string {
  let no = row?.report_no || (row as any)?.service_report_no || '-'
  if (row?.service_type === 'maintenance' && no.startsWith('CPR-')) {
    no = no.replace('CPR-', 'MT-')
  }
  return no
}

function sprTechName(row: any): string {
  const direct =
    row?.technician ||
    (row?.technician_id ? findTechnician(row.technician_id as any) : null)
  const name = (t: any) => t?.user?.name || t?.user?.username || t?.name || ''
  if (name(direct)) return name(direct)
  const srTechId = row?.service_report?.technician_id
  const srTech =
    row?.service_report?.technician ||
    (srTechId ? findTechnician(srTechId as any) : null)
  return name(srTech) || '-'
}

// Detail pengajuan sparepart: alasan/notes dari teknisi perlu bisa dilihat CS/Accounting.
const showSprDetail = ref(false)
const sprDetailItem = ref<any>(null)
const isLoadingSprDetail = ref(false)

async function openSprDetail(row: any) {
  sprDetailItem.value = row
  showSprDetail.value = true
  isLoadingSprDetail.value = true
  try {
    const res: any = await api.get(`/service-spareparts/${row.id}`)
    sprDetailItem.value = res.data?.data ?? res.data ?? row
  } catch (err) {
    // Tetap pakai data dari daftar jika detail gagal dimuat.
  } finally {
    isLoadingSprDetail.value = false
  }
}

function sprReason(row: any): string {
  return String(
    row?.notes ||
      row?.reason ||
      row?.description ||
      row?.service_report?.remarks ||
      '',
  ).trim() || 'Tidak ada alasan yang dicatat teknisi.'
}

// Create PO modal: CS must fill reason + installation date before PO is created.
// Create PO modal (Material Requisition Form): CS/Admin Sales
const showCreatePOModal = ref(false)
const poTarget = ref<SparepartRequest | null>(null)
interface MRFItem {
  source_type: 'database' | 'manual'
  product_id?: string | number | null
  item_name: string
  qty: number
  uom: string
  unit_price: number
  purpose: string
}

interface MRFStoreGroup {
  store_name: string
  virtual_account: string
  items: MRFItem[]
}

const poForm = reactive({
  editing_po_id: null as string | null,
  request_form_no: '',
  order_date: new Date().toISOString().slice(0, 10),
  installation_date: '',
  priority: 'Normal',
  department: 'Technical / Service',
  requester_name: '',
  stores: [] as MRFStoreGroup[],
  reason: '',
  warehouse_status: 'Pengadaan Baru',
  special_notes: '',
})

const availableProducts = computed(() => {
  const prods = (products?.value || products || []) as any[]
  return [...prods].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
})

const totalAllItems = computed(() => {
  return (poForm.stores || []).reduce((sum, storeGroup) => {
    return sum + (storeGroup.items || []).reduce((iSum, it) => {
      return iSum + (Number(it.qty) || 0) * (Number(it.unit_price) || 0)
    }, 0)
  }, 0)
})

function addStoreGroup() {
  const defaultPurpose = poForm.stores[0]?.items[0]?.purpose || ''
  poForm.stores.push({
    store_name: '',
    virtual_account: '',
    items: [
      {
        source_type: 'database',
        product_id: null,
        item_name: '',
        qty: 1,
        uom: 'Pcs',
        unit_price: 0,
        purpose: defaultPurpose
      }
    ]
  })
}

function removeStoreGroup(sIdx: number) {
  if (poForm.stores.length > 1) {
    poForm.stores.splice(sIdx, 1)
  }
}

function addItemToStore(sIdx: number) {
  const storeGroup = poForm.stores[sIdx]
  if (!storeGroup) return
  const defaultPurpose = storeGroup.items[0]?.purpose || poForm.stores[0]?.items[0]?.purpose || ''
  storeGroup.items.push({
    source_type: 'database',
    product_id: null,
    item_name: '',
    qty: 1,
    uom: 'Pcs',
    unit_price: 0,
    purpose: defaultPurpose
  })
}

function removeItemFromStore(sIdx: number, iIdx: number) {
  const storeGroup = poForm.stores[sIdx]
  if (storeGroup && storeGroup.items.length > 1) {
    storeGroup.items.splice(iIdx, 1)
  }
}

function onSourceTypeChange(item: MRFItem, type: 'database' | 'manual') {
  item.source_type = type
  if (type === 'manual') {
    item.product_id = null
  }
}

function onProductSelect(item: MRFItem, productId: any) {
  item.product_id = productId || null
  if (!productId) return
  const prods = (products?.value || products || []) as any[]
  const prod = prods.find((p: any) => String(p.id) === String(productId))
  if (prod) {
    item.item_name = prod.name || ''
    item.unit_price = Number(prod.price) || 0
    item.uom = prod.uom?.name || (prod as any).unit || 'Pcs'
  }
}

function openCreatePOModal(request: any) {
  poTarget.value = request
  const req = request as any
  const store = useMasterStore()
  const sr = (store.serviceReports.value as any[]).find((s: any) => String(s.id) === String(req.service_report_id))
    || req.service_report
  const prod = req.product || findProduct(req.product_id)
  const cust = sr?.customer_id ? findCustomer(sr.customer_id) : (sr?.customer || null)
  const unit = sr?.unit_id ? findUnit(sr.unit_id) : (sr?.unit || null)
  const tech = sprTechName(req)

  poForm.request_form_no = ''
  poForm.order_date = new Date().toISOString().slice(0, 10)
  poForm.installation_date = new Date().toISOString().slice(0, 10)
  poForm.priority = 'Normal'
  poForm.department = 'Technical / Service'
  poForm.requester_name = tech !== '-' ? tech : 'tech'

  const purposeParts: string[] = []
  if (unit) {
    const sn = unit.serial_no || (unit as any).serial_number || ''
    purposeParts.push(`${formatUnitDisplayName(unit)}${sn ? ` (SN: ${sn})` : ''}`)
  }
  if (cust?.company_name || cust?.name) {
    purposeParts.push(cust.company_name || cust.name)
  }
  if (sr?.report_no || (sr as any)?.service_report_no) {
    purposeParts.push(`SR: ${sr.report_no || (sr as any).service_report_no}`)
  }
  const defaultPurpose = purposeParts.join(' - ') || 'Penggantian sparepart unit'

  const hasDbProd = !!(req.product_id && prod)
  const initialSource: 'database' | 'manual' = hasDbProd ? 'database' : (req.item_name && req.item_name !== '-' ? 'manual' : 'database')
  const initialName = req.item_name && req.item_name !== '-' ? req.item_name : (prod?.name || '')

  poForm.stores = [
    {
      store_name: '',
      virtual_account: '',
      items: [
        {
          source_type: initialSource,
          product_id: req.product_id || (prod ? prod.id : null),
          item_name: initialName,
          qty: req.qty || 1,
          uom: req.uom || (prod as any)?.uom?.name || 'Pcs',
          unit_price: req.unit_price || prod?.price || 0,
          purpose: defaultPurpose
        }
      ]
    }
  ]

  poForm.reason = req.reason || sr?.remarks || 'Penggantian sparepart sesuai rekomendasi teknisi'
  poForm.warehouse_status = 'Pengadaan Baru'
  poForm.special_notes = ''

  showCreatePOModal.value = true
}

async function openEditPOModal(request: any) {
  poTarget.value = request
  const req = request as any
  const store = useMasterStore()
  let pos = (store.purchaseOrders.value as any[]) || []
  if (!pos || pos.length === 0) {
    try {
      await store.refreshOnly(['purchaseOrders'], false)
      pos = (store.purchaseOrders.value as any[]) || []
    } catch (_) {}
  }
  const po = pos.find((p: any) =>
    (p.sparepart_request_id && String(p.sparepart_request_id) === String(req.id)) ||
    (p.service_report_id && req.service_report_id && String(p.service_report_id) === String(req.service_report_id))
  )

  const sr = (store.serviceReports.value as any[]).find((s: any) => String(s.id) === String(req.service_report_id))
    || req.service_report
  const prod = req.product || findProduct(req.product_id)
  const cust = sr?.customer_id ? findCustomer(sr.customer_id) : (sr?.customer || null)
  const unit = sr?.unit_id ? findUnit(sr.unit_id) : (sr?.unit || null)
  const tech = sprTechName(req)

  poForm.editing_po_id = po?.id || null
  poForm.request_form_no = po?.po_no || po?.request_form_no || ''
  poForm.order_date = po?.order_date ? String(po.order_date).slice(0, 10) : new Date().toISOString().slice(0, 10)
  poForm.installation_date = po?.installation_date ? String(po.installation_date).slice(0, 10) : new Date().toISOString().slice(0, 10)
  poForm.priority = po?.priority || 'Normal'
  poForm.department = po?.department || 'Technical / Service'
  poForm.requester_name = tech !== '-' ? tech : 'Teknisi'
  poForm.reason = po?.reason || req.reason || sr?.remarks || 'Penggantian sparepart mesin'
  poForm.warehouse_status = po?.warehouse_status || 'Pengadaan Baru'
  poForm.special_notes = po?.special_notes || ''

  const defaultPurposeParts: string[] = []
  if (unit) {
    const sn = unit.serial_no || (unit as any).serial_number || ''
    defaultPurposeParts.push(`${formatUnitDisplayName(unit)}${sn ? ` (SN: ${sn})` : ''}`)
  }
  if (cust?.company_name || cust?.name) {
    defaultPurposeParts.push(cust.company_name || cust.name)
  }
  if (sr?.report_no || (sr as any)?.service_report_no) {
    defaultPurposeParts.push(`SR: ${sr.report_no || (sr as any).service_report_no}`)
  }
  const defaultPurpose = defaultPurposeParts.join(' - ') || 'Penggantian sparepart unit'

  // Prepopulate stores from existing PO items if available
  const existingItems = po?.purchase_order_items || []
  if (existingItems.length > 0) {
    const storeMap = new Map<string, any>()
    for (const it of existingItems) {
      const sKey = (it.store_name || po?.store_name || '') + '___' + (it.virtual_account || po?.virtual_account || '')
      if (!storeMap.has(sKey)) {
        storeMap.set(sKey, {
          store_name: it.store_name || po?.store_name || '',
          virtual_account: it.virtual_account || po?.virtual_account || '',
          items: []
        })
      }
      storeMap.get(sKey).items.push({
        source_type: it.product_id ? 'database' : 'manual',
        product_id: it.product_id || null,
        item_name: it.item_name || '',
        qty: it.qty || 1,
        uom: it.uom || 'Pcs',
        unit_price: it.unit_price || 0,
        purpose: it.purpose || defaultPurpose
      })
    }
    poForm.stores = Array.from(storeMap.values())
  } else {
    poForm.stores = [
      {
        store_name: po?.store_name || '',
        virtual_account: po?.virtual_account || '',
        items: [
          {
            source_type: req.product_id && prod ? 'database' : (req.item_name && req.item_name !== '-' ? 'manual' : 'database'),
            product_id: req.product_id || (prod ? prod.id : null),
            item_name: req.item_name && req.item_name !== '-' ? req.item_name : (prod?.name || ''),
            qty: req.qty || 1,
            uom: req.uom || (prod as any)?.uom?.name || 'Pcs',
            unit_price: req.unit_price || prod?.price || 0,
            purpose: defaultPurpose
          }
        ]
      }
    ]
  }

  showCreatePOModal.value = true
}

function closeCreatePOModal() {
  if (creatingId.value !== null) return
  showCreatePOModal.value = false
  poTarget.value = null
  poForm.editing_po_id = null
}

async function handleCreatePO() {
  const request = poTarget.value as any
  if (!request || creatingId.value !== null) return
  if (!poForm.installation_date) {
    poForm.installation_date = poForm.order_date || new Date().toISOString().slice(0, 10)
  }
  let reason = poForm.reason.trim()
  if (!reason) {
    const firstItemName = poForm.stores[0]?.items[0]?.item_name || 'unit'
    reason = 'Penggantian sparepart ' + firstItemName
    poForm.reason = reason
  }
  creatingId.value = request.id
  try {
    const store = useMasterStore()
    const sr = (store.serviceReports.value as any[]).find((s: any) => String(s.id) === String(request.service_report_id))
      || request.service_report
    const customerId = sr?.customer_id || null
    const unitId = sr?.unit_id || null
    const serviceReportId = request.service_report_id || sr?.id || null

    const purchaseOrderItems: any[] = []
    const storeNamesSet = new Set<string>()
    const vaSet = new Set<string>()

    for (const sg of poForm.stores) {
      const sName = (sg.store_name || '').trim()
      const sVa = (sg.virtual_account || '').trim()
      if (sName) storeNamesSet.add(sName)
      if (sVa) vaSet.add(sVa)

      for (const it of sg.items) {
        const qty = Number(it.qty) || 1
        const unitPrice = Number(it.unit_price) || 0
        purchaseOrderItems.push({
          item_name: it.item_name || 'Sparepart',
          product_id: it.product_id || undefined,
          qty,
          uom: it.uom || 'Pcs',
          unit_price: unitPrice,
          total_price: qty * unitPrice,
          purpose: it.purpose || undefined,
          store_name: sName || undefined,
          virtual_account: sVa || undefined,
        })
      }
    }

    const joinedStoreNames = Array.from(storeNamesSet).join(', ')
    const joinedVAs = Array.from(vaSet).join(', ')

    const payload = {
      po_no: poForm.request_form_no || undefined,
      request_form_no: poForm.request_form_no || undefined,
      sparepart_request_id: request.id,
      service_report_id: serviceReportId,
      customer_id: customerId,
      unit_id: unitId,
      order_date: poForm.order_date ? `${poForm.order_date}T00:00:00+07:00` : new Date().toISOString(),
      status: 'draft',
      reason,
      installation_date: `${poForm.installation_date}T00:00:00+07:00`,
      priority: poForm.priority,
      department: poForm.department,
      warehouse_status: poForm.warehouse_status,
      special_notes: poForm.special_notes,
      store_name: joinedStoreNames || undefined,
      virtual_account: joinedVAs || undefined,
      purchase_order_items: purchaseOrderItems,
    }

    if (poForm.editing_po_id) {
      await resources.update('purchaseOrders', poForm.editing_po_id, payload)
      toast.success(`Request form updated for ${request.request_no}`)
    } else {
      await resources.create('purchaseOrders', payload)
      toast.success(`Request form created for ${request.request_no}`)
    }

    await store.refreshInBackground()
    showCreatePOModal.value = false
    poTarget.value = null
    poForm.editing_po_id = null
    router.push('/accounting/purchase-orders')
  } catch (err) {
    toast.error(toast.fromError(err, 'Failed to save request form'))
  } finally {
    creatingId.value = null
  }
}

async function printSparepartRequestForm(row: any) {
  const store = useMasterStore()
  let pos = (store.purchaseOrders.value as any[]) || []
  if (!pos || pos.length === 0) {
    try {
      await store.refreshOnly(['purchaseOrders'], false)
      pos = (store.purchaseOrders.value as any[]) || []
    } catch (_) {}
  }
  let po = pos.find((p: any) =>
    (p.sparepart_request_id && String(p.sparepart_request_id) === String(row.id)) ||
    (p.service_report_id && row.service_report_id && String(p.service_report_id) === String(row.service_report_id))
  )

  if (!po) {
    const sr = (store.serviceReports.value as any[]).find(
      (s: any) => String(s.id) === String(row.service_report_id)
    ) || row.service_report
    const prod = row.product || findProduct(row.product_id)
    const unitPrice = row.unit_price || prod?.price || 0
    const qty = row.qty || 1
    const tech = sprTechName(row)

    po = {
      id: row.id,
      po_no: `MRF-${row.request_no || Date.now().toString().slice(-6)}`,
      sparepart_request_id: row.id,
      sparepart_request: row,
      technician_id: row.technician_id,
      technician: row.technician || (row.technician_id ? findTechnician(row.technician_id) : null),
      requester_name: tech !== '-' ? tech : 'Teknisi',
      service_report_id: row.service_report_id,
      service_report: sr,
      customer_id: sr?.customer_id,
      customer: sr?.customer || (sr?.customer_id ? findCustomer(sr.customer_id) : null),
      unit_id: sr?.unit_id,
      unit: sr?.unit || (sr?.unit_id ? findUnit(sr.unit_id) : null),
      order_date: row.created_at || new Date().toISOString(),
      installation_date: row.installation_date || row.created_at,
      status: row.status === 'pending' ? 'draft' : 'approved',
      reason: row.reason || sr?.remarks || 'Penggantian sparepart mesin',
      priority: 'Normal',
      department: 'Technical / Service',
      purchase_order_items: [
        {
          item_name: row.item_name || prod?.name || 'Sparepart',
          product_id: row.product_id,
          qty,
          uom: 'Pcs',
          unit_price: unitPrice,
          total_price: qty * unitPrice,
          purpose: `Unit ${sr?.unit?.model || ''} - ${sr?.customer?.name || ''}`
        }
      ]
    }
  }

  await printPurchaseOrder(po, currentUser.value)
}
// ───────────────────────────────────────────────────────────────────────────

const doColumns: TableColumn[] = [
  { key: 'do_number', label: 'DO No.' },
  { key: 'customer_id', label: 'Customer' },
  { key: 'do_type', label: 'Type' },
  { key: 'technician_id', label: 'Technician' },
  { key: 'delivery_date', label: 'Delivery Date' },
  { key: 'status', label: 'Status' },
]

const deliveryHistories = computed(() =>
  (deliveryOrders.value as any[]).filter(
    (d: any) =>
      String(d.do_type || '').toLowerCase() !== 'inbound' &&
      matchesCustomer(d.customer_id) &&
      (!doTypeFilter.value || (String(d.do_type || 'rental').toLowerCase() === doTypeFilter.value)) &&
      (!statusFilter.value || String(d.status || '').toLowerCase() === statusFilter.value),
  ),
)

// Penjualan hasil survey yang cocok -> instalasi pertama (tanpa DO).
const firstInstallationColumns: TableColumn[] = [
  { key: 'sale_no', label: 'No. Penjualan', width: '140px' },
  { key: 'customer_id', label: 'Customer', width: '220px' },
  { key: 'sale_date', label: 'Tanggal', width: '120px' },
  { key: 'items', label: 'Unit / Produk', width: '260px' },
  { key: 'warranty', label: 'Garansi', width: '110px' },
  { key: 'status', label: 'Status', width: '110px' },
]

const firstInstallationSales = computed(() =>
  (sales.value as any[]).filter(
    (s: any) =>
      (s.sale_items || []).some((it: any) => it.is_first_installation) &&
      matchesCustomer(s.customer_id),
  ),
)

const showFirstInstallationDetail = ref(false)
const firstInstallationDetailItem = ref<any>(null)

async function openFirstInstallationTab() {
  activeTab.value = 'first_installation'
  if (isLoadingFirstInstallations.value) return

  isLoadingFirstInstallations.value = true
  try {
    await masterStore.refreshOnly(['sales', 'warranties'], true)
  } finally {
    isLoadingFirstInstallations.value = false
  }
}

function openFirstInstallationDetail(sale: any) {
  firstInstallationDetailItem.value = sale
  showFirstInstallationDetail.value = true
}

function firstInstallationItems(sale: any): any[] {
  return (sale?.sale_items || []).filter((it: any) => it.is_first_installation)
}

function firstInstallationWarrantyRecords(sale: any): any[] {
  const saleWarranties = Array.isArray(sale?.warranties) ? sale.warranties : []
  if (saleWarranties.length > 0) return saleWarranties
  return (warranties.value as any[]).filter(
    (w: any) => String(w.sale_id || w.sale?.id || '') === String(sale?.id || ''),
  )
}

function firstInstallationItemLabel(item: any): string {
  if (item?.unit_id) {
    const u = findUnit(item.unit_id)
    return u ? formatUnitDisplayName(u) : item.model || 'Unit'
  }
  if (item?.product_id) {
    const p = findProduct(item.product_id)
    return p ? formatProductDisplayName(p) : 'Produk / Consumable'
  }
  return item?.model || item?.description || 'Item'
}

function doTypeLabel(type: string | undefined): string {
  switch (String(type || '').toLowerCase()) {
    case 'inbound': return 'Sparepart'
    case 'sale': return 'Sales'
    case 'service': return 'Service'
    case 'replacement': return 'Replacement'
    case 'return': return 'Return'
    default: return 'Rental'
  }
}

function printDO(item: any) {
  printDeliveryServiceHistory(item)
}

function isDeliveryActionReady(row: any): boolean {
  return ['completed', 'delivered'].includes(
    String(row?.status || '').trim().toLowerCase(),
  )
}

// ── SR Detail Modal ─────────────────────────────────────────────────────────
const showSrDetail = ref(false)
const srDetailItem = ref<any>(null)
const isLoadingDetail = ref(false)
const srPhotoZoom = ref<string | null>(null)

const showDoDetail = ref(false)
const doDetailItem = ref<any>(null)
const isLoadingDoDetail = ref(false)
const doDetailTab = ref<'info' | 'items' | 'signatures'>('info')

function getDoItemName(item: any): string {
  return formatDeliveryOrderItemLabel(item, { findProduct, findUnit, findBrand, findUnitType })
}

async function openDoDetail(row: any, tab: 'info' | 'items' | 'signatures' = 'info') {
  doDetailItem.value = row
  doDetailTab.value = tab
  showDoDetail.value = true
  isLoadingDoDetail.value = true
  try {
    const res: any = await api.get(`/delivery-orders/${row.id}`)
    doDetailItem.value = res.data?.data ?? res.data ?? row
  } catch (err) {
    // Keep row as fallback
  } finally {
    isLoadingDoDetail.value = false
  }
}

async function openSrDetail(row: any) {
  // Show modal immediately with list data so it's never empty
  srDetailItem.value = row
  showSrDetail.value = true
  isLoadingDetail.value = true
  try {
    const res: any = await api.get(`/service-reports/${row.id}`)
    // Support both { data: { data: ... } } and { data: ... } response shapes
    srDetailItem.value = res.data?.data ?? res.data ?? row
  } catch (err) {
    // Keep row as fallback; already set above
    toast.error('Failed to load full detail')
  } finally {
    isLoadingDetail.value = false
  }
}

function getSrUnitName(item: any): string {
  const u = item.unit || (item.unit_id ? findUnit(item.unit_id as any) : null)
  if (u) {
    const sn = u.serial_no || (u as any).serial_number || ''
    return `${formatUnitDisplayName(u)}${sn ? ` (SN: ${sn})` : ''}`
  }
  return '-'
}

function findJobOrderForDO(doId: string | number): any {
  if (!doId) return null
  return (jobOrders.value || []).find((j: any) =>
    String(j.delivery_order_id || j.delivery_order?.id || '') === String(doId)
  ) || null
}

function getDoLeadTechId(d: any): string | number | null {
  if (!d) return null
  const jo = findJobOrderForDO(d.id)
  return jo?.technician_id || d.technician_id || null
}

function getDoMemberTechNames(d: any): string[] {
  if (!d) return []
  const jo = findJobOrderForDO(d.id)
  if (!jo) return []
  return getJobMemberTechIds(jo).map((id: string) => technicianName(id)).filter(Boolean)
}

function findJobOrderForSR(srId: string | number): any {
  if (!srId) return null
  return (jobOrders.value || []).find((j: any) =>
    String(j.service_report_id || j.service_report?.id || '') === String(srId) ||
    String(j.id || '') === String(srId)
  ) || null
}

function getSrLeadTechId(r: any): string | number | null {
  if (!r) return null
  const jo = findJobOrderForSR(r.id) || findJobOrderForSR(r.job_order_id)
  return jo?.technician_id || r.technician_id || null
}

function getSrMemberTechNames(r: any): string[] {
  if (!r) return []
  const jo = findJobOrderForSR(r.id) || findJobOrderForSR(r.job_order_id)
  if (!jo) return []
  return getJobMemberTechIds(jo).map((id: string) => technicianName(id)).filter(Boolean)
}

const columns: TableColumn[] = [
  { key: 'report_no', label: 'Report No.' },
  { key: 'customer_id', label: 'Customer' },
  { key: 'unit_id', label: 'Unit / Machine' },
  { key: 'service_type', label: 'Service Type' },
  { key: 'technician_id', label: 'Technician' },
  { key: 'service_date', label: 'Visit Date' },
  { key: 'status', label: 'Status' },
]

function isRunningTransaction(item: any): boolean {
  if (!item) return false
  return Boolean(
    item.is_running_transaction ||
    String(item.remarks || '').toLowerCase().includes('transaksi sudah berjalan')
  )
}

// Service reports tampil seluruhnya dan dapat difilter berdasarkan customer, tipe layanan, serta status.
const serviceOnlyReports = computed(() =>
  data.value.filter(
    (item: any) =>
      matchesCustomer(item.customer_id) &&
      (!serviceTypeFilter.value || String(item.service_type || '').toLowerCase() === serviceTypeFilter.value) &&
      (!statusFilter.value || String(item.status || '').toLowerCase() === statusFilter.value),
  ),
)

// Sparepart Requests difilter customer via service report induknya.
const filteredSparepartRequests = computed(() =>
  (sparepartRequests.value as any[]).filter(
    (row: any) =>
      matchesCustomer(sparepartCustomerId(row)) &&
      (!statusFilter.value || String(row.status || '').toLowerCase() === statusFilter.value),
  ),
)

const showModal = ref(false)
const showConfirm = ref(false)
const editingItem = ref<ServiceReport | null>(null)
const deletingItem = ref<ServiceReport | null>(null)
const form = reactive({
  report_no: '',
  service_type: 'corrective',
  customer_id: null as string | null,
  customer_category: 'Corporate',
  unit_id: null as string | null,
  technician_id: null as string | null,
  project_name: '',
  reading_period: '',
  service_date: '',
  time_in: '',
  time_out: '',
  machine_problem: '',
  repair_action: '',
  remarks: '',
  is_tested: false,
  is_completed: false,
  customer_signature: '',
  technician_signature: '',
  status: 'open',
  next_sparepart: '',
  spareparts: [] as any[],
  meter_reading_before: 0,
  meter_reading_after: 0
})

const defaultForm = { ...form }

// Auto-fill project name from contract item placement_location, customer name, or delivery format
function computeProjectName() {
  if (editingItem.value) return

  const isDelivery = String(form.service_type || '').toLowerCase() === 'delivery'

  if (isDelivery) {
    let unitName = ''
    if (form.unit_id) {
      const u: any = findUnit(form.unit_id)
      if (u) {
        const brandName = u.brand?.name || u.brand || ''
        unitName = [brandName, u.model || u.name].filter(Boolean).join(' ') || u.model || ''
      }
    }
    if (!unitName) unitName = 'Unit'

    let address = ''
    if (form.unit_id) {
      const ci = (contractItems.value as any[]).find(
        (c: any) => String(c.unit_id) === String(form.unit_id)
      )
      if (ci?.placement_location) {
        address = ci.placement_location
      }
    }
    if (!address && form.customer_id) {
      const c = findCustomer(form.customer_id as any)
      if (c) {
        address = (c as any).address || (c as any).installation_address || ''
      }
    }

    form.project_name = address ? `Pengantaran ${unitName} ke ${address}` : `Pengantaran ${unitName}`
    return
  }

  if (form.unit_id) {
    // Find contract item linked to this unit
    const ci = (contractItems.value as any[]).find(
      (c: any) => String(c.unit_id) === String(form.unit_id)
    )
    if (ci?.placement_location) {
      form.project_name = ci.placement_location
      return
    }
  }

  // Fallback: use customer name if no contract placement found
  if (form.customer_id) {
    const c = findCustomer(form.customer_id as any)
    if (c) {
      form.project_name = (c as any).company_name || (c as any).name || ''
      return
    }
  }
}

watch(
  () => [form.service_type, form.unit_id, form.customer_id] as const,
  () => {
    computeProjectName()
  }
)

const selectedTransactionCustomerType = computed(() => {
  if (!form.customer_id) return ''
  if (form.service_type === 'delivery') return 'Delivery'
  if (form.unit_id) {
    const ci = (useMasterStore().contractItems.value as any[] || []).find(
      (c: any) => String(c.unit_id) === String(form.unit_id) && String(c.customer_id) === String(form.customer_id)
    )
    if (ci) return 'Rental'
    const sale = (useMasterStore().sales.value as any[] || []).find(
      (s: any) => String(s.customer_id) === String(form.customer_id) &&
        (s.sale_items || []).some((si: any) => String(si.unit_id) === String(form.unit_id))
    )
    if (sale) return 'Sales'
  }
  return 'Service'
})

const isUpdatingDetailServiceType = ref(false)

async function handleDetailTriggerServiceType(nextType: 'preventif' | 'korektif' | 'troubleshooting' | 'installation') {
  if (!srDetailItem.value?.id || isUpdatingDetailServiceType.value) return
  const prev = srDetailItem.value.service_type
  srDetailItem.value.service_type = nextType
  isUpdatingDetailServiceType.value = true
  try {
    await api.patch(`/service-reports/${srDetailItem.value.id}`, { service_type: nextType })
    toast.success(`Service type diubah menjadi ${nextType}`)
    void masterStore.refreshInBackground()
  } catch (err: any) {
    srDetailItem.value.service_type = prev
    toast.error(err?.message || 'Gagal mengubah service type')
  } finally {
    isUpdatingDetailServiceType.value = false
  }
}

function isDetailExternalRequest(item: any): boolean {
  const jo = (masterStore.jobOrders.value || []).find(
    (j: any) => String(j.id) === String(item?.job_order_id) || String(j.service_report_id) === String(item?.id)
  )
  const sr = item?.job_order?.service_request || jo?.service_request
  return Boolean(item?.is_external || sr?.is_external || String(sr?.request_no || '').toUpperCase().startsWith('REQ-EXT'))
}

function openAdd() {
  editingItem.value = null
  Object.assign(form, { ...defaultForm, report_no: `SR-${Date.now().toString().slice(-6)}` })
  showModal.value = true
}

watch(() => [form.customer_id, form.unit_id, form.service_type], ([newId], [oldId]) => {
  if (!newId) return
  if (!editingItem.value || (oldId && newId !== oldId)) {
    form.customer_category = selectedTransactionCustomerType.value || 'Service'
  }
})

function openEdit(item: any) {
  editingItem.value = item
  Object.assign(form, {
    report_no: item.report_no,
    service_type: item.service_type,
    customer_id: item.customer_id,
    customer_category: item.customer_category || (findCustomer(item.customer_id as any) as any)?.category || 'Corporate',
    unit_id: item.unit_id,
    technician_id: item.technician_id,
    project_name: item.project_name,
    reading_period: item.reading_period ? item.reading_period.slice(0,10) : '',
    service_date: item.service_date ? item.service_date.slice(0,10) : '',
    time_in: item.time_in,
    time_out: item.time_out,
    machine_problem: item.machine_problem,
    repair_action: item.repair_action,
    remarks: item.remarks,
    is_tested: item.is_tested,
    is_completed: item.is_completed,
    customer_signature: item.customer_signature || '',
    technician_signature: item.technician_signature || '',
    status: item.status,
    next_sparepart: item.next_sparepart || '',
    spareparts: item.spareparts ? JSON.parse(JSON.stringify(item.spareparts)) : [],
    meter_reading_before: item.meter_reading_before || 0,
    meter_reading_after: item.meter_reading_after || 0
  })
  showModal.value = true
}

function handleSubmit() {
  if (!form.report_no.trim()) return
  
  const finalForm = { ...form, service_report_no: form.report_no }
  
  if (editingItem.value) {
    const idx = data.value.findIndex(d => d.id === editingItem.value!.id)
    if (idx >= 0) data.value[idx] = { ...data.value[idx]!, ...finalForm, updated_at: new Date().toISOString() }
  } else {
    const newId = Date.now()
    data.value.push({ id: newId, ...finalForm, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null })
    
    // Auto-generate Sparepart Requests for accounting/procurement
    if (form.spareparts && form.spareparts.length > 0) {
      form.spareparts.forEach((sp: any, i: number) => {
        if (sp.product_id && sp.qty > 0) {
          useMasterStore().sparepartRequests.value.push({
            id: Date.now() + i,
            request_no: `SPR-${new Date().getFullYear()}-${Math.floor(Math.random() * 10000)}`,
            service_report_id: newId,
            product_id: sp.product_id,
            qty: sp.qty,
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
        }
      })
    }
  }
  showModal.value = false
}

function openDelete(item: ServiceReport) { deletingItem.value = item; showConfirm.value = true }
async function handleDelete() {
  if (deletingItem.value) {
    try {
      await resources.remove('serviceReports', String(deletingItem.value.id))
      await masterStore.refreshOnly(['serviceReports'], true)
      toast.success('Service report berhasil dihapus!')
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menghapus service report!')
    }
  }
  showConfirm.value = false
}

// ---- Delete Delivery History ----
const showConfirmDO = ref(false)
const deletingDO = ref<any>(null)
function openDeleteDO(item: any) { deletingDO.value = item; showConfirmDO.value = true }
async function handleDeleteDO() {
  if (deletingDO.value) {
    try {
      await resources.remove('deliveryOrders', String(deletingDO.value.id))
      await masterStore.refreshOnly(['deliveryOrders'], true)
      toast.success('Delivery history berhasil dihapus!')
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menghapus delivery history!')
    }
  }
  showConfirmDO.value = false
}

// ---- Delete Sparepart Request ----
const showConfirmSPR = ref(false)
const deletingSPR = ref<any>(null)
function openDeleteSPR(item: any) { deletingSPR.value = item; showConfirmSPR.value = true }
async function handleDeleteSPR() {
  if (deletingSPR.value) {
    try {
      await resources.remove('sparepartRequests', String(deletingSPR.value.id))
      await masterStore.refreshOnly(['sparepartRequests'], true)
      toast.success('Sparepart request berhasil dihapus!')
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menghapus sparepart request!')
    }
  }
  showConfirmSPR.value = false
}

function customerName(id: any): string {
  const c = findCustomer(id as any)
  return c ? c.company_name || c.name || '-' : '-'
}

function getServiceTypeLabel(row: any): string {
  const isFirstInstallation =
    /^first installation\b/i.test(String(row?.remarks || '')) ||
    /^first installation\b/i.test(String(row?.project_name || ''))
  return isFirstInstallation ? 'First Installation' : String(row?.service_type || '-')
}

function contractNo(id: any): string {
  const ci = findContractItem(id)
  return ci ? ci.contract_no : '-'
}

function technicianName(id: any): string {
  const t: any = findTechnician(id)
  return t ? t.user?.name || t.name || '-' : '-'
}

import { printServiceReport, printMultipleServiceReports, printPhotoDokumentasi, type ReportType } from '@/utils/printReport'
import { isCopierReport } from '@/utils/copierReport'

const printModalOpen = ref(false)
const printType = ref<ReportType>('technical')
const printTarget = ref<any | null>(null)
const printMode = ref<'single' | 'batch'>('single')
const selectedPrintReportId = ref<string | number>('')

const reportSelectOptions = computed(() => {
  return serviceOnlyReports.value.map((r: any) => ({
    value: String(r.id),
    label: `${r.report_no || r.service_report_no || 'SR-' + r.id} — ${customerName(r.customer_id)} (${r.service_date ? new Date(r.service_date).toLocaleDateString('id-ID') : '-'})`
  }))
})

function onPrintReportChange(newId: string | number | null) {
  if (newId === null) return;
  selectedPrintReportId.value = String(newId)
  const found = serviceOnlyReports.value.find((r: any) => String(r.id) === String(newId))
  if (found) {
    printTarget.value = found
    if (isCopierReport(found)) {
      printType.value = 'copier'
    }
  }
}

function openPrintModal(item: any = null) {
  printMode.value = 'single'
  if (item) {
    printTarget.value = item
    selectedPrintReportId.value = String(item.id)
    if (isCopierReport(item)) {
      printType.value = 'copier'
    } else {
      printType.value = 'technical'
    }
  } else {
    // If opened from header button, default to single report on the first displayed item
    if (serviceOnlyReports.value.length > 0) {
      const firstReport = serviceOnlyReports.value[0]
      if (!firstReport) return
      printTarget.value = firstReport
      selectedPrintReportId.value = String(firstReport.id)
      if (isCopierReport(firstReport)) {
        printType.value = 'copier'
      } else {
        printType.value = 'technical'
      }
    } else {
      printTarget.value = null
      selectedPrintReportId.value = ''
      printType.value = 'technical'
    }
  }
  printModalOpen.value = true
}


const isPrintTargetCopier = computed(() => {
  if (printMode.value !== 'single') return true
  if (!printTarget.value) return false
  return isCopierReport(printTarget.value)
})
const visiblePrintTypeOptions = computed(() => {
  return printTypeOptions.filter(opt => opt.value !== 'copier' || isPrintTargetCopier.value)
})
watch([printMode, printTarget], () => {
  if (!visiblePrintTypeOptions.value.some(o => o.value === printType.value)) {
    printType.value = 'technical'
  }
})

function handleConfirmPrint() {
  if (printMode.value === 'single') {
    if (!printTarget.value) {
      toast.error('Silakan pilih laporan transaksi yang ingin dicetak.')
      return
    }
    printServiceReport(printTarget.value, printType.value)
  } else {
    printMultipleServiceReports(serviceOnlyReports.value, printType.value)
  }
  printModalOpen.value = false
}

function exportToExcel() {
  const rows = [['Report No.', 'Customer', 'Contract', 'Service Type', 'Technician', 'Visit Date', 'Status']]
  for (const item of serviceOnlyReports.value) {
    rows.push([
      item.report_no || item.service_report_no || '-',
      customerName(item.customer_id),
      contractNo(item.contract_item_id),
      item.service_type || '-',
      technicianName(item.technician_id),
      item.service_date ? new Date(item.service_date).toLocaleDateString('en-GB') : '-',
      item.status || '-'
    ])
  }
  const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
  const encodedUri = encodeURI(csvContent)
  const link = document.createElement('a')
  link.setAttribute('href', encodedUri)
  link.setAttribute('download', 'Data_Service_Reports.csv')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

function printTable() {
  openPrintModal(null)
}
</script>

<template>
  <div class="sr-page">
    <PageHeader title="Service Reports" s>
      <template #actions>
        <button v-if="activeTab === 'service'" class="btn btn-outline btn-icon-only" type="button" aria-label="Export Excel" title="Export Excel" @click="exportToExcel">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="16" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
        </button>
        <button v-if="activeTab === 'service'" class="btn btn-outline btn-icon-only" type="button" aria-label="Print / PDF" title="Print / PDF" @click="openPrintModal(null)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
        </button>
        <button v-if="activeTab === 'service' || activeTab === 'delivery'" class="btn btn-outline btn-icon-only" type="button" aria-label="Photo Dokumentasi" title="Photo Dokumentasi" @click="printPhotoDokumentasi(activeTab === 'service' ? serviceOnlyReports : deliveryHistories)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
        </button>
      </template>
    </PageHeader>
    <div class="filter-bar">
      <div class="filter-item">
        <label class="filter-label">Customer</label>
        <CustomSelect v-model="customerFilter" :options="customerFilterOptions" class="form-select filter-input" />
      </div>
      <div v-if="activeTab === 'service'" class="filter-item">
        <label class="filter-label">Service Type</label>
        <CustomSelect v-model="serviceTypeFilter" :options="serviceTypeFilterOptions" class="form-select filter-input" />
      </div>
      <div v-if="activeTab === 'delivery'" class="filter-item">
        <label class="filter-label">Type</label>
        <CustomSelect v-model="doTypeFilter" :options="doTypeFilterOptions" class="form-select filter-input" />
      </div>
      <div class="filter-item">
        <label class="filter-label">Status</label>
        <CustomSelect v-model="statusFilter" :options="statusFilterOptions" class="form-select filter-input" />
      </div>
      <button v-if="customerFilter || statusFilter || serviceTypeFilter || doTypeFilter" type="button" class="btn btn-outline btn-sm filter-reset-btn btn-icon-only" aria-label="Reset Filter" title="Reset Filter" @click="customerFilter = ''; statusFilter = ''; serviceTypeFilter = ''; doTypeFilter = ''">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>
      </button>
    </div>
    <div style="display: flex; gap: 8px; margin-bottom: 12px;">
      <button class="btn btn-sm" :class="activeTab === 'service' ? 'btn-primary' : 'btn-outline'" @click="activeTab = 'service'">
        Service Reports ({{ serviceOnlyReports.length }})
      </button>
      <button class="btn btn-sm" :class="activeTab === 'delivery' ? 'btn-primary' : 'btn-outline'" @click="activeTab = 'delivery'">
        Delivery History ({{ deliveryHistories.length }})
      </button>
      <button class="btn btn-sm" :class="activeTab === 'sparepart' ? 'btn-primary' : 'btn-outline'" @click="activeTab = 'sparepart'">
        Sparepart Requests ({{ filteredSparepartRequests.length }})
      </button>
      <button class="btn btn-sm" :class="activeTab === 'first_installation' ? 'btn-primary' : 'btn-outline'" @click="openFirstInstallationTab">
        First Installation ({{ isLoadingFirstInstallations ? 'Loading...' : firstInstallationSales.length }})
      </button>
    </div>
    <DataTable v-if="activeTab === 'service'" :columns="columns" :data="serviceOnlyReports" search-placeholder="Search service reports..." :initial-search="initialSearchQuery" @edit="openEdit" @delete="openDelete">
      <template #cell-report_no="{ value, row }">
        <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span class="sr-link" @click="openSrDetail(row)">{{ formatReportNo(row) }}</span>
          <span v-if="isRunningTransaction(row)" class="badge-running-tx">
            Transaksi sudah berjalan
          </span>
        </div>
      </template>
      <template #cell-customer_id="{ value }">{{ customerName(value as any) }}</template>
      <template #cell-unit_id="{ row }">
        <span style="font-weight: 500;">{{ getSrUnitName(row) }}</span>
      </template>
      <template #cell-contract_item_id="{ value }">{{ contractNo(value as any) }}</template>
      <template #cell-service_type="{ row }">
        <span style="text-transform: capitalize; font-weight: 500;">{{ getServiceTypeLabel(row) }}</span>
      </template>
      <template #cell-technician_id="{ value, row }">
        {{ row?.technician?.user?.name || row?.technician?.name || row?.technician_name || row?.technician_name_technical || technicianName(value) }}
      </template>
      <template #cell-service_date="{ value }">{{ value ? new Date(value).toLocaleDateString('en-GB') : '-' }}</template>
      <template #cell-status="{ value }">
        <span :class="value === 'open' || value === 'pending' ? 'badge badge-warning' : value === 'in_progress' ? 'badge badge-info' : value === 'completed' ? 'badge badge-success' : 'badge badge-neutral'">
          {{ value === 'open' ? 'Open' : value === 'in_progress' ? 'In Progress' : value === 'completed' ? 'Completed' : value === 'pending' ? 'Pending' : value === 'draft' ? 'Draft' : value || '-' }}
        </span>
      </template>
      <template #actions="{ row }">
        <button v-if="can('service_report:read')" class="action-btn" title="Quick Look Form" @click="$router.push(`/shared/service-reports/${row.id}`)" style="color: var(--color-primary); border-color: transparent;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
        </button>
        <button v-if="can('service_report:read')" class="action-btn" title="Print Report" @click="openPrintModal(row)" style="color: var(--color-primary); border-color: transparent;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
        </button>
        <button v-if="can('service_report:update')" class="action-btn action-btn--edit" title="Edit" @click="openEdit(row)">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"></path>
            <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"></path>
          </svg>
        </button>
        <button v-if="can('service_report:delete')" class="action-btn action-btn--delete" title="Delete" @click="openDelete(row)">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>
      </template>
    </DataTable>
    <DataTable v-if="activeTab === 'delivery'" :columns="doColumns" :data="deliveryHistories" search-placeholder="Search delivery history..." :initial-search="initialSearchQuery">
      <template #cell-do_number="{ value, row }">
        <span class="do-link" @click="openDoDetail(row)">{{ value }}</span>
      </template>
      <template #cell-customer_id="{ value }">{{ customerName(value as any) }}</template>
      <template #cell-do_type="{ value }">{{ doTypeLabel(value) }}</template>
      <template #cell-technician_id="{ value, row }">
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span>{{ technicianName(getDoLeadTechId(row) || value) }}</span>
          <span v-if="getDoMemberTechNames(row).length > 0" class="badge" style="background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; font-size: 9.5px; width: fit-content;">
            +{{ getDoMemberTechNames(row).length }} Anggota
          </span>
        </div>
      </template>
      <template #cell-delivery_date="{ value }">{{ value ? new Date(value).toLocaleDateString('en-GB') : '-' }}</template>
      <template #cell-status="{ value }">
        <span :class="['completed', 'delivered'].includes(String(value || '').toLowerCase()) ? 'badge badge-success' : value === 'in_transit' ? 'badge badge-info' : 'badge badge-neutral'">
          {{ String(value || '-').replace('_', ' ') }}
        </span>
      </template>
      <template #actions="{ row }">
        <button v-if="can('delivery_order:read') && isDeliveryActionReady(row)" class="action-btn" title="Print Delivery Order" @click="printDeliveryOrder(row)" style="color: var(--color-primary); border-color: transparent; margin-right: 4px;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
        </button>
        <button v-if="can('delivery_order:read') && isDeliveryActionReady(row)" class="action-btn" title="Print Service History" @click="printDO(row)" style="color: var(--color-info); border-color: transparent;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
            <polyline points="10 9 9 9 8 9"></polyline>
          </svg>
        </button>
        <button v-if="can('delivery_order:read') && isDeliveryActionReady(row)" class="action-btn" title="Lihat Foto Dokumentasi" aria-label="Lihat Foto Dokumentasi" @click="openDoDetail(row, 'items')" style="color: var(--color-success, #10b981); border-color: transparent; margin-left: 4px;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
          </svg>
        </button>
        <button v-if="can('delivery_order:delete')" class="action-btn action-btn--delete" title="Delete" @click="openDeleteDO(row)" style="width: 36px; height: 36px;">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
          </svg>
        </button>
      </template>
    </DataTable>
    <DataTable v-if="activeTab === 'sparepart'" :columns="sprColumns" :data="filteredSparepartRequests" search-placeholder="Search sparepart requests...">
      <template #cell-product_id="{ row }">{{ getProduct(row) }}</template>
      <template #cell-service_report_id="{ row }">{{ getSR(row) }}</template>
      <template #cell-technician_id="{ row }">{{ sprTechName(row) }}</template>
      <template #cell-status="{ value }">
        <span class="badge" :class="{
          'badge-warning': value === 'pending',
          'badge-success': value === 'po_created' || value === 'completed',
          'badge-danger': value === 'rejected'
        }">
          {{ value || 'pending' }}
        </span>
      </template>
      <template #cell-created_at="{ value }">
        {{ value ? new Date(value).toLocaleDateString('en-GB') : '-' }}
      </template>
      <template #cell-actions="{ row }">
        <div style="display: flex; align-items: center; gap: 8px;">
          <button
            v-if="can('service_sparepart:read')"
            class="action-btn"
            title="Detail Pengajuan (Alasan Teknisi)"
            @click="openSprDetail(row)"
            style="color: var(--color-info); border-color: transparent;"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </button>
          <button v-if="row.status === 'pending' && can('purchase_order:create')" class="action-btn btn-icon-only"
            :class="{ 'is-processing': creatingId === row.id }"
            :disabled="creatingId !== null"
            :aria-busy="creatingId === row.id"
            :aria-label="creatingId === row.id ? 'Processing' : 'Create PO'"
            :title="creatingId === row.id ? 'Processing' : 'Create PO'"
            @click="openCreatePOModal(row)"
            style="color: var(--color-primary); border-color: transparent;">
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><title>{{ creatingId === row.id ? 'Processing' : 'Create PO' }}</title><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>
          </button>
          <template v-else>
            <span class="text-muted text-sm">Processed</span>
            <button
              v-if="can('purchase_order:update') || can('purchase_order:create')"
              class="action-btn"
              title="Edit Request Form (Toko & VA)"
              @click="openEditPOModal(row)"
              style="color: var(--color-warning); border-color: transparent;"
            >
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
              </svg>
            </button>
            <button
              v-if="can('purchase_order:read')"
              class="action-btn"
              title="Print Request Form"
              @click="printSparepartRequestForm(row)"
              style="color: var(--color-primary); border-color: transparent;"
            >
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="6 9 6 2 18 2 18 9"></polyline>
                <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"></path>
                <rect x="6" y="14" width="12" height="8"></rect>
              </svg>
            </button>
          </template>
          <button
            v-if="can('sparepart_request:delete')"
            class="action-btn action-btn--delete"
            title="Delete"
            @click="openDeleteSPR(row)"
            style="width: 36px; height: 36px;"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
            </svg>
          </button>
        </div>
      </template>
    </DataTable>

    <DataTable v-if="activeTab === 'first_installation'" :columns="firstInstallationColumns" :data="firstInstallationSales" :loading="isLoadingFirstInstallations" search-placeholder="Search first installation...">
      <template #cell-sale_no="{ value, row }">
        <button type="button" class="do-link" @click="openFirstInstallationDetail(row)">{{ value }}</button>
      </template>
      <template #cell-customer_id="{ value }">{{ customerName(value as any) }}</template>
      <template #cell-sale_date="{ value, row }">
        {{ (value || row?.date) ? new Date(value || row.date).toLocaleDateString('en-GB') : '-' }}
      </template>
      <template #cell-items="{ row }">
        <div style="display: flex; flex-direction: column; gap: 2px;">
          <span v-for="(it, idx) in firstInstallationItems(row)" :key="idx">
            {{ firstInstallationItemLabel(it) }}
            <span class="badge badge-success" style="margin-left: 4px; font-size: 9.5px;">First Installation</span>
          </span>
        </div>
      </template>
      <template #cell-warranty="{ row }">
        <div v-if="row.has_warranty || firstInstallationWarrantyRecords(row).length > 0">
          <span class="badge badge-success">Aktif</span>
          <div
            v-for="w in firstInstallationWarrantyRecords(row)"
            :key="w.id || w.warranty_type"
            class="text-muted"
            style="font-size: 11px; margin-top: 3px;"
          >
            {{ w.warranty_type || 'Warranty' }}{{ w.end_date ? ` - ${String(w.end_date).substring(0, 10)}` : '' }}
          </div>
        </div>
        <span v-else class="badge badge-neutral">-</span>
      </template>
      <template #cell-status="{ value }">
        <span class="badge badge-info">{{ value || '-' }}</span>
      </template>
      <template #actions="{ row }">
        <button
          type="button"
          class="action-btn"
          title="Detail transaksi dan garansi"
          aria-label="Detail transaksi dan garansi"
          @click="openFirstInstallationDetail(row)"
        >
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
        </button>
      </template>
    </DataTable>
    <FormModal
      :open="showFirstInstallationDetail"
      :title="firstInstallationDetailItem ? `First Installation - ${firstInstallationDetailItem.sale_no || 'Detail Transaksi'}` : 'Detail First Installation'"
      max-width="680px"
      @close="showFirstInstallationDetail = false"
    >
      <template v-if="firstInstallationDetailItem">
        <div class="detail-grid">
          <div class="detail-field">
            <span>No. Penjualan</span>
            <strong>{{ firstInstallationDetailItem.sale_no || '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Customer</span>
            <strong>{{ customerName(firstInstallationDetailItem.customer_id) }}</strong>
          </div>
          <div class="detail-field">
            <span>Tanggal</span>
            <strong>
              {{
                (firstInstallationDetailItem.sale_date || firstInstallationDetailItem.date)
                  ? new Date(firstInstallationDetailItem.sale_date || firstInstallationDetailItem.date).toLocaleDateString('en-GB')
                  : '-'
              }}
            </strong>
          </div>
        </div>

        <div>
          <div class="form-section-title">Item First Installation</div>
          <ul v-if="firstInstallationItems(firstInstallationDetailItem).length" style="margin: 0; padding-left: 1.25rem;">
            <li v-for="(item, idx) in firstInstallationItems(firstInstallationDetailItem)" :key="item.id || idx">
              {{ firstInstallationItemLabel(item) }}
              <span v-if="item.description" class="text-muted"> - {{ item.description }}</span>
            </li>
          </ul>
          <p v-else class="text-muted">Tidak ada item First Installation.</p>
        </div>

        <div>
          <div class="form-section-title">Detail Garansi</div>
          <div v-if="firstInstallationWarrantyRecords(firstInstallationDetailItem).length" style="display: grid; gap: 10px;">
            <div
              v-for="w in firstInstallationWarrantyRecords(firstInstallationDetailItem)"
              :key="w.id || w.warranty_type"
              style="border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 12px;"
            >
              <div class="detail-grid">
                <div class="detail-field">
                  <span>Jenis Garansi</span>
                  <strong style="text-transform: capitalize;">{{ w.warranty_type || '-' }}</strong>
                </div>
                <div class="detail-field">
                  <span>Mulai</span>
                  <strong>{{ w.start_date ? String(w.start_date).substring(0, 10) : '-' }}</strong>
                </div>
                <div class="detail-field">
                  <span>Berakhir</span>
                  <strong>{{ w.end_date ? String(w.end_date).substring(0, 10) : '-' }}</strong>
                </div>
                <div class="detail-field">
                  <span>Status</span>
                  <strong style="text-transform: capitalize;">{{ w.status || '-' }}</strong>
                </div>
              </div>
              <div v-if="w.terms_conditions" class="detail-field" style="margin-top: 10px;">
                <span>Ketentuan</span>
                <strong style="white-space: pre-wrap;">{{ w.terms_conditions }}</strong>
              </div>
            </div>
          </div>
          <p v-else-if="firstInstallationDetailItem.has_warranty" class="text-muted">
            Garansi tercatat pada transaksi, tetapi rincian garansi belum tersedia.
          </p>
          <p v-else class="text-muted">Transaksi ini tidak memiliki garansi.</p>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="showFirstInstallationDetail = false">Tutup</button>
      </template>
    </FormModal>
    <!-- SR Detail Modal -->
    <FormModal :open="showSrDetail" :title="srDetailItem ? `Detail ${srDetailItem.report_no || srDetailItem.service_report_no}` : 'Detail Service Report'" max-width="640px" @close="showSrDetail = false">
      <div v-if="isLoadingDetail" class="text-center py-lg text-muted">
        Loading...
      </div>
      <template v-else-if="srDetailItem">
        <div class="detail-grid">
          <div class="detail-field">
            <span>Report No.</span>
            <strong>{{ srDetailItem.report_no || srDetailItem.service_report_no }}</strong>
          </div>
          <div class="detail-field">
            <span>Service Type</span>
            <strong>{{ srDetailItem.service_type || '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Customer</span>
            <strong>{{ customerName(srDetailItem.customer_id) }}</strong>
          </div>
          <div class="detail-field">
            <span>Kepala Teknisi (Lead)</span>
            <strong style="display: flex; align-items: center; gap: 6px;">
              {{ technicianName(getSrLeadTechId(srDetailItem)) || '-' }}
              <span v-if="getSrLeadTechId(srDetailItem)" class="badge" style="background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font-size: 10px; font-weight: 600;">
                Kepala
              </span>
            </strong>
          </div>
          <div class="detail-field">
            <span>Anggota Teknisi</span>
            <div v-if="getSrMemberTechNames(srDetailItem).length > 0" style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px;">
              <span v-for="name in getSrMemberTechNames(srDetailItem)" :key="name" class="badge" style="background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; font-size: 10px; font-weight: 600;">
                {{ name }}
              </span>
            </div>
            <strong v-else style="color: var(--color-text-muted); font-weight: normal;">-</strong>
          </div>
          <div class="detail-field">
            <span>Product / Unit</span>
            <strong>{{ getSrUnitName(srDetailItem) }}</strong>
          </div>
          <div class="detail-field">
            <span>Visit Date</span>
            <strong>{{ srDetailItem.service_date ? new Date(srDetailItem.service_date).toLocaleDateString('en-GB') : '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Status</span>
            <strong>
              <span class="badge" :class="srDetailItem.status === 'completed' ? 'badge-success' : srDetailItem.status === 'in_progress' ? 'badge-info' : 'badge-warning'">
                {{ String(srDetailItem.status === 'open' ? 'Open' : srDetailItem.status === 'in_progress' ? 'In Progress' : srDetailItem.status === 'completed' ? 'Completed' : srDetailItem.status || '-').replace('_', ' ') }}
              </span>
            </strong>
          </div>
          <div v-if="srDetailItem.delivery_address" class="detail-field detail-field--wide">
            <span>Installation Address</span>
            <strong>{{ srDetailItem.delivery_address }}</strong>
          </div>
          <div v-if="srDetailItem.machine_problem" class="detail-field detail-field--wide">
            <span>Machine Problem</span>
            <strong>{{ srDetailItem.machine_problem }}</strong>
          </div>
          <div v-if="srDetailItem.repair_action" class="detail-field detail-field--wide">
            <span>Repair Action</span>
            <strong>{{ srDetailItem.repair_action }}</strong>
          </div>
          <div v-if="srDetailItem.remarks" class="detail-field detail-field--wide">
            <label>Remark Teknisi (Pending)</label>
            <strong>{{ srDetailItem.remarks }}</strong>
          </div>
          <div v-if="isRunningTransaction(srDetailItem)" class="detail-field detail-field--wide">
            <span>Label Transaksi</span>
            <strong>
              <span class="badge-running-tx">Transaksi sudah berjalan</span>
            </strong>
          </div>
        </div>

        <div v-if="srDetailItem.service_type !== 'copier' && srDetailItem.service_type !== 'delivery'" class="mt-md" style="margin-top: 14px;">
          <ServiceTypeTrigger
            :service-type="srDetailItem.service_type || 'preventif'"
            :is-external="isDetailExternalRequest(srDetailItem)"
            :loading="isUpdatingDetailServiceType"
            compact
            @select="handleDetailTriggerServiceType"
          />
        </div>

        <!-- Photos Section -->
        <div class="sr-photos-section">
          <h4 class="sr-photos-title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; vertical-align: -2px;"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            Photos
          </h4>
          <div class="sr-photos-grid">
            <div class="sr-photo-card">
              <div class="sr-photo-label sr-photo-label--before">Before</div>
              <div class="sr-photo-frame">
                <img v-if="srDetailItem.photo_before" :src="srDetailItem.photo_before" alt="Photo Before" class="sr-photo-img" @click="srPhotoZoom = srDetailItem.photo_before" />
                <div v-else class="sr-photo-empty">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <span>No photo</span>
                </div>
              </div>
            </div>
            <div class="sr-photo-card">
              <div class="sr-photo-label sr-photo-label--progress">Pengerjaan</div>
              <div class="sr-photo-frame">
                <img v-if="srDetailItem.photo_progress" :src="srDetailItem.photo_progress" alt="Photo Progress" class="sr-photo-img" @click="srPhotoZoom = srDetailItem.photo_progress" />
                <div v-else class="sr-photo-empty">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <span>No photo</span>
                </div>
              </div>
            </div>
            <div class="sr-photo-card">
              <div class="sr-photo-label sr-photo-label--after">After</div>
              <div class="sr-photo-frame">
                <img v-if="srDetailItem.photo_after" :src="srDetailItem.photo_after" alt="Photo After" class="sr-photo-img" @click="srPhotoZoom = srDetailItem.photo_after" />
                <div v-else class="sr-photo-empty">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <span>No photo</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <section class="detail-items" v-if="srDetailItem.spareparts && srDetailItem.spareparts.length > 0">
          <h4>Spareparts Used</h4>
          <div class="detail-items-table-wrap">
            <table class="detail-items-table">
              <thead>
                <tr><th>Sparepart</th><th>Qty</th></tr>
              </thead>
              <tbody>
                <tr v-for="(sp, index) in srDetailItem.spareparts" :key="index">
                  <td>{{ sp.product?.name || findProduct(sp.product_id as any)?.name || `Product ${sp.product_id}` }}</td>
                  <td>{{ sp.qty }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="printPhotoDokumentasi(srDetailItem)" style="margin-right: auto;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 5px; vertical-align: -2px;"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
          Photo Dokumentasi
        </button>
        <button type="button" class="btn btn-primary" @click="openPrintModal(srDetailItem)" style="display: inline-flex; align-items: center; gap: 6px;">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
          Print Report
        </button>
        <button type="button" class="btn btn-outline" @click="showSrDetail = false">Close</button>
      </template>
    </FormModal>

    <!-- Sparepart Request Detail Modal (alasan pengajuan teknisi) -->
    <FormModal :open="showSprDetail" :title="sprDetailItem ? `Detail ${sprDetailItem.request_no || 'Pengajuan Sparepart'}` : 'Detail Pengajuan Sparepart'" max-width="600px" @close="showSprDetail = false">
      <div v-if="isLoadingSprDetail" class="text-center py-lg text-muted">Loading...</div>
      <template v-else-if="sprDetailItem">
        <div class="detail-grid">
          <div class="detail-field">
            <span>Request No.</span>
            <strong>{{ sprDetailItem.request_no || '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Service No</span>
            <strong>{{ getSR(sprDetailItem) }}</strong>
          </div>
          <div class="detail-field">
            <span>Customer</span>
            <strong>{{ customerName(sparepartCustomerId(sprDetailItem)) }}</strong>
          </div>
          <div class="detail-field">
            <span>Requested By</span>
            <strong>{{ sprTechName(sprDetailItem) }}</strong>
          </div>
          <div class="detail-field">
            <span>Sparepart</span>
            <strong>{{ getProduct(sprDetailItem) }}</strong>
          </div>
          <div class="detail-field">
            <span>Qty</span>
            <strong>{{ sprDetailItem.qty || 1 }}</strong>
          </div>
          <div class="detail-field">
            <span>Status</span>
            <strong>{{ String(sprDetailItem.status || 'pending').replace('_', ' ') }}</strong>
          </div>
          <div class="detail-field">
            <span>Tanggal Pengajuan</span>
            <strong>{{ sprDetailItem.created_at ? new Date(sprDetailItem.created_at).toLocaleDateString('en-GB') : '-' }}</strong>
          </div>
          <div class="detail-field detail-field--wide">
            <span>Alasan Pengajuan (Teknisi)</span>
            <strong style="white-space: pre-wrap; font-weight: 500;">{{ sprReason(sprDetailItem) }}</strong>
          </div>
          <div v-if="sprDetailItem.service_report?.machine_problem" class="detail-field detail-field--wide">
            <span>Masalah Unit di Service Report</span>
            <strong style="white-space: pre-wrap; font-weight: 500;">{{ sprDetailItem.service_report.machine_problem }}</strong>
          </div>
          <div v-if="sprDetailItem.unit || sprDetailItem.unit_id" class="detail-field detail-field--wide">
            <span>Unit</span>
            <strong>{{ sprDetailItem.unit ? formatUnitDisplayName(sprDetailItem.unit) : (findUnit(sprDetailItem.unit_id as any)?.model || '-') }}</strong>
          </div>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="showSprDetail = false">Close</button>
      </template>
    </FormModal>

    <!-- Photo Lightbox -->
    <Teleport to="body">
      <div v-if="srPhotoZoom" class="sr-lightbox" @click="srPhotoZoom = null">
        <button class="sr-lightbox-close" @click="srPhotoZoom = null">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <img :src="srPhotoZoom" alt="Zoom" class="sr-lightbox-img" @click.stop />
      </div>
    </Teleport>

    <!-- DO Detail Modal -->
    <FormModal :open="showDoDetail" :title="doDetailItem ? `Detail ${doDetailItem.do_number}` : 'Detail Delivery Order'" max-width="820px" @close="showDoDetail = false">
      <template v-if="doDetailItem">
        <div style="display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid var(--color-border-light); padding-bottom: 8px; overflow-x: hidden; flex-wrap: wrap;">
          <button class="btn btn-sm" :class="doDetailTab === 'info' ? 'btn-primary' : 'btn-outline'" @click="doDetailTab = 'info'">DO Info</button>
          <button class="btn btn-sm" :class="doDetailTab === 'items' ? 'btn-primary' : 'btn-outline'" @click="doDetailTab = 'items'">Items & Photos</button>
          <button class="btn btn-sm" :class="doDetailTab === 'signatures' ? 'btn-primary' : 'btn-outline'" @click="doDetailTab = 'signatures'">Signatures</button>
        </div>

        <div v-show="doDetailTab === 'info'" class="detail-grid">
          <div class="detail-field">
            <span>DO Number</span>
            <strong>{{ doDetailItem.do_number }}</strong>
          </div>
          <div class="detail-field">
            <span>Type</span>
            <strong>{{ doTypeLabel(doDetailItem.do_type) }}</strong>
          </div>
          <div class="detail-field">
            <span>Customer</span>
            <strong>{{ customerName(doDetailItem.customer_id) }}</strong>
          </div>
          <div class="detail-field">
            <span>Kepala Teknisi (Lead)</span>
            <strong style="display: flex; align-items: center; gap: 6px;">
              {{ technicianName(getDoLeadTechId(doDetailItem)) || '-' }}
              <span v-if="getDoLeadTechId(doDetailItem)" class="badge" style="background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font-size: 10px; font-weight: 600;">
                Kepala
              </span>
            </strong>
          </div>
          <div class="detail-field">
            <span>Anggota Teknisi</span>
            <div v-if="getDoMemberTechNames(doDetailItem).length > 0" style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px;">
              <span v-for="name in getDoMemberTechNames(doDetailItem)" :key="name" class="badge" style="background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; font-size: 10px; font-weight: 600;">
                {{ name }}
              </span>
            </div>
            <strong v-else style="color: var(--color-text-muted); font-weight: normal;">-</strong>
          </div>
          <div class="detail-field">
            <span>Delivery Date</span>
            <strong>{{ doDetailItem.delivery_date ? new Date(doDetailItem.delivery_date).toLocaleDateString('en-GB') : '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Status</span>
            <strong>
              <span class="badge" :class="isDeliveryActionReady(doDetailItem) ? 'badge-success' : doDetailItem.status === 'in_transit' ? 'badge-info' : 'badge-warning'">
                {{ String(doDetailItem.status || '-').replace('_', ' ') }}
              </span>
            </strong>
          </div>
          <div class="detail-field">
            <span>Recipient</span>
            <strong>{{ doDetailItem.recipient_name || '-' }}</strong>
          </div>
          <div class="detail-field">
            <span>Phone</span>
            <strong>{{ doDetailItem.recipient_phone || '-' }}</strong>
          </div>
          <div v-if="doDetailItem.delivery_address" class="detail-field detail-field--wide">
            <span>Installation Address</span>
            <strong>{{ doDetailItem.delivery_address }}</strong>
          </div>
          <div v-if="doDetailItem.notes" class="detail-field detail-field--wide">
            <span>Notes</span>
            <strong>{{ doDetailItem.notes }}</strong>
          </div>
        </div>
        
        <div v-show="doDetailTab === 'items'">
          <section class="detail-items" style="margin-top: 0;">
            <h4>Products / Items</h4>
            <div class="detail-items-table-wrap">
              <table class="detail-items-table">
                <thead>
                  <tr><th>Item</th><th>Qty</th><th>Remarks</th></tr>
                </thead>
                <tbody>
                  <tr v-for="(item, index) in doDetailItem.delivery_order_items || []" :key="item.id || index">
                    <td>{{ getDoItemName(item) }} <span v-if="item.is_first_installation" class="badge badge-success" style="margin-left:6px;font-size:10px;">First Installation</span></td>
                    <td>{{ item.qty || 1 }}</td>
                    <td>{{ item.remarks || '-' }}</td>
                  </tr>
                  <tr v-if="!doDetailItem.delivery_order_items?.length">
                    <td colspan="3" class="detail-items-empty">No delivery items</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="detail-items" style="margin-top: 24px;">
            <h4 style="margin-bottom: 8px;">Foto Dokumentasi</h4>
            <div class="photo-doc-grid">
              <div class="photo-doc-card">
                <div class="photo-doc-title">Foto Sebelum (Photo Before)</div>
                <div class="photo-doc-body">
                  <img v-if="doDetailItem?.photo_before && doDetailItem.photo_before !== 'has_photo'" :src="doDetailItem.photo_before" alt="Foto Sebelum" class="photo-doc-img" @click="srPhotoZoom = doDetailItem.photo_before" />
                  <div v-else class="text-muted photo-doc-empty">Tidak ada foto sebelum</div>
                </div>
              </div>
              <div class="photo-doc-card">
                <div class="photo-doc-title">Foto Pengerjaan (Photo Progress)</div>
                <div class="photo-doc-body">
                  <img v-if="doDetailItem?.photo_progress && doDetailItem.photo_progress !== 'has_photo'" :src="doDetailItem.photo_progress" alt="Foto Pengerjaan" class="photo-doc-img" @click="srPhotoZoom = doDetailItem.photo_progress" />
                  <div v-else class="text-muted photo-doc-empty">Tidak ada foto pengerjaan</div>
                </div>
              </div>
              <div class="photo-doc-card">
                <div class="photo-doc-title">Foto Sesudah (Photo After)</div>
                <div class="photo-doc-body">
                  <img v-if="doDetailItem?.photo_after && doDetailItem.photo_after !== 'has_photo'" :src="doDetailItem.photo_after" alt="Foto Sesudah" class="photo-doc-img" @click="srPhotoZoom = doDetailItem.photo_after" />
                  <div v-else class="text-muted photo-doc-empty">Tidak ada foto sesudah</div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div v-show="doDetailTab === 'signatures'">
          <div style="display: flex; flex-direction: column; gap: 16px;">
            <div style="border: 1px solid var(--color-border-light); padding: 12px; border-radius: 8px;">
              <h4 style="margin: 0 0 8px; font-size: 14px; text-align: center;">PT BIAS SURYA TEKNOLOGI</h4>
              <div v-if="doDetailItem.assigner_signature" style="text-align: center; height: 80px; display: flex; align-items: flex-end; justify-content: center;">
                <img :src="doDetailItem.assigner_signature" style="max-height: 70px; object-fit: contain;" />
              </div>
              <div v-else style="height: 80px; text-align: center; color: var(--color-text-muted); display: flex; align-items: center; justify-content: center;">(No Signature)</div>
              <div style="border-bottom: 1px solid #000; margin: 8px auto; width: 80%;"></div>
              <div style="text-align: center; font-weight: 500;">{{ doDetailItem.assigner_name || '-' }}</div>
            </div>

            <div style="border: 1px solid var(--color-border-light); padding: 12px; border-radius: 8px;">
              <h4 style="margin: 0 0 8px; font-size: 14px; text-align: center;">Delivered By</h4>
              <div v-if="doDetailItem.technician_signature" style="text-align: center; height: 80px; display: flex; align-items: flex-end; justify-content: center;">
                <img :src="doDetailItem.technician_signature" style="max-height: 70px; object-fit: contain;" />
              </div>
              <div v-else style="height: 80px; text-align: center; color: var(--color-text-muted); display: flex; align-items: center; justify-content: center;">(No Signature)</div>
              <div style="border-bottom: 1px solid #000; margin: 8px auto; width: 80%;"></div>
              <div style="text-align: center; font-weight: 500;">{{ doDetailItem.technician_name || technicianName(getDoLeadTechId(doDetailItem)) || '-' }}</div>
              <div v-if="getDoMemberTechNames(doDetailItem).length > 0" style="text-align: center; font-size: 11px; color: var(--color-text-muted); margin-top: 4px;">
                Anggota: {{ getDoMemberTechNames(doDetailItem).join(', ') }}
              </div>
            </div>

            <div style="border: 1px solid var(--color-border-light); padding: 12px; border-radius: 8px;">
              <h4 style="margin: 0 0 8px; font-size: 14px; text-align: center;">Received By</h4>
              <div v-if="doDetailItem.customer_signature" style="text-align: center; height: 80px; display: flex; align-items: flex-end; justify-content: center;">
                <img :src="doDetailItem.customer_signature" style="max-height: 70px; object-fit: contain;" />
              </div>
              <div v-else style="height: 80px; text-align: center; color: var(--color-text-muted); display: flex; align-items: center; justify-content: center;">(No Signature)</div>
              <div style="border-bottom: 1px solid #000; margin: 8px auto; width: 80%;"></div>
              <div style="text-align: center; font-weight: 500;">{{ doDetailItem.customer_name || doDetailItem.recipient_name || '-' }}</div>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <div v-if="doDetailItem && isDeliveryActionReady(doDetailItem)" style="display: flex; gap: 8px; margin-right: auto;">
          <button
            type="button"
            class="btn btn-outline"
            @click="printDeliveryOrder(doDetailItem)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 5px; vertical-align: -2px;"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
            Print Delivery Order
          </button>
          <button
            type="button"
            class="btn btn-primary"
            @click="printDO(doDetailItem)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 5px; vertical-align: -2px;"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
            Print Service History
          </button>
          <button
            type="button"
            class="btn btn-outline"
            @click="printPhotoDokumentasi(doDetailItem)"
            style="display: inline-flex; align-items: center; gap: 5px;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            Photo Dokumentasi
          </button>
        </div>
        <button type="button" class="btn btn-outline" @click="showDoDetail = false">Close</button>
      </template>
    </FormModal>

    <FormModal :open="showModal" :title="editingItem ? 'Edit Service Report' : 'Add Service Report'" @close="showModal = false" @submit="handleSubmit">
      <div class="form-group">
        <label for="sr-no" class="form-label">Report No.</label>
        <input id="sr-no" v-model="form.report_no" type="text" class="form-input" placeholder="SR-XXXXXX">
      </div>
      <div class="form-group">
        <label for="sr-customer" class="form-label">Customer</label>
        <CustomSelect id="sr-customer" v-model="form.customer_id" :options="customerOptions" placeholder="-- Select Customer --" class="form-select" />
      </div>
      <div v-if="form.customer_id" class="form-group">
        <label for="sr-customer-category" class="form-label">Customer Type</label>
        <input id="sr-customer-category" :value="selectedTransactionCustomerType" type="text" class="form-input" readonly disabled title="Otomatis mengikuti transaksi yang dibuat" />
        <span class="form-hint" style="font-size: 11px; color: var(--color-text-muted);">
          Otomatis mengikuti jenis transaksi (Rental / Sales / Delivery / Service).
        </span>
      </div>
      <div class="form-group">
        <label class="form-label">Unit / Machine</label>
        <CustomSelect v-model="form.unit_id" :options="unitOptions" placeholder="-- Select Unit --" class="form-select" />
      </div>
      <div class="form-group">
        <label for="sr-type" class="form-label">Service Type</label>
        <CustomSelect id="sr-type" v-model="form.service_type" :options="serviceTypeOptions" class="form-select" />
      </div>
      <div class="form-group">
        <label for="sr-tech" class="form-label">Technician</label>
        <CustomSelect id="sr-tech" v-model="form.technician_id" :options="technicianOptions" placeholder="-- Select Technician --" class="form-select" />
      </div>
      <div class="form-group">
        <label class="form-label">Project Name</label>
        <input v-model="form.project_name" type="text" class="form-input" :placeholder="form.service_type === 'delivery' ? 'Pengantaran [Nama Produk/Unit] ke [Alamat Penerima]' : 'Auto-filled from unit contract location'">
        <span class="form-hint">{{ form.service_type === 'delivery' ? 'Otomatis: Pengantaran [Nama Unit] ke [Alamat Penerima]. Bisa diubah manual.' : 'Otomatis dari lokasi kontrak unit. Bisa diubah manual.' }}</span>
      </div>
      <div class="form-group">
        <label class="form-label">Reading Period</label>
        <input v-model="form.reading_period" type="date" class="form-input">
      </div>
      <div class="form-group">
        <label for="sr-visit" class="form-label">Service Date</label>
        <input id="sr-visit" v-model="form.service_date" type="date" class="form-input">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="sr-timein" class="form-label">Time In</label>
          <input id="sr-timein" v-model="form.time_in" type="time" class="form-input">
        </div>
        <div class="form-group">
          <label for="sr-timeout" class="form-label">Time Out</label>
          <input id="sr-timeout" v-model="form.time_out" type="time" class="form-input">
        </div>
      </div>
      <div class="form-group">
        <label for="sr-problem" class="form-label">Machine Problem</label>
        <textarea id="sr-problem" v-model="form.machine_problem" class="form-textarea" placeholder="Problem description"></textarea>
      </div>
      <div class="form-group">
        <label for="sr-action" class="form-label">Repair Action</label>
        <textarea id="sr-action" v-model="form.repair_action" class="form-textarea" placeholder="Action description"></textarea>
      </div>
      <div class="form-group">
        <label class="form-label">Remarks</label>
        <textarea v-model="form.remarks" class="form-textarea"></textarea>
      </div>
      <div class="form-group">
        <label for="sr-status" class="form-label">Status</label>
        <CustomSelect id="sr-status" v-model="form.status" :options="statusOptions" class="form-select" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Meter Reading Before</label>
          <input type="number" v-model="form.meter_reading_before" class="form-input">
        </div>
        <div class="form-group">
          <label class="form-label">Meter Reading After</label>
          <input type="number" v-model="form.meter_reading_after" class="form-input">
        </div>
      </div>
      <div class="form-group" v-if="form.status === 'in_progress' || true">
        <label class="form-label">Change Sparepart / Component Replacement</label>
        <div v-for="(sp, idx) in form.spareparts" :key="idx" style="display: flex; gap: 0.5rem; margin-bottom: 0.5rem;">
          <CustomSelect v-model="sp.product_id" :options="sparepartProductOptions" placeholder="Select Product (Sparepart)..." class="form-select" style="flex: 1;" />
          <input type="number" v-model="sp.qty" class="form-input" style="width: 80px;" min="1" placeholder="Qty">
          <button type="button" class="btn btn-sm btn-outline" @click="form.spareparts.splice(idx, 1)">Delete</button>
        </div>
        <button type="button" class="btn btn-sm btn-outline mt-2" @click="form.spareparts.push({product_id: '', qty: 1})">+ Add Sparepart</button>
      </div>
      
            <!-- Tested and Completed -->
      <div class="form-row" style="margin-top: 15px; margin-bottom: 15px; border-top: 1px solid #e2e8f0; padding-top: 15px;">
        <div class="form-group">
          <label class="form-check-label" style="display:flex;align-items:center;gap:8px;">
            <input v-model="form.is_tested" type="checkbox" class="form-checkbox">
            <span class="form-label" style="margin:0;">Tested</span>
            <span :style="{marginLeft:'auto',fontWeight:'700',color: form.is_tested ? '#16a34a' : '#64748b'}">{{ form.is_tested ? 'YES' : 'NO' }}</span>
          </label>
        </div>
        <div class="form-group">
          <label class="form-check-label" style="display:flex;align-items:center;gap:8px;">
            <input v-model="form.is_completed" type="checkbox" class="form-checkbox">
            <span class="form-label" style="margin:0;">Completed</span>
            <span :style="{marginLeft:'auto',fontWeight:'700',color: form.is_completed ? '#16a34a' : '#64748b'}">{{ form.is_completed ? 'YES' : 'NO' }}</span>
          </label>
        </div>
      </div>

      <div class="form-row mt-3">
        <div class="form-group">
          <label class="form-label">Technician Signature</label>
          <SignaturePad v-model="form.technician_signature" height="150px" allow-image-upload />
        </div>
        <div class="form-group">
          <label class="form-label">Customer Signature</label>
          <SignaturePad v-model="form.customer_signature" height="150px" allow-image-upload />
        </div>
      </div>
    </FormModal>
    <ConfirmDialog :open="showConfirm" title="Delete Service Report" :message="`Are you sure you want to delete report '${deletingItem?.report_no || (deletingItem as any)?.service_report_no}'?`" @close="showConfirm = false" @confirm="handleDelete" />
    <ConfirmDialog :open="showConfirmDO" title="Delete Delivery History" :message="`Hapus delivery history '${deletingDO?.do_number}'?`" @close="showConfirmDO = false" @confirm="handleDeleteDO" />
    <ConfirmDialog :open="showConfirmSPR" title="Delete Sparepart Request" :message="`Hapus sparepart request ini?`" @close="showConfirmSPR = false" @confirm="handleDeleteSPR" />

    <!-- Print Modal -->
    <FormModal :open="printModalOpen" title="Print Service Report" max-width="580px" @close="printModalOpen = false" @submit="handleConfirmPrint">
      <!-- Mode selection: Cetak 1 Laporan vs Batch -->
      <div style="display: flex; gap: 8px; margin-bottom: 16px; background: var(--color-surface-sunken, #f1f5f9); padding: 4px; border-radius: 8px;">
        <button
          type="button"
          class="btn btn-sm"
          :class="printMode === 'single' ? 'btn-primary' : 'btn-outline'"
          style="flex: 1; border: none; font-size: 12px; font-weight: 500;"
          @click="printMode = 'single'"
        >
          Cetak Per Transaksi (Single)
        </button>
        <button
          type="button"
          class="btn btn-sm"
          :class="printMode === 'batch' ? 'btn-primary' : 'btn-outline'"
          style="flex: 1; border: none; font-size: 12px; font-weight: 500;"
          @click="printMode = 'batch'"
        >
          Cetak Semua Laporan (Batch)
        </button>
      </div>

      <!-- Single report selection -->
      <div v-if="printMode === 'single'" style="margin-bottom: 16px;">
        <label class="form-label" style="font-weight: 600; display: block; margin-bottom: 6px;">
          Pilih Laporan / Transaksi yang Ingin Dicetak:
        </label>
        <CustomSelect
          :model-value="selectedPrintReportId"
          :options="reportSelectOptions"
          placeholder="Pilih laporan transaksi..."
          @update:model-value="onPrintReportChange"
        />

        <div v-if="printTarget" class="print-modal-target" style="margin-top: 10px;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
          </svg>
          <div style="line-height: 1.4; flex: 1;">
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <strong style="color: var(--color-text); font-size: 13px;">{{ printTarget?.report_no || (printTarget as any)?.service_report_no || 'Laporan Servis' }}</strong>
              <span class="badge badge-sm badge-info" style="font-size: 10px;">{{ printTarget?.service_type || 'Regular' }}</span>
            </div>
            <div style="font-size: 12px; color: var(--color-text-muted); margin-top: 2px;">
              {{ customerName(printTarget?.customer_id) }} &bull; {{ printTarget?.service_date ? new Date(printTarget.service_date).toLocaleDateString('id-ID') : '-' }} &bull; Teknisi: {{ technicianName(printTarget?.technician_id) }}
            </div>
          </div>
        </div>
        <div v-else class="text-muted text-xs" style="margin-top: 8px;">
          Belum ada laporan yang dipilih.
        </div>
      </div>

      <!-- Batch report info -->
      <div v-else class="print-modal-target" style="margin-bottom: 16px;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="6 9 6 2 18 2 18 9"></polyline>
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
          <rect x="6" y="14" width="12" height="8"></rect>
        </svg>
        <div style="line-height: 1.4;">
          <div><strong style="color: var(--color-text);">Batch Print Semua Laporan ({{ serviceOnlyReports.length }} Laporan)</strong></div>
          <div style="font-size: 11px; color: var(--color-text-muted);">Mencetak seluruh laporan yang saat ini tampil di tabel secara berurutan.</div>
        </div>
      </div>

      <div style="font-weight: 600; font-size: 12px; margin-bottom: 8px; color: var(--color-text-muted); text-transform: uppercase; letter-spacing: 0.5px;">
        Pilih Format Laporan:
      </div>

      <div class="print-options-grid">
        <div
          v-for="opt in printTypeOptions"
          :key="opt.value"
          class="print-option-card"
          :class="{ 'is-selected': printType === opt.value }"
          @click="printType = opt.value"
        >
          <div class="print-option-icon">
            <svg v-if="opt.icon === 'technical'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>
            </svg>
            <svg v-else-if="opt.icon === 'history'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 6 2 18 2 18 9"></polyline>
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
              <rect x="6" y="14" width="12" height="8"></rect>
            </svg>
          </div>

          <div class="print-option-info">
            <div class="print-option-header">
              <span class="print-option-title">{{ opt.title }}</span>
              <span v-if="opt.badge" class="print-option-badge">{{ opt.badge }}</span>
            </div>
            <div class="print-option-desc">{{ opt.desc }}</div>
          </div>

          <div class="print-option-radio">
            <div class="radio-circle" :class="{ 'checked': printType === opt.value }">
              <div v-if="printType === opt.value" class="radio-inner"></div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-outline" @click="printModalOpen = false">Cancel</button>
        <button type="button" class="btn btn-primary" @click="handleConfirmPrint">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 6px; vertical-align: -2px;">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
          Print / Download
        </button>
      </template>
    </FormModal>

    <!-- Create PO Modal (Material Requisition Form) -->
    <FormModal :open="showCreatePOModal" title="Material Requisition Form (Request Form)" max-width="720px" :submit-label="creatingId !== null ? 'Menyimpan...' : 'Simpan Form'" @close="closeCreatePOModal" @submit="handleCreatePO">
      <div class="mrf-form-container">
        <!-- Section A: Informasi Pemohon -->
        <div class="mrf-section-header">A. INFORMASI PEMOHON</div>
        <div class="mrf-grid">
          <div class="form-group">
            <label class="form-label">Nomor Form</label>
            <input v-model="poForm.request_form_no" type="text" class="form-input" placeholder="e.g. Bi-MRF-001" />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Pengajuan <span class="text-danger">*</span></label>
            <input v-model="poForm.order_date" type="date" class="form-input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Nama Pemohon</label>
            <input v-model="poForm.requester_name" type="text" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Divisi / Departemen</label>
            <input v-model="poForm.department" type="text" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Dibutuhkan <span class="text-danger">*</span></label>
            <input v-model="poForm.installation_date" type="date" class="form-input" required />
          </div>
          <div class="form-group">
            <label class="form-label">Tingkat Prioritas</label>
            <select v-model="poForm.priority" class="form-input">
              <option value="Normal">Normal</option>
              <option value="Mendesak">Mendesak</option>
            </select>
          </div>
        </div>

        <!-- Section B: Detail Barang yang Diminta -->
        <div class="mrf-section-header" style="margin-top: 14px;">
          B. DETAIL BARANG YANG DIMINTA
        </div>

        <!-- Loop Groups Per Toko -->
        <div class="mrf-stores-list" style="display: flex; flex-direction: column; gap: 14px; margin-top: 8px;">
          <div
            v-for="(storeGroup, sIdx) in poForm.stores"
            :key="sIdx"
            class="mrf-store-card"
            style="border: 1.5px solid #94a3b8; border-radius: 8px; background: #f8fafc; padding: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);"
          >
            <!-- Header Toko -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; background: #1e4e79; color: #fff; border-radius: 4px; font-weight: bold; font-size: 11px;">
                  {{ sIdx + 1 }}
                </span>
                <span style="font-weight: 700; font-size: 13px; color: #1e3a8a;">
                  Toko / Supplier #{{ sIdx + 1 }}
                </span>
              </div>
              <button
                v-if="poForm.stores.length > 1"
                type="button"
                class="btn btn-xs"
                @click="removeStoreGroup(sIdx)"
                title="Hapus toko ini beserta barangnya"
                style="color: #ef4444; border: 1px solid #fecaca; background: #fef2f2; padding: 3px 8px; font-size: 11px; border-radius: 4px; cursor: pointer;"
              >
                ✕ Hapus Toko
              </button>
            </div>

            <!-- Field Toko & VA -->
            <div class="mrf-grid" style="margin-bottom: 12px;">
              <div class="form-group mb-0">
                <label class="form-label">Nama Toko / Supplier <span class="text-danger">*</span></label>
                <input
                  v-model="storeGroup.store_name"
                  type="text"
                  class="form-input"
                  placeholder="e.g. Toko Berkah Batam / Tokopedia..."
                  required
                />
              </div>
              <div class="form-group mb-0">
                <label class="form-label">Virtual Account / No. Rekening</label>
                <input
                  v-model="storeGroup.virtual_account"
                  type="text"
                  class="form-input"
                  placeholder="No. Virtual Account atau rekening pembayaran..."
                />
              </div>
            </div>

            <!-- Header Daftar Barang Toko -->
            <div style="font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px;">
              Daftar Barang dari Toko Ini ({{ storeGroup.items.length }} Item):
            </div>

            <!-- List Barang Toko Ini -->
            <div style="display: flex; flex-direction: column; gap: 10px;">
              <div
                v-for="(item, iIdx) in storeGroup.items"
                :key="iIdx"
                class="mrf-item-card"
                style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #ffffff;"
              >
                <!-- Item Card Header: Item No & Mode Switcher -->
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-bottom: 1px solid #f1f5f9; padding-bottom: 6px; flex-wrap: wrap; gap: 6px;">
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-weight: 700; font-size: 12px; color: #1e3a8a;">
                      Item #{{ iIdx + 1 }}
                    </span>
                    <!-- Switch Mode Tarik DB / Input Manual -->
                    <div style="display: inline-flex; border: 1px solid #cbd5e1; border-radius: 4px; overflow: hidden; background: #f1f5f9;">
                      <button
                        type="button"
                        @click="onSourceTypeChange(item, 'database')"
                        :style="{
                          padding: '3px 8px',
                          fontSize: '11px',
                          fontWeight: item.source_type === 'database' ? '700' : '400',
                          background: item.source_type === 'database' ? '#1e4e79' : 'transparent',
                          color: item.source_type === 'database' ? '#ffffff' : '#475569',
                          border: 'none',
                          cursor: 'pointer'
                        }"
                      >
                        📦 Tarik dari Database
                      </button>
                      <button
                        type="button"
                        @click="onSourceTypeChange(item, 'manual')"
                        :style="{
                          padding: '3px 8px',
                          fontSize: '11px',
                          fontWeight: item.source_type === 'manual' ? '700' : '400',
                          background: item.source_type === 'manual' ? '#1e4e79' : 'transparent',
                          color: item.source_type === 'manual' ? '#ffffff' : '#475569',
                          border: 'none',
                          cursor: 'pointer'
                        }"
                      >
                        ✏️ Input Manual
                      </button>
                    </div>
                  </div>

                  <button
                    v-if="storeGroup.items.length > 1"
                    type="button"
                    class="btn btn-xs"
                    @click="removeItemFromStore(sIdx, iIdx)"
                    title="Hapus barang ini"
                    style="color: #ef4444; border: 1px solid #fecaca; background: #fef2f2; padding: 2px 8px; font-size: 11px; border-radius: 4px; cursor: pointer;"
                  >
                    ✕ Hapus
                  </button>
                </div>

                <!-- Form Fields Barang -->
                <div class="mrf-grid">
                  <!-- Mode Database: Select Product -->
                  <div v-if="item.source_type === 'database'" class="form-group" style="grid-column: span 2;">
                    <label class="form-label">Pilih Barang dari Database <span class="text-danger">*</span></label>
                    <select
                      :value="item.product_id"
                      @change="onProductSelect(item, ($event.target as HTMLSelectElement).value)"
                      class="form-input"
                      required
                    >
                      <option value="">-- Pilih Sparepart / Barang --</option>
                      <option
                        v-for="p in availableProducts"
                        :key="p.id"
                        :value="p.id"
                      >
                        {{ p.name }} {{ p.sku ? `(${p.sku})` : '' }} {{ p.price ? `- Rp ${p.price.toLocaleString('id-ID')}` : '' }}
                      </option>
                    </select>
                    <div v-if="item.item_name" style="font-size: 11px; color: #166534; margin-top: 3px;">
                      ✓ Terpilih: <strong>{{ item.item_name }}</strong>
                    </div>
                  </div>

                  <!-- Mode Manual: Input Text Free -->
                  <div v-else class="form-group" style="grid-column: span 2;">
                    <label class="form-label">Nama Barang &amp; Spesifikasi Teknis <span class="text-danger">*</span></label>
                    <input
                      v-model="item.item_name"
                      type="text"
                      class="form-input"
                      placeholder="Ketik nama sparepart / spesifikasi teknis barang..."
                      required
                    />
                  </div>

                  <div class="form-group">
                    <label class="form-label">Volume (Qty) <span class="text-danger">*</span></label>
                    <input v-model.number="item.qty" type="number" min="1" class="form-input" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Satuan</label>
                    <input v-model="item.uom" type="text" class="form-input" placeholder="Pcs / Unit / Set" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Estimasi Harga Satuan (Rp)</label>
                    <input v-model.number="item.unit_price" type="number" min="0" class="form-input" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Total Estimasi (Rp)</label>
                    <input
                      :value="((Number(item.qty) || 0) * (Number(item.unit_price) || 0)).toLocaleString('id-ID')"
                      type="text"
                      class="form-input"
                      disabled
                      style="background: #f8fafc; font-weight: bold;"
                    />
                  </div>
                  <div class="form-group" style="grid-column: span 2;">
                    <label class="form-label">Keperluan / Peruntukan</label>
                    <input v-model="item.purpose" type="text" class="form-input" placeholder="e.g. Unit IR-2006 SN: 123 - Customer X" />
                  </div>
                </div>
              </div>
            </div>

            <!-- Tombol Tambah Barang dari Toko Ini -->
            <div style="margin-top: 10px; display: flex; justify-content: flex-start;">
              <button
                type="button"
                class="btn btn-sm btn-outline-primary"
                @click="addItemToStore(sIdx)"
                style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; padding: 4px 10px;"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                + Tambah Barang dari Toko Ini
              </button>
            </div>
          </div>
        </div>

        <!-- Tombol Tambah Toko Lain & Total Keseluruhan -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 14px; padding: 12px; background: #f1f5f9; border-radius: 6px; border: 1.5px dashed #94a3b8;">
          <button
            type="button"
            class="btn btn-sm btn-primary"
            @click="addStoreGroup"
            style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600;"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            + Tambah Toko Lain
          </button>
          <div style="text-align: right;">
            <span style="font-size: 11px; color: #64748b; margin-right: 8px;">Total Estimasi Keseluruhan:</span>
            <span style="font-size: 15px; font-weight: 800; color: #0f172a;">Rp {{ totalAllItems.toLocaleString('id-ID') }}</span>
          </div>
        </div>

        <!-- Section C: Justifikasi / Alasan Kebutuhan Pengadaan -->
        <div class="mrf-section-header" style="margin-top: 14px;">JUSTIFIKASI / ALASAN KEBUTUHAN PENGADAAN</div>
        <div class="form-group" style="margin-top: 6px;">
          <div class="text-muted text-xs" style="margin-bottom: 6px; font-style: italic;">
            Tuliskan alasan pengadaan barang (misal: penggantian inventaris lama rusak, penambahan kebutuhan staf baru, operasional proyek, dll):
          </div>
          <textarea
            v-model="poForm.reason"
            class="form-input"
            rows="3"
            required
            placeholder="Alasan pembuatan Request Form..."
            style="width: 100%;"
          ></textarea>
        </div>

        <!-- Section D: Verifikasi Internal -->
        <div class="mrf-section-header" style="margin-top: 14px;">VERIFIKASI INTERNAL</div>
        <div class="mrf-grid" style="margin-top: 6px;">
          <div class="form-group">
            <label class="form-label">Status Stok Gudang</label>
            <select v-model="poForm.warehouse_status" class="form-input">
              <option value="Pengadaan Baru">Pengadaan Baru</option>
              <option value="Tersedia di Stok">Tersedia di Stok</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan Khusus</label>
            <input v-model="poForm.special_notes" type="text" class="form-input" placeholder="Catatan tambahan (opsional)" />
          </div>
        </div>
      </div>
    </FormModal>
  </div>
</template>

<style scoped>
.badge-running-tx {
  display: inline-block;
  background-color: #6366f1;
  color: #ffffff;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  white-space: nowrap;
}
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-bottom: 12px;
}
.filter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 240px;
}
.filter-label {
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
}
.filter-reset-btn {
  margin-bottom: 2px;
}

/* Tidak ada scroll kanan/kiri; konten menyesuaikan lebar */
.sr-page {
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
}
.sr-page :deep(.table-scroll) {
  overflow-x: hidden !important;
  min-width: 0 !important;
}
.sr-page :deep(.data-table) {
  min-width: 0 !important;
  width: 100% !important;
  table-layout: fixed;
}
.sr-page :deep(.data-table) th,
.sr-page :deep(.data-table) td {
  overflow-wrap: anywhere;
  word-break: break-word;
}
.sr-page :deep(.detail-items-table-wrap) {
  overflow-x: hidden !important;
  min-width: 0 !important;
}
.sr-page :deep(.detail-items-table) {
  table-layout: fixed;
  width: 100%;
}
.sr-page :deep(.filter-bar) {
  flex-wrap: wrap;
}

/* Tombol ikon saja, satu baris */
.btn-icon-only {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  flex-shrink: 0;
  line-height: 1;
}
.btn-icon-only svg {
  display: block;
}
.is-processing {
  opacity: 0.55;
  cursor: progress;
}

/* Responsive: tabel menyesuaikan lebar, tidak ada scroll kanan/kiri */
.sr-page :deep(.table-scroll) {
  max-width: 100%;
}
.sr-page :deep(.data-table) {
  max-width: 100%;
}

@media (max-width: 768px) {
  .sr-page :deep(.data-table) {
    display: block;
    width: 100% !important;
    table-layout: auto !important;
    border: 0;
  }
  .sr-page :deep(.data-table thead) {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }
  .sr-page :deep(.data-table tbody),
  .sr-page :deep(.data-table tr) {
    display: block;
    width: 100%;
  }
  .sr-page :deep(.data-table tr) {
    margin-bottom: 12px;
    border: 1px solid var(--color-border-light);
    border-radius: 10px;
    background: var(--color-surface, #fff);
    padding: 8px 12px;
    overflow: hidden;
  }
  .sr-page :deep(.data-table td) {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    width: auto !important;
    min-width: 0 !important;
    border: 0;
    border-bottom: 1px solid var(--color-border-light);
    padding: 9px 4px;
    text-align: right;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-height: 34px;
  }
  .sr-page :deep(.data-table td::before) {
    content: attr(data-label);
    font-weight: 600;
    color: var(--color-text-muted);
    text-align: left;
    flex-shrink: 0;
    max-width: 48%;
    margin-right: auto;
  }
  .sr-page :deep(.data-table td:last-child) {
    border-bottom: 0;
  }
  .sr-page :deep(.data-table .td-num),
  .sr-page :deep(.data-table .td-checkbox) {
    /* keep numbering/checkbox but compact */
  }
  .sr-page :deep(.data-table .td-actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
  }
  .sr-page :deep(.data-table .td-actions::before) {
    content: "Actions";
    margin-right: auto;
  }
  .sr-page :deep(.data-table .td-num::before),
  .sr-page :deep(.data-table .td-checkbox::before) {
    display: none;
  }
  .sr-page :deep(.data-table .cell-nowrap) {
    white-space: normal;
  }
  .sr-page :deep(.data-table .table-scroll) {
    overflow-x: hidden !important;
  }
}
.sr-page :deep(.page-header .page-header-leading) {
  min-width: 0;
}
.sr-page :deep(.page-header) > :nth-child(2),
.sr-page :deep(.page-header .actions) {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: 8px;
  align-items: center;
}
.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-base);
}
.form-hint {
  display: block;
  margin-top: 4px;
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
}
.form-check-group {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.form-check-label {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  font-size: var(--font-size-sm);
  cursor: pointer;
}
.form-checkbox {
  width: 16px;
  height: 16px;
  accent-color: var(--color-primary);
}
.mt-3 {
  margin-top: 1rem;
}

/* DO & SR Detail Link */
.do-link, .sr-link {
  color: var(--color-primary);
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  transition: color 0.15s, text-decoration 0.15s;
}
.do-link:hover, .sr-link:hover {
  color: var(--color-primary-hover, #2563eb);
  text-decoration: underline;
}

/* DO Detail Modal */
.detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.detail-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
}
.detail-field span {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
}
.detail-field strong {
  overflow-wrap: anywhere;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
}
.detail-field--wide {
  grid-column: 1 / -1;
}
.detail-items {
  margin-top: 16px;
}
.detail-items h4 {
  margin: 0 0 10px;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
}
.detail-items-table-wrap {
  overflow-x: hidden;
  border: 1px solid var(--color-border-light);
  border-radius: 6px;
}
.detail-items-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}
.detail-items-table th,
.detail-items-table td {
  padding: 9px 11px;
  border-bottom: 1px solid var(--color-border-light);
  text-align: left;
}
.detail-items-table th {
  background: var(--color-surface-sunken);
  color: var(--color-text-muted);
  font-weight: var(--font-weight-medium);
}
.detail-items-table tr:last-child td {
  border-bottom: 0;
}
.detail-items-empty {
  color: var(--color-text-muted);
  text-align: center !important;
}
@media (max-width: 520px) {
  .detail-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* Photos Section */
.sr-photos-section {
  margin-top: 20px;
}
.sr-photos-title {
  margin: 0 0 12px;
  color: var(--color-text);
  font-size: var(--font-size-sm);
  font-weight: 600;
  display: flex;
  align-items: center;
}
.sr-photos-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}
.sr-photo-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sr-photo-label {
  display: inline-flex;
  align-items: center;
  padding: 2px 10px;
  border-radius: 20px;
  font-size: var(--font-size-xs);
  font-weight: 600;
  width: fit-content;
}
.sr-photo-label--before {
  background: #fff3cd;
  color: #92620a;
}
.sr-photo-label--progress {
  background: #e0e7ff;
  color: #3730a3;
}
.sr-photo-label--after {
  background: #d1fae5;
  color: #065f46;
}
.sr-photo-frame {
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
  overflow: hidden;
  background: var(--color-surface-sunken);
  min-height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.sr-photo-img {
  width: 100%;
  height: 180px;
  object-fit: cover;
  display: block;
  cursor: zoom-in;
  transition: opacity 0.15s;
}
.sr-photo-img:hover {
  opacity: 0.88;
}
.sr-photo-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: var(--color-text-muted);
  padding: 24px;
  text-align: center;
}
.sr-photo-empty span {
  font-size: var(--font-size-xs);
}
@media (max-width: 520px) {
  .sr-photos-grid {
    grid-template-columns: 1fr;
  }
}

/* Photo Lightbox */
.sr-lightbox {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0, 0, 0, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: zoom-out;
  animation: fadeIn 0.15s ease;
}
@keyframes fadeIn {
  from { opacity: 0; }
  to   { opacity: 1; }
}
.sr-lightbox-img {
  max-width: 90vw;
  max-height: 88vh;
  border-radius: 6px;
  box-shadow: 0 8px 40px rgba(0,0,0,0.6);
  cursor: default;
  object-fit: contain;
}
.sr-lightbox-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(255,255,255,0.15);
  border: 1px solid rgba(255,255,255,0.25);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.15s;
}
.sr-lightbox-close:hover {
  background: rgba(255,255,255,0.28);
}

/* Material Requisition Form Modal Styles */
.mrf-form-container {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mrf-section-header {
  background-color: #1e4e79;
  color: #ffffff;
  font-weight: bold;
  font-size: 11px;
  padding: 5px 8px;
  border-radius: 3px;
  letter-spacing: 0.3px;
}
.mrf-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 6px;
}
.text-danger {
  color: var(--color-danger, #ef4444);
}
.text-xs {
  font-size: 11px;
}

/* Print Modal Styles */
.print-modal-target {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: var(--color-surface-sunken, #f8fafc);
  border: 1px solid var(--color-border-light, #e2e8f0);
  border-radius: 8px;
  margin-bottom: 16px;
  font-size: 13px;
  color: var(--color-text, #1e293b);
}
.print-modal-target svg {
  color: var(--color-primary, #2563eb);
  flex-shrink: 0;
}
.print-options-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.print-option-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 13px 16px;
  border: 1.5px solid var(--color-border, #e2e8f0);
  border-radius: 10px;
  background: var(--color-surface, #ffffff);
  cursor: pointer;
  transition: all 0.18s ease;
  user-select: none;
}
.print-option-card:hover {
  border-color: var(--color-primary-light, #93c5fd);
  background: var(--color-surface-sunken, #f8fafc);
  transform: translateY(-1px);
}
.print-option-card.is-selected {
  border-color: var(--color-primary, #2563eb);
  background: #f0f7ff;
  box-shadow: 0 0 0 1px var(--color-primary, #2563eb);
}
.print-option-icon {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-surface-sunken, #f1f5f9);
  color: var(--color-text-muted, #64748b);
  flex-shrink: 0;
  transition: all 0.18s ease;
}
.print-option-card.is-selected .print-option-icon {
  background: #dbeafe;
  color: var(--color-primary, #2563eb);
}
.print-option-info {
  flex: 1;
  min-width: 0;
}
.print-option-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 3px;
}
.print-option-title {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--color-text, #0f172a);
}
.print-option-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 12px;
  background: #e2e8f0;
  color: #475569;
}
.print-option-card.is-selected .print-option-badge {
  background: #bfdbfe;
  color: #1e40af;
}
.print-option-desc {
  font-size: 11.5px;
  color: var(--color-text-muted, #64748b);
  line-height: 1.4;
}
.print-option-radio {
  flex-shrink: 0;
}
.radio-circle {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid var(--color-border, #cbd5e1);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.18s ease;
}
.radio-circle.checked {
  border-color: var(--color-primary, #2563eb);
  background: var(--color-primary, #2563eb);
}
.radio-inner {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #ffffff;
}
.photo-doc-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 8px;
}
.photo-doc-card {
  display: flex;
  flex-direction: column;
  background: var(--color-surface-sunken, #f8fafc);
  padding: 10px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--color-border-light, #e2e8f0);
}
.photo-doc-title {
  font-size: 11.5px;
  font-weight: 600;
  margin-bottom: 8px;
  text-align: center;
  color: var(--color-text-secondary, #475569);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.photo-doc-body {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.02);
  border-radius: 6px;
  min-height: 160px;
  max-height: 180px;
  overflow: hidden;
}
.photo-doc-img {
  max-height: 160px;
  max-width: 100%;
  border-radius: 6px;
  object-fit: contain;
  cursor: pointer;
  transition: transform 0.15s ease;
}
.photo-doc-img:hover {
  transform: scale(1.02);
}
.photo-doc-empty {
  font-size: 11px;
  padding: 20px 8px;
  text-align: center;
}
@media (max-width: 640px) {
  .photo-doc-grid {
    grid-template-columns: 1fr;
  }
}
</style>
