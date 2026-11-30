<script setup lang="ts">
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import HardDeleteDialog from '@/components/ui/HardDeleteDialog.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import DataTable from '@/components/ui/DataTable.vue'
import FormModal from '@/components/ui/FormModal.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { useMasterStore } from '@/composables/useMasterStore'
import { useToast } from '@/composables/useToast'
import { useHardDelete } from '@/composables/useHardDelete'
import { api } from '@/services/api'
import { resources } from '@/services/resource.service'
import type { TableColumn, Warranty } from '@/types'
import { formatDateDDMMYYYY } from '@/utils/format'
import { computed, onMounted, reactive, ref, watch } from 'vue'

const toast = useToast()
const { warranties: storeWarranties, customers, units, products, sales, rents: storeRents } = useMasterStore()

const columns: TableColumn[] = [
  { key: 'customer_id', label: 'Customer' },
  { key: 'warranty_type', label: 'Warranty Type' },
  { key: 'unit_id', label: 'Unit / Product' },
  { key: 'source', label: 'Source' },
  { key: 'start_date', label: 'Start' },
  { key: 'end_date', label: 'End' },
  { key: 'status', label: 'Status' },
]

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'claimed', label: 'Claimed' },
  { value: 'void', label: 'Void' },
]

const coverageOptions = [
  { value: 'unit', label: 'Unit (Machine)' },
  { value: 'product', label: 'Product / Spare Part' },
]

const data = ref<Warranty[]>((storeWarranties.value as Warranty[]) || [])
const rentals = ref<any[]>((storeRents.value as any[]) || [])

watch(storeWarranties, (val) => {
  if (Array.isArray(val) && val.length > 0 && data.value.length === 0) {
    data.value = val as Warranty[]
  }
})

async function fetchData() {
  try {
    const res = await resources.warranties.list(undefined, data.value.length === 0, true)
    data.value = (res.data as any) || []
  } catch (error) {
    console.error('Failed to fetch warranties:', error)
    if (data.value.length === 0) {
      toast.error('Failed to fetch warranty data: ' + ((error as any).message || 'Error'))
    }
  }
}

async function fetchRentals() {
  try {
    const res = await api.get<{ data: any[] }>('/rents', false, true)
    rentals.value = res.data || []
  } catch (error) {
    console.error('Failed to fetch rentals for warranty source:', error)
  }
}

onMounted(async () => {
  await fetchData()
  void fetchRentals()
})

const showModal = ref(false)
const showConfirm = ref(false)
const editingItem = ref<Warranty | null>(null)
const deletingItem = ref<Warranty | null>(null)

const form = reactive({
  warranty_type: '',
  customer_id: null as string | null,
  sale_id: null as string | null,
  coverage: 'unit' as 'unit' | 'product',
  unit_id: null as string | null,
  product_id: null as string | null,
  duration_months: 12,
  duration_days: 0,
  start_date: '',
  end_date: '',
  terms_conditions: '',
  status: 'active',
})

// Auto-compute end_date from start_date + duration
watch([() => form.start_date, () => form.duration_months, () => form.duration_days], ([start, months, days]) => {
  if (!start) return
  const d = new Date(start)
  d.setMonth(d.getMonth() + (months || 0))
  d.setDate(d.getDate() + (days || 0))
  form.end_date = d.toISOString().slice(0, 10)
})

// Reset unit/product when coverage type changes
watch(() => form.coverage, () => {
  form.unit_id = null
  form.product_id = null
})

// Sales filtered by selected customer
const customerSales = computed(() => {
  if (!form.customer_id) return []
  return (sales.value as any[]).filter(s => String(s.customer_id) === String(form.customer_id))
})

const customerOptions = computed(() =>
  customers.value.map((c: any) => ({ value: String(c.id), label: c.company_name || c.name }))
)
const unitOptions = computed(() =>
  units.value.map((u: any) => {
    const st = String(u.status || '').toLowerCase()
    const suffix = st && st !== 'available' ? ` — ${st}` : ''
    return { value: String(u.id), label: `${u.name || u.model} (SN: ${u.serial_no || '-'})${suffix}` }
  })
)
const productOptions = computed(() =>
  products.value.map((p: any) => ({ value: String(p.id), label: p.name }))
)
const saleOptions = computed(() =>
  customerSales.value.map((s: any) => ({ value: String(s.id), label: s.sale_no || `Sale #${s.id}` }))
)

function getCustomerName(row: any) {
  if (row.customer) {
    return row.customer.company_name || row.customer.name || '-'
  }
  const id = row.customer_id
  const c = customers.value.find((c: any) => String(c.id) === String(id))
  return (c as any)?.company_name || (c as any)?.name || '-'
}

