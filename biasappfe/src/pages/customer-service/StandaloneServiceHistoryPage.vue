<script setup lang="ts">
// @ts-nocheck
// Standalone Service History — sisi Customer Service / Admin.
// CS mengisi Customer Detail, teknisi mengisi Product Detail.
// Fitur: Edit, Assign (otomatis membuat Job Order), Delete, Print, Export.
import { computed, reactive, ref, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import DataTable from '@/components/ui/DataTable.vue'
import FormModal from '@/components/ui/FormModal.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import HardDeleteDialog from '@/components/ui/HardDeleteDialog.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import AssignTechnicianModal, { type AssignSubmitPayload } from '@/components/ui/AssignTechnicianModal.vue'
import { useAuth } from '@/composables/useAuth'
import { useMasterStore } from '@/composables/useMasterStore'
import { usePermission } from '@/composables/usePermission'
import { useHardDelete } from '@/composables/useHardDelete'
import { useToast } from '@/composables/useToast'
import { useResourcesStore } from '@/stores/resources.store'
import { resources as resourceService } from '@/services/resource.service'
import { api } from '@/services/api'
import { getAssignedTeamDisplay, getJobMemberTechIds } from '@/utils/jobTechnician'
import { formatDeliveryOrderItemsSummary, formatDeliveryOrderItemLabel, getDeliveryOrderItemBadge } from '@/utils/deliveryOrderItems'
import { hasDeliveryHistory, printDeliveryServiceHistory } from '@/utils/printDeliveryHistory'
import { printServiceReport, type ReportType } from '@/utils/printReport'
import type { TableColumn } from '@/types'

const props = defineProps<{ embedded?: boolean }>()
const emit = defineEmits<{ (e: 'count', count: number): void }>()

const toast = useToast()
const { can } = usePermission()
const { currentUser } = useAuth()
const route = useRoute()
const { ensureResourcesLoaded } = useMasterStore()
const store = useMasterStore()
const resources = useResourcesStore()

const rawDeliveryOrders = ref<any[]>([])
const isLoading = ref(false)

async function loadStandaloneData(force = false) {
  isLoading.value = true
  try {
    const res: any = await api.get('/delivery-orders/?limit=200', true, !force)
    const raw = Array.isArray(res?.data)
      ? res.data
      : Array.isArray(res?.data?.items)
        ? res.data.items
        : Array.isArray(res)
          ? res
          : []
    rawDeliveryOrders.value = raw
  } catch (err) {
    console.error('Failed to load standalone data:', err)
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  ensureResourcesLoaded('/customer-service/standalone-service-history')
  void loadStandaloneData()
})

const filterCustomer = ref<string>('all')
const filterCustomerOptions = computed(() => [
  { value: 'all', label: 'Semua Customer' },
  ...((store.customers?.value || []) as any[]).map((c: any) => ({
    value: String(c.id),
    label: c.company_name || c.name || `Customer ${c.id}`,
  })),
])

const filterTechnician = ref<string>('all')
const filterStatus = ref<string>('all')
const filterTechnicianOptions = computed(() => [
  { value: 'all', label: 'Semua Teknisi' },
  { value: 'unassigned', label: 'Belum Ditunjuk / Tanpa Teknisi' },
  ...((store.technicians?.value || []) as any[]).map((t: any) => ({
    value: String(t.id),
    label: t.user?.name || t.name || `Teknisi ${t.id}`,
  })),
])

// Hanya DO mandiri bertipe service (bukan rental/sale/inbound)
const standaloneList = computed(() => {
  const source = rawDeliveryOrders.value.length > 0
    ? rawDeliveryOrders.value
    : ((store.deliveryOrders?.value || []) as any[])
  let list = source.filter(
    (d: any) => String(d?.do_type || '').toLowerCase() === 'service',
  )
  if (filterCustomer.value && filterCustomer.value !== 'all') {
    list = list.filter((d: any) => String(d?.customer_id) === String(filterCustomer.value))
  }
  if (filterTechnician.value && filterTechnician.value !== 'all') {
    if (filterTechnician.value === 'unassigned') {
      list = list.filter((d: any) => !d?.technician_id)
    } else {
      list = list.filter((d: any) => String(d?.technician_id) === String(filterTechnician.value))
    }
  }
  if (filterStatus.value && filterStatus.value !== 'all') {
    list = list.filter((d: any) => {
      const lbl = statusLabel(d).toLowerCase().replace(/ /g, '_')
      return lbl === filterStatus.value
    })
  }
  return list.sort((a: any, b: any) =>
    String(a?.delivery_date || a?.created_at || '').localeCompare(String(b?.delivery_date || b?.created_at || '')),
  )
})

// ── Job Orders yang terkait DO (by delivery_order_id) ──
function findJobOrderForDO(doId: string): any {
  return ((store.jobOrders?.value || []) as any[]).find(
    (jo: any) => jo.delivery_order_id && String(jo.delivery_order_id) === String(doId)
  ) || null
}

// Columns tabel
const columns: TableColumn[] = [
  { key: 'do_number', label: 'No. DO', width: '130px' },
  { key: 'customer_id', label: 'Customer', width: '220px' },
  { key: 'delivery_date', label: 'Tanggal', width: '110px' },
  { key: 'items', label: 'Unit / Product', width: '200px' },
  { key: 'status', label: 'Status', width: '120px' },
  { key: 'notes', label: 'Keterangan / Alasan', width: '220px' },
  { key: 'technician_id', label: 'Teknisi', width: '150px' },
  { key: 'job_order', label: 'Job Order', width: '140px' },
]

function customerName(id: any): string {
  const c: any = store.findCustomer(id)
  return c ? (c.company_name || c.name || '-') : '-'
}
function technicianName(id: any): string {
  const t: any = store.findTechnician(id)
  return t ? (t.user?.name || t.name || '-') : '- (belum ditunjuk)'
}
function isFilled(row: any): boolean {
  return !!(row?.action || row?.is_tested || row?.is_completed || row?.technician_signature || (row?.delivery_order_items || []).length)
}
function statusLabel(row: any): string {
  if (row.status === 'draft') return 'DRAFT'
  if (row.status === 'in_progress') return 'IN PROGRESS'
  if (row.status === 'completed' || row.status === 'delivered') return 'COMPLETED'
  if (isFilled(row)) return 'FILLED'
  return 'PENDING'
}
function statusClass(row: any): string {
  if (row.status === 'draft') return 'badge-secondary'
  if (row.status === 'in_progress') return 'badge-info'
  if (row.status === 'completed' || row.status === 'delivered') return 'badge-success'
  if (isFilled(row)) return 'badge-success'
  return 'badge-warning'
}

function isRowCompleted(row: any): boolean {
  if (!row) return false
  const s = String(row.status || '').toLowerCase()
  if (s === 'completed' || s === 'delivered' || s === 'cancelled') return true
  if (row.is_completed) return true
  if (statusLabel(row) === 'COMPLETED') return true
  const jo = findJobOrderForDO(row.id)
  if (jo && (String(jo.status || '').toLowerCase() === 'completed' || String(jo.status || '').toLowerCase() === 'cancelled')) return true
  return false
}

const itemLookups = {
  findUnit: (id: any) => store.findUnit(id),
  findProduct: (id: any) => store.findProduct(id),
  findBrand: (id: any) => store.findBrand(id),
  findUnitType: (id: any) => (store as any).findUnitType?.(id),
}

function productSummary(row: any): string {
  return formatDeliveryOrderItemsSummary(row, itemLookups, 'Belum diisi teknisi')
}

const customerOptions = computed(() =>
  ((store.customers?.value || []) as any[]).map((c: any) => ({
    value: c.id,
    label: c.company_name || c.name || `Customer ${c.id}`,
  })),
)
const technicianOptions = computed(() => [
  { value: null as any, label: '-- Tanpa penunjukan langsung --' },
  ...((store.technicians?.value || []) as any[]).map((t: any) => ({
    value: t.id,
    label: t.user?.name || t.name || `Teknisi ${t.id}`,
  })),
])
const unitOptions = computed(() =>
  ((store.units?.value || []) as any[]).map((u: any) => ({
    value: String(u.id),
    label: `${u.model || u.name || 'Unit'}${u.serial_no ? ` (${u.serial_no})` : ''}`,
  })),
)
const productOptions = computed(() =>
  ((store.products?.value || []) as any[]).map((p: any) => ({
    value: String(p.id),
    label: p.name || `Product ${p.id}`,
  })),
)
const brandOptions = computed(() => [
  { value: null as any, label: '-- Tanpa Brand (Opsional) --' },
  ...((store.brands?.value || []) as any[]).map((b: any) => ({
    value: String(b.id),
    label: b.name || `Brand ${b.id}`,
  })),
])
const customerCategoryOptions = [
  { value: 'Sell', label: 'Sell — Pengadaan Barang' },
  { value: 'Rental', label: 'Rental — Mesin Fotocopy Sewa' },
  { value: 'Service External', label: 'Service External — Hanya Service di Kita' },
]

interface StandaloneFormItem {
  id?: string
  kind: 'unit' | 'product' | 'manual'
  brand_id: string | null
  unit_id: string | null
  product_id: string | null
  model: string
  serial_no: string
  customer_category: string
  qty: number
  remarks: string
}

// ══════════════════════════════════════════════════
// MODAL ADD / EDIT
// ══════════════════════════════════════════════════
const showModal = ref(false)
const editingItem = ref<any>(null)
const isSaving = ref(false)

const form = reactive({
  customer_id: null as any,
  customer_category: 'Sell' as string,
  project_name: '',
  delivery_address: '',
  recipient_name: '',
  recipient_phone: '',
  delivery_date: new Date().toISOString().slice(0, 10),
  technician_id: null as any,
  notes: '',
  items: [] as StandaloneFormItem[],
})
const removedItemIds = ref<string[]>([])

const batchAdd = reactive({
  kind: 'product' as 'product' | 'unit' | 'manual',
  customer_category: 'Sell' as string,
  brand_id: null as string | null,
  product_ids: [] as string[],
  unit_ids: [] as string[],
  manual_lines: '',
})

function addBatchItems() {
  const cat = batchAdd.customer_category || form.customer_category || 'Sell'
  if (batchAdd.kind === 'product') {
    if (!batchAdd.product_ids.length) {
      toast.warning('Pilih minimal 1 produk terlebih dahulu.')
      return
    }
    for (const pid of batchAdd.product_ids) {
      form.items.push({
        kind: 'product',
        brand_id: null,
        unit_id: null,
        product_id: String(pid),
        model: '',
        serial_no: '',
        customer_category: cat,
        qty: 1,
        remarks: '',
      })
    }
    batchAdd.product_ids = []
  } else if (batchAdd.kind === 'unit') {
    if (!batchAdd.unit_ids.length) {
      toast.warning('Pilih minimal 1 unit terlebih dahulu.')
      return
    }
    for (const uid of batchAdd.unit_ids) {
      form.items.push({
        kind: 'unit',
        brand_id: null,
        unit_id: String(uid),
        product_id: null,
        model: '',
        serial_no: '',
        customer_category: cat,
        qty: 1,
        remarks: '',
      })
    }
    batchAdd.unit_ids = []
  } else {
    const lines = batchAdd.manual_lines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.length) {
      toast.warning('Ketik minimal 1 baris nama/model produk.')
      return
    }
    for (const line of lines) {
      const parts = line.split('|').map((p) => p.trim())
      const model = parts[0] || ''
      const serial_no = parts[1] || ''
      const qty = Math.max(1, Number(parts[2]) || 1)
      if (!model) continue
      form.items.push({
        kind: 'manual',
        brand_id: batchAdd.brand_id || null,
        unit_id: null,
        product_id: null,
        model,
        serial_no,
        customer_category: cat,
        qty,
        remarks: '',
      })
    }
    batchAdd.manual_lines = ''
  }
}