function getUnitOrProductName(item: any) {
  const embeddedUnit = item.unit
  if (item.unit_id || embeddedUnit) {
    const brand = embeddedUnit?.brand?.name
    const model = embeddedUnit?.model || embeddedUnit?.name
    if (model) return `${brand ? brand + ' ' : ''}${model} (SN: ${embeddedUnit?.serial_no || '-'})`
    const u = units.value.find((u: any) => String(u.id) === String(item.unit_id))
    if (u) {
      const b = (u as any).brand?.name
      return `${b ? b + ' ' : ''}${(u as any).name || (u as any).model} (SN: ${(u as any).serial_no || '-'})`
    }
    return item.unit_id ? `Unit #${String(item.unit_id).slice(0, 8)}` : '-'
  }
  const embeddedProduct = item.product
  if (item.product_id || embeddedProduct) {
    if (embeddedProduct?.name) return embeddedProduct.name
    const p = products.value.find((p: any) => String(p.id) === String(item.product_id))
    return p ? (p as any).name : (item.product_id ? `Product #${String(item.product_id).slice(0, 8)}` : '-')
  }

  // Fallback: resolve from Sale if warranty is linked to a sale (barang terjual)
  const saleId = item.sale_id || item.sale?.id
  if (saleId) {
    const s = (sales.value as any[]).find((s: any) => String(s.id) === String(saleId)) || item.sale
    const saleItems: any[] = s?.sale_items || []
    if (saleItems.length > 0) {
      const formatUnit = (unitId: any, embeddedU?: any) => {
        const u = embeddedU || units.value.find((u: any) => String(u.id) === String(unitId))
        const b = u?.brand?.name
        const m = u?.name || u?.model || 'Unit'
        return `${b ? b + ' ' : ''}${m} (SN: ${u?.serial_no || '-'})`
      }
      const formatProduct = (prodId: any, embeddedP?: any) => {
        const p = embeddedP || products.value.find((p: any) => String(p.id) === String(prodId))
        return p?.name || (prodId ? `Product #${String(prodId).slice(0, 8)}` : 'Product')
      }

      const wType = String(item.warranty_type || '').toLowerCase()
      if (wType === 'machine') {
        const unitItem = saleItems.find((si: any) => si.unit_id || si.unit)
        if (unitItem) return formatUnit(unitItem.unit_id, unitItem.unit)
      } else if (wType === 'sparepart') {
        const prodItems = saleItems.filter((si: any) => si.product_id || si.product)
        if (prodItems.length > 0) {
          return prodItems.map((si: any) => formatProduct(si.product_id, si.product)).join(', ')
        }
      }

      // Default: map all sold units and products
      const list = saleItems.map((si: any) => {
        if (si.unit_id || si.unit) return formatUnit(si.unit_id, si.unit)
        if (si.product_id || si.product) return formatProduct(si.product_id, si.product)
        return si.description || si.specs || 'Barang Terjual'
      }).filter(Boolean)

      if (list.length > 0) {
        return list.join(', ')
      }
    }
    const saleNo = s?.sale_no
    return saleNo ? `Penjualan #${saleNo}` : '-'
  }

  return '-'
}

// Asal barang: transaksi penjualan (dijual) atau rental (di-rental).
function getSource(item: any): string {
  if (item.sale_id) {
    const s = (sales.value as any[]).find((s: any) => String(s.id) === String(item.sale_id))
    const no = s?.sale_no || item.sale?.sale_no
    return no ? `Dijual — ${no}` : 'Dijual'
  }
  if (item.unit_id) {
    for (const r of rentals.value) {
      const items = r.rental_items || []
      if (items.some((it: any) => String(it.unit_id) === String(item.unit_id))) {
        return r.rental_no ? `Rental — ${r.rental_no}` : 'Rental'
      }
    }
    const u = (units.value as any[]).find((u: any) => String(u.id) === String(item.unit_id))
    const st = String(u?.status || item.unit?.status || '').toLowerCase()
    if (st === 'rented') return 'Rental'
    if (st === 'sold') return 'Dijual'
  }
  if (item.product_id) {
    for (const s of sales.value as any[]) {
      const items = s.sale_items || []
      if (items.some((it: any) => String(it.product_id) === String(item.product_id))) {
        return s.sale_no ? `Dijual — ${s.sale_no}` : 'Dijual'
      }
    }
  }
  return 'Manual'
}