function resolveFormItemLabel(it: StandaloneFormItem): string {
  if (it.kind === 'product' && it.product_id) {
    const p = productOptions.value.find((o) => o.value === String(it.product_id))
    return p?.label || `Product #${it.product_id}`
  }
  if (it.kind === 'unit' && it.unit_id) {
    const u = unitOptions.value.find((o) => o.value === String(it.unit_id))
    return u?.label || `Unit #${it.unit_id}`
  }
  const b = it.brand_id ? brandOptions.value.find((o) => o.value === String(it.brand_id))?.label : ''
  return b ? `${b} — ${it.model}` : it.model
}

function addFormItem() {
  const prev = form.items[form.items.length - 1]
  form.items.push({
    kind: prev?.kind || 'product',
    brand_id: prev?.brand_id || null,
    unit_id: null,
    product_id: null,
    model: '',
    serial_no: '',
    customer_category: prev?.customer_category || form.customer_category || 'Sell',
    qty: 1,
    remarks: '',
  })
}

function removeFormItem(index: number) {
  const removed = form.items[index]
  if (removed?.id) {
    removedItemIds.value.push(String(removed.id))
  }
  form.items.splice(index, 1)
}

watch(
  () => form.customer_id,
  (cid) => {
    if (editingItem.value || !cid) return
    const cust: any = ((store.customers?.value || []) as any[]).find((c: any) => String(c.id) === String(cid))
    if (cust) {
      if (!form.delivery_address) form.delivery_address = cust.address || ''
      if (!form.recipient_name) form.recipient_name = cust.pic_name || cust.company_name || cust.name || ''
      if (!form.recipient_phone) form.recipient_phone = cust.phone || ''
    }
  }
)

function resetForm() {
  Object.assign(form, {
    customer_id: null,
    customer_category: 'Sell',
    project_name: '',
    delivery_address: '',
    recipient_name: '',
    recipient_phone: '',
    delivery_date: new Date().toISOString().slice(0, 10),
    technician_id: null,
    notes: '',
    items: [],
  })
  removedItemIds.value = []
}