function openAdd() {
  editingItem.value = null
  Object.assign(form, {
    warranty_type: '',
    customer_id: null,
    sale_id: null,
    coverage: 'unit',
    unit_id: null,
    product_id: null,
    duration_months: 12,
    duration_days: 0,
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    terms_conditions: '',
    status: 'active',
  })
  showModal.value = true
}

function openEdit(item: Warranty) {
  editingItem.value = item
  Object.assign(form, {
    warranty_type: item.warranty_type,
    customer_id: item.customer_id || null,
    sale_id: item.sale_id || null,
    coverage: item.unit_id ? 'unit' : 'product',
    unit_id: item.unit_id || null,
    product_id: item.product_id || null,
    duration_months: item.duration_months ?? item.duration ?? 12,
    duration_days: item.duration_days ?? 0,
    start_date: item.start_date ? item.start_date.slice(0, 10) : '',
    end_date: item.end_date ? item.end_date.slice(0, 10) : '',
    terms_conditions: item.terms_conditions || '',
    status: item.status,
  })
  showModal.value = true
}

async function handleSubmit() {
  if (!form.warranty_type.trim() || !form.customer_id || !form.start_date) {
    toast.warning('Please complete Warranty Type, Customer, and Start Date.')
    return
  }
  const payload = {
    warranty_type: form.warranty_type,
    customer_id: form.customer_id,
    sale_id: form.sale_id || null,
    unit_id: form.coverage === 'unit' ? form.unit_id : null,
    product_id: form.coverage === 'product' ? form.product_id : null,
    duration_months: form.duration_months,
    duration_days: form.duration_days,
    start_date: form.start_date,
    end_date: form.end_date,
    terms_conditions: form.terms_conditions,
    status: form.status,
  }
  try {
    if (editingItem.value) {
      await resources.warranties.update(String(editingItem.value.id), payload)
    } else {
      await resources.warranties.create(payload)
    }
    await fetchData()
    showModal.value = false
    toast.success(editingItem.value ? 'Warranty updated successfully!' : 'Warranty saved successfully!')
  } catch (error) {
    console.error('Failed to save warranty:', error)
    toast.error('Failed to save warranty: ' + ((error as any).message || 'Error'))
  }
}

const hardDelete = useHardDelete((id: string) => resources.warranties.hardRemove(id), fetchData)

function openDelete(item: Warranty) { deletingItem.value = item; showConfirm.value = true }

async function handleDelete() {
  if (deletingItem.value) {
    try {
      await resources.warranties.remove(String(deletingItem.value.id))
      await fetchData()
      toast.success('Warranty deleted successfully!')
    } catch (error) {
      console.error('Failed to delete warranty:', error)
      toast.error('Failed to delete warranty')
    }
  }
  showConfirm.value = false
}
</script>

<template>
  <div>
    <PageHeader title="Warranties"  />

    <DataTable :columns="columns" :data="data" search-placeholder="Search warranties..." permission="warranty"
      @edit="openEdit" @delete="openDelete" :show-hard-delete="hardDelete.isSuperadmin" @hard-delete="hardDelete.open">
      <template #cell-customer_id="{ row }">
        {{ getCustomerName(row) }}
      </template>
      <template #cell-unit_id="{ row }">
        {{ getUnitOrProductName(row) }}
      </template>
      <template #cell-source="{ row }">
        {{ getSource(row) }}
      </template>
      <template #cell-start_date="{ value }">
        {{ formatDateDDMMYYYY(value) }}
      </template>
      <template #cell-end_date="{ value }">
        {{ formatDateDDMMYYYY(value) }}
      </template>
      <template #cell-status="{ value }">
        <span :class="value === 'active' ? 'badge badge-success' : value === 'expired' ? 'badge badge-danger' : 'badge badge-neutral'">
          {{ value === 'active' ? 'Active' : value === 'expired' ? 'Expired' : value === 'claimed' ? 'Claimed' : value || '-' }}
        </span>
      </template>
    </DataTable>

    

    <ConfirmDialog :open="showConfirm" title="Delete Warranty"
      :message="`Are you sure you want to delete warranty '${deletingItem?.warranty_type}'?`"
      @close="showConfirm = false" @confirm="handleDelete" />
    <HardDeleteDialog :open="hardDelete.show" title="Hapus Permanen Warranty" :item-label="hardDelete.expected"
      :expected="hardDelete.expected" :confirm-valid="hardDelete.confirmed" @close="hardDelete.close"
      @confirm="hardDelete.confirm" @update:input="hardDelete.input = $event" />
  </div>
</template>

<style scoped>
.form-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-base);
}

.required {
  color: var(--color-danger);
}
</style>