function openAdd() {
  editingItem.value = null
  resetForm()
  showModal.value = true
}

function openEdit(row: any) {
  editingItem.value = row
  Object.assign(form, {
    customer_id: row.customer_id || null,
    customer_category: row.customer_category || row.customer?.category || 'Stand Alone',
    project_name: row.project_name || '',
    delivery_address: row.delivery_address || '',
    recipient_name: row.recipient_name || '',
    recipient_phone: row.recipient_phone || '',
    delivery_date: row.delivery_date ? String(row.delivery_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
    technician_id: row.technician_id || null,
    notes: row.notes || row.problem || '',
    items: ((row.delivery_order_items || []) as any[]).map((it: any) => ({
      id: it.id ? String(it.id) : undefined,
      kind: it.unit_id ? 'unit' : it.product_id ? 'product' : 'manual',
      brand_id: it.brand_id ? String(it.brand_id) : null,
      unit_id: it.unit_id ? String(it.unit_id) : null,
      product_id: it.product_id ? String(it.product_id) : null,
      model: it.model || it.description || '',
      serial_no: it.serial_no || '',
      customer_category: it.customer_category || row.customer_category || 'Sell',
      qty: Number(it.qty) || 1,
      remarks: it.remarks || '',
    })),
  })
  removedItemIds.value = []
  showModal.value = true
}

async function handleSubmit() {
  if (!form.customer_id) {
    toast.warning('Pilih customer dulu.')
    return
  }
  if (!form.delivery_date) {
    toast.warning('Tanggal wajib diisi.')
    return
  }
  isSaving.value = true
  try {
    if (editingItem.value) {
      const payload: any = {
        customer_id: form.customer_id,
        customer_category: form.customer_category,
        project_name: form.project_name,
        delivery_address: form.delivery_address,
        recipient_name: form.recipient_name,
        recipient_phone: form.recipient_phone,
        delivery_date: form.delivery_date ? `${form.delivery_date}T00:00:00Z` : undefined,
        notes: form.notes,
      }
      if (!isRowCompleted(editingItem.value)) {
        payload.technician_id = form.technician_id
      }
      await resources.update('deliveryOrders', String(editingItem.value.id), payload)
      const doId = String(editingItem.value.id)

      for (const delId of removedItemIds.value) {
        try {
          await resources.remove('deliveryOrderItems', delId)
        } catch {}
      }
      for (const it of form.items) {
        const itemPayload: any = {
          delivery_order_id: doId,
          customer_category: it.customer_category || form.customer_category || 'Sell',
          qty: Math.max(1, Number(it.qty) || 1),
          remarks: it.remarks || '',
        }
        if (it.kind === 'unit' && it.unit_id) {
          itemPayload.unit_id = it.unit_id
        } else if (it.kind === 'product' && it.product_id) {
          itemPayload.product_id = it.product_id
        } else if (it.model.trim()) {
          itemPayload.brand_id = it.brand_id || undefined
          itemPayload.model = it.model.trim()
          itemPayload.description = it.model.trim()
          itemPayload.serial_no = it.serial_no.trim()
        } else {
          continue
        }
        if (it.id) {
          await resources.update('deliveryOrderItems', String(it.id), itemPayload)
        } else {
          await resources.create('deliveryOrderItems', itemPayload)
        }
      }

      // Jika ada Job Order terhubung dan teknisi diubah, sinkronkan ke Job Order
      if (form.technician_id && !isRowCompleted(editingItem.value)) {
        const linkedJO = findJobOrderForDO(editingItem.value.id)
        if (linkedJO) {
          try {
            await api.patch(`/job-orders/${linkedJO.id}`, { technician_id: form.technician_id })
          } catch {}
        }
      }
      toast.success('Customer detail diperbarui.')
    } else {
      const cust = ((store.customers?.value || []) as any[]).find((c: any) => String(c.id) === String(form.customer_id))
      const createdRes: any = await resources.create('deliveryOrders', {
        do_type: 'service',
        status: 'pending',
        customer_id: form.customer_id,
        customer_category: form.customer_category || 'Sell',
        project_name: form.project_name,
        delivery_address: form.delivery_address,
        recipient_name: form.recipient_name || cust?.pic_name || cust?.company_name || '',
        recipient_phone: form.recipient_phone || cust?.phone || '',
        delivery_date: form.delivery_date ? `${form.delivery_date}T00:00:00Z` : new Date().toISOString(),
        technician_id: form.technician_id,
        notes: form.notes,
        customer_signature: cust?.signature || '',
        customer_name: cust?.pic_name || cust?.company_name || cust?.name || '',
      })
      const createdDoId = createdRes?.data?.data?.id || createdRes?.data?.id || createdRes?.id
      if (createdDoId && form.items.length > 0) {
        for (const it of form.items) {
          const itemPayload: any = {
            delivery_order_id: String(createdDoId),
            customer_category: it.customer_category || form.customer_category || 'Sell',
            qty: Math.max(1, Number(it.qty) || 1),
            remarks: it.remarks || '',
          }
          if (it.kind === 'unit' && it.unit_id) {
            itemPayload.unit_id = it.unit_id
          } else if (it.kind === 'product' && it.product_id) {
            itemPayload.product_id = it.product_id
          } else if (it.model.trim()) {
            itemPayload.brand_id = it.brand_id || undefined
            itemPayload.model = it.model.trim()
            itemPayload.description = it.model.trim()
            itemPayload.serial_no = it.serial_no.trim()
          } else {
            continue
          }
          await resources.create('deliveryOrderItems', itemPayload)
        }
      }
      toast.success('Form service history baru dibuat.')
    }
    await loadStandaloneData()
    void store.refreshOnly(['deliveryOrders', 'jobOrders', 'technicians', 'customers'])
    showModal.value = false
  } catch (err: any) {
    toast.error(err?.message || 'Gagal menyimpan.')
  } finally {
    isSaving.value = false
  }
}

// ══════════════════════════════════════════════════
// MODAL ASSIGN → BUAT JOB ORDER
// ══════════════════════════════════════════════════
const showAssignModal = ref(false)
const assigningRow = ref<any>(null)
const isAssigning = ref(false)
const assignInitial = ref({
  technician_id: '',
  member_technician_ids: [] as string[],
  scheduled_date: '',
  instructions: '',
})

function getStandaloneTeam(row: any) {
  const linkedJO = findJobOrderForDO(row.id)
  const target = linkedJO
    ? { ...row, technician_id: row.technician_id || linkedJO.technician_id, member_technician_ids: linkedJO.member_technician_ids, job_order_technicians: linkedJO.job_order_technicians }
    : row
  return getAssignedTeamDisplay(target, store.findTechnician)
}

function openAssign(row: any) {
  if (isRowCompleted(row)) {
    toast.warning('Pekerjaan ini sudah selesai (Completed) dan tidak dapat di-assign lagi.')
    return
  }
  assigningRow.value = row
  const linkedJO = findJobOrderForDO(row.id)
  assignInitial.value = {
    technician_id: (row.technician_id || linkedJO?.technician_id) ? String(row.technician_id || linkedJO?.technician_id) : '',
    member_technician_ids: linkedJO ? getJobMemberTechIds(linkedJO) : [],
    scheduled_date: linkedJO?.scheduled_date || row.delivery_date || '',
    instructions: linkedJO?.instructions || row.notes || row.project_name || '',
  }
  showAssignModal.value = true
}

async function handleAssignSubmit(payload: AssignSubmitPayload) {
  if (!assigningRow.value) return
  if (isRowCompleted(assigningRow.value)) {
    toast.error('Pekerjaan ini sudah selesai (Completed) dan tidak dapat di-assign lagi.')
    showAssignModal.value = false
    return
  }
  isAssigning.value = true
  try {
    const row = assigningRow.value

    await api.patch(`/delivery-orders/${row.id}`, {
      technician_id: payload.technician_id,
    })

    const existingJO = findJobOrderForDO(row.id)
    if (existingJO) {
      await api.patch(`/job-orders/${existingJO.id}`, {
        technician_id: payload.technician_id,
        member_technician_ids: payload.member_technician_ids,
        scheduled_date: payload.scheduled_date,
        instructions: payload.instructions,
        assigner_name: currentUser.value?.name || undefined,
      })
      toast.success('Teknisi berhasil di-re-assign.')
    } else {
      await api.post('/job-orders', {
        job_order_no: `JO-${Date.now().toString().slice(-6)}`,
        delivery_order_id: row.id,
        technician_id: payload.technician_id,
        member_technician_ids: payload.member_technician_ids,
        job_type: 'delivery',
        scheduled_date: payload.scheduled_date,
        instructions: payload.instructions,
        assigner_name: currentUser.value?.name || undefined,
        status: 'assigned',
      })
      toast.success('Teknisi berhasil di-assign.')
    }

    await loadStandaloneData()
    void store.refreshOnly(['deliveryOrders', 'jobOrders', 'technicians'])
    showAssignModal.value = false
  } catch (err: any) {
    toast.error(err?.message || 'Gagal meng-assign teknisi.')
  } finally {
    isAssigning.value = false
  }
}

// ══════════════════════════════════════════════════
// MODAL DELETE (SOFT DELETE) & HARD DELETE (SUPERADMIN)
// ══════════════════════════════════════════════════
const showDelete = ref(false)
const deletingItem = ref<any>(null)

function openDelete(row: any) {
  deletingItem.value = row
  showDelete.value = true
}

async function handleDelete() {
  if (!deletingItem.value) return
  try {
    // Hapus juga Job Order terkait jika ada
    const linkedJO = findJobOrderForDO(deletingItem.value.id)
    if (linkedJO) {
      try {
        await resources.remove('jobOrders', String(linkedJO.id))
      } catch {}
    }
    await resources.remove('deliveryOrders', String(deletingItem.value.id))
    await loadStandaloneData()
    void store.refreshOnly(['deliveryOrders', 'jobOrders'])
    toast.success('Service history dihapus.')
  } catch (err: any) {
    toast.error(err?.message || 'Gagal menghapus.')
  } finally {
    showDelete.value = false
    deletingItem.value = null
  }
}

const hardDelete = useHardDelete(
  async (id: string) => {
    const linkedJO = findJobOrderForDO(id)
    if (linkedJO) {
      try {
        await resourceService.jobOrders.hardRemove(String(linkedJO.id))
      } catch {}
    }
    await resourceService.deliveryOrders.hardRemove(id)
  },
  async () => {
    await loadStandaloneData()
    void store.refreshOnly(['deliveryOrders', 'jobOrders'])
  },
  'delivery_order',
)

// ══════════════════════════════════════════════════
// DETAIL & PRINT
// ══════════════════════════════════════════════════
const showDetailModal = ref(false)
const detailItem = ref<any>(null)

async function openDetail(row: any) {
  detailItem.value = row
  showDetailModal.value = true
  try {
    const res: any = await api.get(`/delivery-orders/${row.id}`)
    const full = res.data?.data ?? res.data
    if (full && detailItem.value?.id === row.id) {
      detailItem.value = full
    }
  } catch (e) {
    console.warn('Failed to fetch full DO:', e)
  }
}

const printModalOpen = ref(false)
const printType = ref<ReportType | 'all'>('all')
const printTarget = ref<any>(null)

const printTypeOptions = [
  { value: 'all', label: 'Semua Form (Lengkap)' },
  { value: 'technical', label: 'Technical Report Form' },
  { value: 'history', label: 'Service History Form' },
  { value: 'copier', label: 'Copier Service Report' },
]

function handlePrint(row: any) {
  printTarget.value = row
  printType.value = 'all'
  printModalOpen.value = true
}

async function handleConfirmPrint() {
  if (printTarget.value) {
    let printItem = printTarget.value
    if (!printItem.customer_signature || !printItem.technician_signature || printItem.customer_signature === 'signed' || printItem.photo_before === 'has_photo') {
      try {
        const res: any = await api.get(`/delivery-orders/${printItem.id}`)
        printItem = res.data?.data ?? res.data ?? printTarget.value
      } catch (e) {
        console.warn('Failed to fetch full DO details for printing:', e)
      }
    }
    printServiceReport(printItem, printType.value === 'all' ? undefined : (printType.value as ReportType))
  }
  printModalOpen.value = false
}

// ══════════════════════════════════════════════════
// EXPORT EXCEL & PDF
// ══════════════════════════════════════════════════
async function exportExcel() {
  if (!standaloneList.value.length) {
    toast.error('Tidak ada data untuk diexport.')
    return
  }
  const XLSX = await import('xlsx')
  const rows = standaloneList.value.map((d: any) => {
    const linkedJO = findJobOrderForDO(d.id)
    return {
      'No. DO': d.do_number || '-',
      'Customer': customerName(d.customer_id),
      'Unit / Product': productSummary(d),
      'Tanggal': d.delivery_date ? new Date(d.delivery_date).toLocaleDateString('en-GB') : '-',
      'Teknisi': technicianName(d.technician_id),
      'Job Order': linkedJO ? linkedJO.job_order_no : '-',
      'Problem': d.problem || d.notes || '-',
      'Action': d.action || '-',
      'Status': String(d.status || '-').toUpperCase().replace('_', ' ')
    }
  })
  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Service History')
  const custName = filterCustomer.value ? `_${customerName(filterCustomer.value).replace(/[^a-zA-Z0-9]/g, '_')}` : ''
  XLSX.writeFile(wb, `Service_History${custName}_${Date.now()}.xlsx`)
}

async function exportPdf() {
  if (!standaloneList.value.length) {
    toast.error('Tidak ada data untuk diexport.')
    return
  }
  const { default: html2pdf } = await import('html2pdf.js')
  const custName = filterCustomer.value ? customerName(filterCustomer.value) : 'Semua Customer'
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2 style="margin-bottom: 4px;">Laporan Service History Mandiri</h2>
      <p style="color: #666; margin-top: 0; font-size: 13px;">Customer: <strong>${custName}</strong> | Tanggal Export: ${new Date().toLocaleDateString('en-GB')}</p>
      <table style="width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 12px;">
        <thead>
          <tr style="background: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">No. DO</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Tanggal</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Customer</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Unit / Product</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Problem</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Action</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Teknisi</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Job Order</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #e2e8f0;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${standaloneList.value.map((d: any) => {
            const linkedJO = findJobOrderForDO(d.id)
            return `
            <tr>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${d.do_number || '-'}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${d.delivery_date ? new Date(d.delivery_date).toLocaleDateString('en-GB') : '-'}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${customerName(d.customer_id)}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${productSummary(d)}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${d.problem || d.notes || '-'}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${d.action || '-'}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${technicianName(d.technician_id)}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${linkedJO ? linkedJO.job_order_no : '-'}</td>
              <td style="padding: 8px; border: 1px solid #e2e8f0;">${String(d.status || '-').toUpperCase().replace('_', ' ')}</td>
            </tr>
          `}).join('')}
        </tbody>
      </table>
    </div>
  `
  const opt = {
    margin: 0.3,
    filename: `Service_History_${Date.now()}.pdf`,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2 },
    jsPDF: { unit: 'in', format: 'a4', orientation: 'landscape' }
  }
  html2pdf().set(opt).from(htmlContent).save()
}

watch(
  () => standaloneList.value.length,
  (len) => emit('count', len),
  { immediate: true },
)

defineExpose({ openAdd, exportPdf, exportExcel })
</script>

<template>
  <div class="standalone-page">
    <PageHeader
      v-if="!props.embedded"
      title="Service History Mandiri"
      button-label="Buat Form Baru"
      permission="delivery_order:create"
      @add="openAdd"
    >
      <template #actions>
       
        <button class="btn btn-outline btn-header-action" @click="exportPdf">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
          Export PDF
        </button>
        <button class="btn btn-outline btn-header-action" @click="exportExcel">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="17"></line><line x1="16" y1="13" x2="8" y2="17"></line></svg>
          Export Excel
        </button>
      </template>
    </PageHeader>
    <div v-else style="display: none"></div>



    <div class="filter-bar mb-4">
      <div class="filter-item">
        <span class="filter-label">Filter Customer:</span>
        <CustomSelect v-model="filterCustomer" :options="filterCustomerOptions" class="form-select flex-1" />
      </div>
      <div class="filter-item">
        <span class="filter-label">Filter Teknisi:</span>
        <CustomSelect v-model="filterTechnician" :options="filterTechnicianOptions" class="form-select flex-1" />
      </div>
      <div class="filter-item">
        <span class="filter-label">Filter Status:</span>
        <CustomSelect v-model="filterStatus" :options="filterStatusOptions" class="form-select flex-1" />
      </div>
    </div>

    <!-- Wide table container with horizontal scroll support -->
    <div class="standalone-table-card">
      <DataTable :columns="columns" :data="standaloneList" :loading="isLoading" search-placeholder="Cari customer, DO, atau tanggal..." maxHeight="calc(100vh - 430px)">
        <template #cell-do_number="{ value }">
          <span class="badge badge-secondary font-mono">{{ value || '-' }}</span>
        </template>
        <template #cell-customer_id="{ value, row }">
          <div class="font-medium">{{ customerName(value) }}</div>
          <div class="text-xs text-muted" v-if="row.delivery_address">{{ row.delivery_address }}</div>
        </template>
        <template #cell-delivery_date="{ value }">
          <span class="text-nowrap">{{ value ? new Date(value).toLocaleDateString('en-GB') : '-' }}</span>
        </template>
        <template #cell-items="{ row }">
          <div class="text-xs product-summary-link" @click="openDetail(row)" :title="productSummary(row)">
            {{ productSummary(row) }}
          </div>
        </template>
        <template #cell-status="{ row }">
          <span class="badge" :class="statusClass(row)">
            {{ statusLabel(row) }}
          </span>
        </template>
        <template #cell-notes="{ row }">
          <div class="text-xs" :title="row.problem || row.notes || '-'" style="max-width: 220px; line-height: 1.4;">
            <div v-if="row.problem" class="font-medium" style="color: var(--color-text);">
              {{ row.problem }}
            </div>
            <div v-if="row.notes && row.notes !== row.problem" class="text-muted" :class="{ 'mt-1': !!row.problem }">
              {{ row.notes }}
            </div>
            <div v-if="!row.problem && !row.notes">
              <span v-if="statusLabel(row) === 'PENDING'" class="text-warning italic" style="font-size: 11px;">
                {{ row.technician_id ? 'Menunggu pengerjaan teknisi' : 'Belum ditunjuk teknisi' }}
              </span>
              <span v-else class="text-muted italic">—</span>
            </div>
          </div>
        </template>
        <template #cell-technician_id="{ row }">
          <template v-if="getStandaloneTeam(row).leadName">
            <div style="display: flex; flex-direction: column; gap: 2px;">
              <template v-if="getStandaloneTeam(row).memberNames.length > 0">
                <span style="font-weight: 600; font-size: 12px;">Kepala: {{ getStandaloneTeam(row).leadName }}</span>
                <span style="font-size: 11px; color: var(--color-text-muted);">
                  Anggota ({{ getStandaloneTeam(row).memberNames.length }}): {{ getStandaloneTeam(row).memberNames.join(', ') }}
                </span>
              </template>
              <span v-else style="font-weight: 600; font-size: 12px;">{{ getStandaloneTeam(row).leadName }}</span>
            </div>
          </template>
          <span v-else class="text-muted" style="font-size: 12px; font-style: italic;">Belum ditugaskan</span>
        </template>
        <template #cell-job_order="{ row }">
          <template v-if="findJobOrderForDO(row.id)">
            <span class="badge badge-primary jo-badge">
              {{ findJobOrderForDO(row.id).job_order_no }}
            </span>
            <div class="text-xs text-muted">
              {{ String(findJobOrderForDO(row.id).status || '').toUpperCase().replace('_', ' ') }}
            </div>
          </template>
          <span v-else class="text-xs text-muted">—</span>
        </template>
        <template #actions="{ row }">
          <div class="action-buttons">
            <button class="action-btn" @click="openDetail(row)" title="Detail">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button v-if="can('delivery_order:update')" class="action-btn" @click="openEdit(row)" title="Edit">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button v-if="(can('job_order:create') || can('delivery_order:update')) && !isRowCompleted(row)" class="action-btn" style="color: var(--color-primary); border-color: transparent;" @click="openAssign(row)" :title="findJobOrderForDO(row.id) ? 'Re-assign' : 'Assign'">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="20" y1="8" x2="20" y2="14"></line><line x1="23" y1="11" x2="17" y2="11"></line></svg>
            </button>
            <button v-if="can('delivery_order:read') && (row.status !== 'pending' || hasDeliveryHistory(row))" class="action-btn" @click="handlePrint(row)" title="Print">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            </button>
            <button v-if="can('delivery_order:delete')" class="action-btn" style="color: var(--color-danger);" @click="openDelete(row)" title="Hapus">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
            <button v-if="hardDelete.isSuperadmin" class="action-btn" style="color: #7f1d1d;" @click="hardDelete.open(row)" title="Hard Delete">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"></path></svg>
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- ═══ MODAL ADD / EDIT ═══ -->
    <FormModal :open="showModal" :title="editingItem ? 'Edit Customer Detail & Produk' : 'Buat Service History Mandiri'" max-width="760px" @close="showModal = false" @submit="handleSubmit">
      <div class="section-title">Customer Detail — diisi CS</div>
      <div class="form-group">
        <label class="form-label">Company Name <span class="text-danger">*</span></label>
        <CustomSelect v-model="form.customer_id" :options="customerOptions" placeholder="-- Pilih Customer (Nama Perusahaan Lengkap) --" class="form-select" />
        <span class="form-hint" style="font-size: 11px; color: var(--color-text-muted);">Gunakan nama perusahaan selengkap-lengkapnya, misal: Badan Perencanaan Pembangunan Daerah Kota Batam (Bappeda Kota Batam).</span>
      </div>
      <div class="form-group">
        <label class="form-label">Project Name</label>
        <input v-model="form.project_name" type="text" class="form-input" placeholder="Contoh: Pengadaan Printer" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Customer Type</label>
          <CustomSelect v-model="form.customer_category" :options="customerCategoryOptions" placeholder="-- Pilih Customer Type --" class="form-select" />
          <span class="form-hint" style="font-size: 11px; color: var(--color-text-muted);">
            Menjelaskan tipe barang yang diantar (Sell / Rental / Service External).
          </span>
        </div>
        <div class="form-group">
          <label class="form-label">Tanggal <span class="text-danger">*</span></label>
          <input v-model="form.delivery_date" type="date" class="form-input" required />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Alamat Customer / Lokasi Penempatan</label>
        <textarea v-model="form.delivery_address" class="form-textarea" rows="2" placeholder="Alamat lengkap customer & lokasi penempatan (misal: di lain tempat / rumah dinas)..."></textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Personal In Charge (Nama PIC)</label>
          <input v-model="form.recipient_name" type="text" class="form-input" placeholder="Nama PIC (bukan nama penerima barang)" />
        </div>
        <div class="form-group">
          <label class="form-label">Telepon (No. PIC)</label>
          <input v-model="form.recipient_phone" type="text" class="form-input" placeholder="08xx..." />
        </div>
      </div>
      <div class="form-group" v-if="!isRowCompleted(editingItem)">
        <label class="form-label">Teknisi (opsional, atau gunakan tombol Assign)</label>
        <CustomSelect v-model="form.technician_id" :options="technicianOptions" placeholder="-- Tanpa penunjukan langsung --" class="form-select" />
        <span class="form-hint">Dapat di-assign langsung nanti melalui tombol "Assign" di tabel.</span>
      </div>
      <div class="form-group">
        <label class="form-label">Keterangan / Keluhan Awal / Alasan Pending</label>
        <textarea v-model="form.notes" class="form-textarea" rows="2" placeholder="Keluhan dari customer, alasan pending, atau catatan pekerjaan..."></textarea>
      </div>
      <div class="section-title" style="display: flex; justify-content: space-between; align-items: center; margin-top: 14px;">
        <span>Produk / Unit (Opsional — pilih banyak sekaligus &amp; bisa beda kategori)</span>
      </div>
      <div style="border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 10px; margin-bottom: 10px; background: var(--color-bg-secondary, #f8fafc);">
        <div class="form-row" style="margin-bottom: 8px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label">Kategori untuk batch ini</label>
            <CustomSelect v-model="batchAdd.customer_category" :options="customerCategoryOptions" placeholder="-- Pilih Kategori --" class="form-select" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label">Sumber Data</label>
            <select v-model="batchAdd.kind" class="form-input">
              <option value="product">Produk DB (Pilih Banyak)</option>
              <option value="unit">Unit DB (Pilih Banyak)</option>
              <option value="manual">Input Manual (Banyak Baris)</option>
            </select>
          </div>
        </div>
        <div v-if="batchAdd.kind === 'product'" style="display: flex; gap: 8px; align-items: flex-end;">
          <div class="form-group" style="flex: 1; margin-bottom: 0;">
            <CustomSelect v-model="batchAdd.product_ids" :options="productOptions" placeholder="-- Pilih 1 atau banyak produk sekaligus --" :searchable="true" :multiple="true" class="form-select" />
          </div>
          <button type="button" class="btn btn-sm btn-primary" @click="addBatchItems">+ Tambahkan ({{ batchAdd.product_ids.length }})</button>
        </div>
        <div v-else-if="batchAdd.kind === 'unit'" style="display: flex; gap: 8px; align-items: flex-end;">
          <div class="form-group" style="flex: 1; margin-bottom: 0;">
            <CustomSelect v-model="batchAdd.unit_ids" :options="unitOptions" placeholder="-- Pilih 1 atau banyak unit sekaligus --" :searchable="true" :multiple="true" class="form-select" />
          </div>
          <button type="button" class="btn btn-sm btn-primary" @click="addBatchItems">+ Tambahkan ({{ batchAdd.unit_ids.length }})</button>
        </div>
        <div v-else>
          <div class="form-row" style="margin-bottom: 6px;">
            <div class="form-group" style="flex: 1; margin-bottom: 0;">
              <label class="form-label">Brand (dipertahankan untuk batch berikutnya)</label>
              <CustomSelect v-model="batchAdd.brand_id" :options="brandOptions" placeholder="-- Pilih Brand (Opsional) --" :searchable="true" class="form-select" />
            </div>
          </div>
          <div style="display: flex; gap: 8px; align-items: flex-end;">
            <div class="form-group" style="flex: 1; margin-bottom: 0;">
              <textarea
                v-model="batchAdd.manual_lines"
                class="form-textarea"
                rows="3"
                placeholder="Ketik 1 produk per baris (opsional format: Nama/Model | SN | Qty)&#10;Contoh:&#10;Speaker Pasif Baretone | SN001 | 2&#10;Mixer Yamaha MG10XU"
              ></textarea>
            </div>
            <button type="button" class="btn btn-sm btn-primary" @click="addBatchItems">+ Tambahkan</button>
          </div>
        </div>
      </div>

      <div v-if="form.items.length === 0" class="text-xs text-muted" style="margin-bottom: 8px;">
        Belum ada produk ditambahkan (opsional, bisa juga diisi teknisi nanti).
      </div>
      <div v-else style="border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow-x: auto; margin-bottom: 10px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: var(--color-bg-secondary, #f1f5f9); text-align: left;">
              <th style="padding: 6px 8px; width: 28px;">#</th>
              <th style="padding: 6px 8px; width: 140px;">Kategori</th>
              <th style="padding: 6px 8px;">Produk / Unit</th>
              <th style="padding: 6px 8px; width: 110px;">SN</th>
              <th style="padding: 6px 8px; width: 64px;">Qty</th>
              <th style="padding: 6px 8px; width: 130px;">Catatan</th>
              <th style="padding: 6px 8px; width: 36px;"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(it, idx) in form.items" :key="it.id || idx" style="border-top: 1px solid var(--color-border);">
              <td style="padding: 4px 8px;">{{ idx + 1 }}</td>
              <td style="padding: 4px 6px;">
                <select v-model="it.customer_category" class="form-input" style="padding: 4px 6px; font-size: 12px;">
                  <option value="Sell">Sell</option>
                  <option value="Rental">Rental</option>
                  <option value="Service External">Service External</option>
                </select>
              </td>
              <td style="padding: 4px 6px;">
                <input v-if="it.kind === 'manual'" v-model="it.model" type="text" class="form-input" style="padding: 4px 6px; font-size: 12px;" />
                <span v-else style="font-weight: 500;">{{ resolveFormItemLabel(it) }}</span>
              </td>
              <td style="padding: 4px 6px;">
                <input v-if="it.kind === 'manual'" v-model="it.serial_no" type="text" class="form-input" style="padding: 4px 6px; font-size: 12px;" placeholder="-" />
                <span v-else class="text-muted">—</span>
              </td>
              <td style="padding: 4px 6px;">
                <input v-model.number="it.qty" type="number" min="1" class="form-input" style="padding: 4px 6px; font-size: 12px; text-align: center;" />
              </td>
              <td style="padding: 4px 6px;">
                <input v-model="it.remarks" type="text" class="form-input" style="padding: 4px 6px; font-size: 12px;" placeholder="Catatan..." />
              </td>
              <td style="padding: 4px 6px; text-align: center;">
                <button type="button" class="btn btn-xs btn-outline btn-danger" @click="removeFormItem(idx)" title="Hapus">×</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="showModal = false">Batal</button>
        <button type="button" class="btn btn-primary" :disabled="isSaving" @click="handleSubmit">
          {{ isSaving ? 'Menyimpan...' : (editingItem ? 'Simpan Customer Detail' : 'Buat Form') }}
        </button>
      </template>
    </FormModal>

    <AssignTechnicianModal
      :open="showAssignModal"
      :title="findJobOrderForDO(assigningRow?.id)?.technician_id || assigningRow?.technician_id ? 'Re-assign Teknisi' : 'Assign Teknisi'"
      :summary-lines="assigningRow ? [
        { label: 'No. DO', value: assigningRow.do_number || '-' },
        { label: 'Customer', value: customerName(assigningRow.customer_id) },
        ...(assigningRow.delivery_address ? [{ label: 'Alamat', value: assigningRow.delivery_address }] : []),
      ] : []"
      :technicians="store.technicians?.value || []"
      :initial-lead-id="assignInitial.technician_id"
      :initial-member-ids="assignInitial.member_technician_ids"
      :initial-scheduled-date="assignInitial.scheduled_date"
      :initial-instructions="assignInitial.instructions"
      :loading="isAssigning"
      @close="showAssignModal = false"
      @submit="handleAssignSubmit"
    />

    <!-- ═══ MODAL DELETE (SOFT DELETE) ═══ -->
    <ConfirmDialog
      :open="showDelete"
      title="Hapus Service History"
      :message="`Apakah Anda yakin ingin menghapus '${deletingItem?.do_number || ''}'? Jika ada Job Order terkait, Job Order juga akan dihapus.`"
      confirm-label="Hapus"
      variant="danger"
      @close="showDelete = false"
      @confirm="handleDelete"
    />

    <!-- ═══ MODAL HARD DELETE (SUPERADMIN) ═══ -->
    <HardDeleteDialog
      :open="hardDelete.show"
      title="Hapus Permanen Service History"
      :item-label="hardDelete.expected"
      :expected="hardDelete.expected"
      :confirm-valid="hardDelete.confirmed"
      @update:input="hardDelete.input = $event"
      @confirm="hardDelete.confirm"
      @close="hardDelete.close"
    />

    <!-- ═══ MODAL DETAIL ═══ -->
    <FormModal :open="showDetailModal" title="Detail Pekerjaan Teknisi" max-width="500px" @close="showDetailModal = false">
      <div v-if="detailItem" class="detail-content">
        <div class="info-group">
          <label>Unit / Product ({{ (detailItem.delivery_order_items || []).length }}):</label>
          <div v-if="(detailItem.delivery_order_items || []).length > 0" style="display: flex; flex-direction: column; gap: 6px; margin-top: 4px;">
            <div
              v-for="(it, idx) in detailItem.delivery_order_items"
              :key="it.id || idx"
              style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 10px; background: var(--color-surface-sunken, #f8fafc); border: 1px solid var(--color-border-light); border-radius: 6px; font-size: 13px;"
            >
              <span
                class="badge"
                :style="getDeliveryOrderItemBadge(it).isUnit
                  ? 'background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font-size: 10px;'
                  : 'background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; font-size: 10px;'"
              >
                {{ getDeliveryOrderItemBadge(it).label }}
              </span>
              <span style="font-weight: 500;">{{ formatDeliveryOrderItemLabel(it, itemLookups) }}</span>
              <span class="text-muted">x{{ it.qty || 1 }}</span>
              <span v-if="it.remarks" class="text-muted">— {{ it.remarks }}</span>
            </div>
          </div>
          <div v-else style="font-weight: 500;">Belum diisi teknisi</div>
        </div>
        <div class="info-group mt-sm">
          <label>Problem / Kendala:</label>
          <div class="box">{{ detailItem.problem || '-' }}</div>
        </div>
        <div class="info-group mt-sm">
          <label>Action / Repair:</label>
          <div class="box">{{ detailItem.action || '-' }}</div>
        </div>
        <div class="form-row mt-sm">
          <div class="info-group">
            <label>Time In:</label>
            <div style="font-weight: 500;">{{ detailItem.time_in || '-' }}</div>
          </div>
          <div class="info-group">
            <label>Time Out:</label>
            <div style="font-weight: 500;">{{ detailItem.time_out || '-' }}</div>
          </div>
        </div>
        <div class="form-row mt-sm">
          <div class="info-group">
            <label>Tested:</label>
            <div style="font-weight: 500;" :class="detailItem.is_tested ? 'text-success' : ''">{{ detailItem.is_tested ? 'YES' : 'NO' }}</div>
          </div>
          <div class="info-group">
            <label>Completed:</label>
            <div style="font-weight: 500;" :class="detailItem.is_completed ? 'text-success' : ''">{{ detailItem.is_completed ? 'YES' : 'NO' }}</div>
          </div>
        </div>
        <div v-if="detailItem.photo_before || detailItem.photo_progress || detailItem.photo_after" class="form-row mt-sm" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px;">
          <div class="info-group">
            <label>Foto Awal:</label>
            <div v-if="detailItem.photo_before" class="photo-preview">
              <img :src="detailItem.photo_before" alt="Foto Awal" />
            </div>
            <div v-else class="text-muted text-xs">Tidak ada</div>
          </div>
          <div class="info-group">
            <label>Foto Pengerjaan:</label>
            <div v-if="detailItem.photo_progress" class="photo-preview">
              <img :src="detailItem.photo_progress" alt="Foto Pengerjaan" />
            </div>
            <div v-else class="text-muted text-xs">Tidak ada</div>
          </div>
          <div class="info-group">
            <label>Foto Akhir:</label>
            <div v-if="detailItem.photo_after" class="photo-preview">
              <img :src="detailItem.photo_after" alt="Foto Akhir" />
            </div>
            <div v-else class="text-muted text-xs">Tidak ada</div>
          </div>
        </div>
        <div v-if="detailItem.customer_signature || detailItem.technician_signature" class="form-row mt-sm" style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <div class="info-group">
            <label>Tanda Tangan Teknisi:</label>
            <div v-if="detailItem.technician_signature" class="photo-preview" style="background: #fff; padding: 6px; border: 1px solid var(--color-border-light); border-radius: 6px; text-align: center;">
              <img :src="detailItem.technician_signature" alt="TTD Teknisi" style="max-height: 80px; max-width: 100%; object-fit: contain; margin: 0 auto; display: block;" />
              <div class="text-xs text-muted" style="margin-top: 4px; font-weight: 600;">{{ detailItem.technician_name || '-' }}</div>
            </div>
            <div v-else class="text-muted text-xs">Belum ada</div>
          </div>
          <div class="info-group">
            <label>Tanda Tangan Customer:</label>
            <div v-if="detailItem.customer_signature" class="photo-preview" style="background: #fff; padding: 6px; border: 1px solid var(--color-border-light); border-radius: 6px; text-align: center;">
              <img :src="detailItem.customer_signature" alt="TTD Customer" style="max-height: 80px; max-width: 100%; object-fit: contain; margin: 0 auto; display: block;" />
              <div class="text-xs text-muted" style="margin-top: 4px; font-weight: 600;">{{ detailItem.customer_name || '-' }}</div>
            </div>
            <div v-else class="text-muted text-xs">Belum ada</div>
          </div>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn btn-outline" style="width: 100%;" @click="showDetailModal = false">Tutup</button>
      </template>
    </FormModal>

    <!-- ═══ MODAL PRINT ═══ -->
    <FormModal :open="printModalOpen" title="Pilih Format Print" @close="printModalOpen = false" @submit="handleConfirmPrint">
      <div class="form-group">
        <label class="form-label">Tipe Format Report</label>
        <select v-model="printType" class="form-select" aria-label="Tipe Format Report">
          <option v-for="option in printTypeOptions" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </div>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="printModalOpen = false">Batal</button>
        <button type="button" class="btn btn-primary" @click="handleConfirmPrint">Print / Download</button>
      </template>
    </FormModal>
  </div>
</template>

<style scoped>
.standalone-page {
  display: flex;
  flex-direction: column;
}

.btn-header-action {
  display: flex;
  align-items: center;
  gap: 6px;
}

.section-title {
  background: var(--color-primary-surface, #eff6ff);
  color: var(--color-primary, #2563eb);
  font-weight: 700;
  font-size: 13px;
  padding: 8px 12px;
  border-radius: 8px;
  margin-bottom: 12px;
}
.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.form-hint {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--color-text-muted);
}
.info-alert {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 13px;
}
.mb-4 { margin-bottom: 16px; }
.font-medium { font-weight: 600; }
.font-mono { font-family: ui-monospace, monospace; }
.text-xs { font-size: 12px; }
.text-muted { color: var(--color-text-muted); }
.text-nowrap { white-space: nowrap; }
.btn-danger { color: var(--color-danger, #dc2626); }
.btn-danger:hover {
  background: #fee2e2;
  border-color: #fca5a5;
  color: #b91c1c;
}

.filter-bar {
  display: flex;
  gap: 1rem;
  align-items: center;
  background: var(--color-surface, #fff);
  padding: 12px 16px;
  border-radius: 8px;
  border: 1px solid var(--color-border-light);
  flex-wrap: wrap;
}
.filter-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 260px;
}
.filter-label {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.flex-1 { flex: 1; }
.mt-xs { margin-top: 4px; }
.ml-1 { margin-left: 4px; }

/* ── Wide Card Wrapper for Table ── */
.standalone-table-card {
  background: var(--color-surface, #fff);
  border-radius: 10px;
  border: 1px solid var(--color-border-light);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.05));
  overflow: hidden;
}

:deep(.data-table) {
  min-width: 1200px;
}

:deep(.table-scroll) {
  max-height: calc(100vh - 400px) !important;
  min-height: 250px;
  overflow-x: auto;
  overflow-y: auto;
}

.jo-badge {
  font-family: ui-monospace, monospace;
  font-weight: 700;
  letter-spacing: 0.02em;
}

/* ── Action Buttons Group ── */
.action-buttons {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.btn-edit-action {
  color: #d97706;
  border-color: #fcd34d;
}
.btn-edit-action:hover {
  background: #fef3c7;
  color: #b45309;
}

.btn-assign-action {
  color: #2563eb;
  border-color: #bfdbfe;
}
.btn-assign-action:hover {
  background: #eff6ff;
  color: #1d4ed8;
}

.btn-hard-delete {
  background: rgba(153, 27, 27, 0.08);
  color: #991b1b;
  border: 1px dashed #991b1b;
  display: inline-flex;
  align-items: center;
}
.btn-hard-delete:hover {
  background: #991b1b;
  color: #fff;
  border-style: solid;
}

.assign-summary-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.assign-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  color: #475569;
  background: #f1f5f9;
  padding: 8px 12px;
  border-radius: 6px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .form-row { grid-template-columns: 1fr; }
}

.product-summary-link {
  cursor: pointer;
  text-decoration: underline;
  text-decoration-style: dotted;
  text-underline-offset: 3px;
  transition: color 0.2s;
}
.product-summary-link:hover {
  color: var(--color-primary, #2563eb);
}
.info-group label {
  display: block;
  font-weight: 600;
  font-size: 12px;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}
.box {
  background: var(--color-surface-sunken, #f8fafc);
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13px;
  white-space: pre-wrap;
  border: 1px solid var(--color-border-light);
}
.mt-sm { margin-top: 16px; }
.text-success { color: #16a34a; }
.photo-preview img {
  max-width: 100%;
  max-height: 200px;
  border-radius: 8px;
  object-fit: contain;
  background: var(--color-surface-sunken, #f8fafc);
  border: 1px solid var(--color-border-light);
}
</style>
