<script setup lang="ts">
// @ts-nocheck
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import DataTable from '@/components/ui/DataTable.vue'
import FormModal from '@/components/ui/FormModal.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { useMasterStore } from '@/composables/useMasterStore'
import { usePermission } from '@/composables/usePermission'
import { useIsSuperadmin } from '@/composables/useHardDelete'
import { useToast } from '@/composables/useToast'
import { useResourcesStore } from '@/stores/resources.store'
import { resources as resourceApi } from '@/services/resource.service'
import { api } from '@/services/api'
import type { ProcurementDeliveryOrder, TableColumn } from '@/types'
import { computed, reactive, ref, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { printDeliveryOrder } from '@/utils/printDeliveryOrder'
import { formatDeliveryOrderItemLabel } from '@/utils/deliveryOrderItems'

const toast = useToast()
const { can, isAdmin } = usePermission()
const isSuperadmin = useIsSuperadmin()
const canRestore = computed(() => isSuperadmin.value || isAdmin.value)
const store = useMasterStore()
const showDeleted = ref(false)
const deletedDOs = ref<any[]>([])
function extractArray(res: any): any[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data?.items)) return res.data.items;
  if (Array.isArray(res.data?.data)) return res.data.data;
  if (Array.isArray(res.items)) return res.items;
  return [];
}
const selectedType = ref<string>('all')
const baseDOs = computed(() => (showDeleted.value ? deletedDOs.value : store.deliveryOrders.value) || [])
const typeFilterOptions = computed(() => {
  const list = baseDOs.value
  const knownTypes = ['sale', 'rental', 'service', 'inbound', 'outbound']
  const seen = new Set<string>(knownTypes)
  for (const item of list) {
    const t = String((item as any)?.do_type || '').trim().toLowerCase()
    if (t) seen.add(t)
  }
  return Array.from(seen)
    .map((t) => {
      const count = list.filter((item: any) => String(item?.do_type || '').trim().toLowerCase() === t).length
      return {
        value: t,
        label: t.toUpperCase(),
        count,
      }
    })
    .filter((opt) => opt.count > 0 || ['sale', 'rental', 'service', 'inbound'].includes(opt.value))
})
const displayedDOs = computed(() => {
  const list = baseDOs.value
  if (!selectedType.value || selectedType.value === 'all') return list
  const target = selectedType.value.toLowerCase()
  return list.filter((d: any) => String(d?.do_type || '').trim().toLowerCase() === target)
})
async function fetchDeletedDOs() {
  try {
    const res = await resourceApi.deliveryOrders.list({ include_deleted: true, limit: 1000 } as any)
    deletedDOs.value = extractArray(res).filter((d: any) => d.deleted_at)
  } catch (e) {
    toast.error(toast.fromError(e, 'Failed to load deleted delivery orders'))
  }
}
async function restoreDeliveryOrder(item: any) {
  if (busyId.value !== null) return
  busyId.value = item.id
  try {
    await api.post(`/delivery-orders/${item.id}/restore`, {})
    await store.refreshInBackground()
    await fetchDeletedDOs()
    toast.success(`DO ${item.do_number} restored successfully.`)
  } catch (e) {
    toast.error(toast.fromError(e, 'Failed to restore delivery order'))
  } finally {
    busyId.value = null
  }
}
watch(showDeleted, (val) => {
  if (val) fetchDeletedDOs()
})
const resources = useResourcesStore()
const route = useRoute()
const { ensureResourcesLoaded } = store

onMounted(() => {
  ensureResourcesLoaded(route.path)
})

const busyId = ref<string | number | null>(null)
const detailItem = ref<ProcurementDeliveryOrder | null>(null)
const photoZoom = ref<string | null>(null)
const editingItem = ref<ProcurementDeliveryOrder | null>(null)
const deletingItem = ref<ProcurementDeliveryOrder | null>(null)
const showDetail = ref(false)
const showEdit = ref(false)
const showDelete = ref(false)
const editForm = reactive({
  do_number: '',
  project_name: '',
  delivery_date: '',
  recipient_name: '',
  recipient_phone: '',
  delivery_address: '',
  notes: '',
})

const columns: TableColumn[] = [
  { key: 'do_number', label: 'DO Number' },
  { key: 'do_type', label: 'Type' },
  { key: 'delivery_date', label: 'Date' },
  { key: 'po_no', label: 'PO No' },
  { key: 'purchase_order_id', label: 'PO Ref' },
  { key: 'status', label: 'Status' }
]

function getPONo(id: number | null) {
  const po = store.purchaseOrders.value.find(p => p.id === id)
  return po ? po.po_no : '-'
}

function resolvePoNo(item: any) {
  if (!item) return '-'
  return item.po_no || item.purchase_order?.po_no || item.rental?.po_no || item.sale?.po_no || (item.purchase_order_id ? getPONo(item.purchase_order_id) : '') || '-'
}

function getReference(item: ProcurementDeliveryOrder) {
  if (item.rental?.rental_no) return item.rental.rental_no
  if (item.purchase_order_id) return getPONo(item.purchase_order_id)
  return '-'
}

function getDeliveryItemName(item: NonNullable<ProcurementDeliveryOrder['delivery_order_items']>[number]) {
  return formatDeliveryOrderItemLabel(item, {
    findProduct: (id) => store.findProduct(id),
    findUnit: (id) => store.findUnit(id),
    findBrand: (id) => store.findBrand(id),
    findUnitType: (id) => store.findUnitType(id),
  })
}

async function openDetail(item: ProcurementDeliveryOrder) {
  detailItem.value = item
  showDetail.value = true
  try {
    const res = await resourceApi.deliveryOrders.get(String(item.id))
    if (res?.data) {
      detailItem.value = { ...item, ...res.data }
    }
  } catch (err) {
    // Keep initial item if individual fetch fails
  }
}

function openEdit(item: ProcurementDeliveryOrder) {
  editingItem.value = item
  Object.assign(editForm, {
    do_number: item.do_number || '',
    project_name: (item as any).project_name || '',
    delivery_date: item.delivery_date ? new Date(item.delivery_date).toISOString().slice(0, 10) : '',
    recipient_name: item.recipient_name || '',
    recipient_phone: item.recipient_phone || '',
    delivery_address: item.delivery_address || '',
    notes: item.notes || '',
  })
  showEdit.value = true
}

async function saveDeliveryOrder() {
  if (!editingItem.value || busyId.value !== null) return
  busyId.value = editingItem.value.id
  try {
    await resources.update('deliveryOrders', String(editingItem.value.id), {
      do_number: editForm.do_number ? editForm.do_number.trim() : undefined,
      project_name: editForm.project_name,
      delivery_date: editForm.delivery_date ? `${editForm.delivery_date}T00:00:00Z` : undefined,
      recipient_name: editForm.recipient_name,
      recipient_phone: editForm.recipient_phone,
      delivery_address: editForm.delivery_address,
      notes: editForm.notes,
    })
    await store.refreshInBackground()
    showEdit.value = false
    toast.success(`DO ${editForm.do_number || editingItem.value.do_number} updated successfully.`)
  } catch (err) {
    toast.error(toast.fromError(err, 'Failed to update delivery order'))
  } finally {
    busyId.value = null
  }
}

function resolveDOAddress(item: any): string {
  if (!item) return '-'
  return item.delivery_address || item.rental?.installation_address || item.sale?.installation_address || '-'
}

function openDelete(item: ProcurementDeliveryOrder) {
  deletingItem.value = item
  showDelete.value = true
}

async function deleteDeliveryOrder() {
  if (!deletingItem.value || busyId.value !== null) return
  busyId.value = deletingItem.value.id
  try {
    await resources.remove('deliveryOrders', String(deletingItem.value.id))
    await store.refreshInBackground()
    toast.success(`DO ${deletingItem.value.do_number} deleted successfully.`)
  } catch (err) {
    toast.error(toast.fromError(err, 'Failed to delete delivery order'))
  } finally {
    busyId.value = null
    showDelete.value = false
    deletingItem.value = null
  }
}

async function updateStatus(doItem: ProcurementDeliveryOrder, newStatus: string) {
  if (busyId.value !== null) return
  busyId.value = doItem.id
  try {
    await resources.update('deliveryOrders', String(doItem.id), { status: newStatus })
    await store.refreshInBackground()
    if (newStatus === 'received') {
      toast.success(`DO ${doItem.do_number} received. Inventory stock has been updated.`)
    } else if (newStatus === 'delivered' || newStatus === 'completed') {
      toast.success(`DO ${doItem.do_number} completed successfully.`)
    }
  } catch (err) {
    toast.error(toast.fromError(err, 'Failed to update delivery order'))
  } finally {
    busyId.value = null
  }
}

// Receiving books the delivered quantities into inventory (server side).
function handleReceiveDO(doItem: ProcurementDeliveryOrder) {
  const newStatus = doItem.do_type === 'inbound' ? 'received' : 'delivered'
  return updateStatus(doItem, newStatus)
}
</script>

<template>
  <div>
    <PageHeader title="Delivery Orders" />

    <div class="info-alert mb-4">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
      <span>Manage all Delivery Orders (Inbound and Outbound).</span>
    </div>

    <div v-if="canRestore" style="margin-bottom: 8px;">
      <label><input type="checkbox" v-model="showDeleted" /> Show deleted DOs</label>
    </div>
    <DataTable :columns="columns" :data="displayedDOs" permission="delivery_order" search-placeholder="Search delivery orders..." @row-click="openDetail">
      <template #toolbar>
        <div style="display: flex; align-items: center; gap: 8px; margin-right: 8px;">
          <label style="font-size: 12px; font-weight: 600; color: var(--color-text-muted); white-space: nowrap;">Type:</label>
          <select
            v-model="selectedType"
            class="form-select"
            style="min-width: 165px; height: 36px; padding: 0 10px; font-size: 13px; border-radius: 6px; border: 1px solid var(--color-border); background: var(--color-surface, #fff); color: var(--color-text); cursor: pointer;"
          >
            <option value="all">All Types ({{ baseDOs.length }})</option>
            <option v-for="opt in typeFilterOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }} ({{ opt.count }})
            </option>
          </select>
          <button
            v-if="selectedType !== 'all'"
            type="button"
            class="btn btn-outline"
            style="height: 36px; padding: 0 10px; font-size: 12px;"
            title="Reset filter type"
            @click="selectedType = 'all'"
          >
            Reset
          </button>
        </div>
      </template>
      <template #cell-do_type="{ value }">
        <span class="badge badge-info">{{ (value || '').toUpperCase() }}</span>
      </template>
      <template #cell-delivery_date="{ value }">
        {{ (value && new Date(value).getFullYear() > 2000) ? new Date(value).toLocaleDateString() : '-' }}
      </template>
      <template #cell-po_no="{ row }">
        <span class="font-mono text-sm">{{ resolvePoNo(row) }}</span>
      </template>
      <template #cell-purchase_order_id="{ value }">
        <span class="font-mono text-sm">{{ getPONo(value) }}</span>
      </template>
      <template #cell-status="{ value }">
        <span class="badge"
              :class="{
                'badge-warning': value === 'draft' || value === 'pending',
                'badge-info': value === 'issued' || value === 'shipped',
                'badge-success': value === 'received' || value === 'delivered' || value === 'completed',
                'badge-danger': value === 'cancelled'
              }">
          {{ (value || '').toUpperCase() }}
        </span>
      </template>
      <template #actions="{ row }">
        <div class="action-group">
          <button
            v-if="can('delivery_order:update')"
            class="action-btn action-btn--edit"
            title="Update"
            aria-label="Update delivery order"
            :disabled="busyId === row.id"
            @click="openEdit(row)"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
            </svg>
          </button>
          <button
            v-if="can('delivery_order:delete') && !row.deleted_at"
            class="action-btn action-btn--delete"
            title="Delete"
            aria-label="Delete delivery order"
            :disabled="busyId === row.id"
            @click="openDelete(row)"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="m19 6-1 14H6L5 6" />
              <path d="M10 11v5M14 11v5" />
            </svg>
          </button>
          <button
            v-if="canRestore && row.deleted_at"
            class="action-btn"
            title="Restore"
            aria-label="Restore delivery order"
            :disabled="busyId === row.id"
            @click="restoreDeliveryOrder(row)"
          >
            Restore
          </button>
          <button
            class="action-btn action-btn--print"
            title="Print Delivery Order"
            aria-label="Print delivery order"
            @click="printDeliveryOrder(row)"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 6 2 18 2 18 9"></polyline>
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
              <rect x="6" y="14" width="12" height="8"></rect>
            </svg>
          </button>
          <button
            v-if="row.status === 'draft' && can('delivery_order:update')"
            class="btn btn-sm btn-outline"
            :disabled="busyId === row.id"
            @click="updateStatus(row, 'issued')"
          >
            Issue
          </button>
          <button
            v-if="(row.status === 'issued' || row.status === 'shipped') && can('delivery_order:update')"
            class="btn btn-sm btn-success"
            :disabled="busyId === row.id"
            @click="handleReceiveDO(row)"
          >
            {{ busyId === row.id ? 'Saving...' : (row.do_type === 'inbound' ? 'Mark Received' : 'Mark Delivered') }}
          </button>
          <span v-if="row.status === 'received' || row.status === 'delivered' || row.status === 'completed'" class="text-success font-medium text-sm">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline; margin-bottom:2px;">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            {{ row.do_type === 'inbound' ? 'Stock Updated' : 'Completed' }}
          </span>
        </div>
      </template>
    </DataTable>

    <FormModal :open="showDetail" :title="detailItem ? `Delivery Order ${detailItem.do_number}` : 'Delivery Order Detail'" max-width="820px" @close="showDetail = false">
      <template v-if="detailItem">
        <div class="detail-grid">
          <div class="detail-field"><span>DO Number</span><strong>{{ detailItem.do_number }}</strong></div>
          <div class="detail-field"><span>PO No</span><strong class="font-mono">{{ resolvePoNo(detailItem) }}</strong></div>
          <div class="detail-field"><span>Type</span><strong>{{ (detailItem.do_type || '-').toUpperCase() }}</strong></div>
          <div class="detail-field"><span>Date</span><strong>{{ detailItem.delivery_date ? new Date(detailItem.delivery_date).toLocaleDateString() : '-' }}</strong></div>
          <div class="detail-field"><span>{{ detailItem.rental_id ? 'Rental Reference' : 'PO Reference' }}</span><strong>{{ getReference(detailItem) }}</strong></div>
          <div class="detail-field"><span>Status</span><strong>{{ (detailItem.status || '-').toUpperCase() }}</strong></div>
          <div class="detail-field"><span>Recipient</span><strong>{{ detailItem.recipient_name || '-' }}</strong></div>
          <div class="detail-field"><span>Phone</span><strong>{{ detailItem.recipient_phone || '-' }}</strong></div>
          <div class="detail-field detail-field--wide"><span>Installation Address</span><strong>{{ resolveDOAddress(detailItem) }}</strong></div>
          <div class="detail-field detail-field--wide"><span>Notes</span><strong>{{ detailItem.notes || '-' }}</strong></div>
        </div>
        <section class="detail-items">
          <h4>Delivery Items</h4>
          <div class="detail-items-table-wrap">
            <table class="detail-items-table">
              <thead>
                <tr><th>Item</th><th>Qty</th><th>Remarks</th></tr>
              </thead>
              <tbody>
                <tr v-for="(item, index) in detailItem.delivery_order_items || []" :key="item.id || index">
                  <td>{{ getDeliveryItemName(item) }}</td>
                  <td>{{ item.qty || 1 }}</td>
                  <td>{{ item.remarks || '-' }}</td>
                </tr>
                <tr v-if="!detailItem.delivery_order_items?.length">
                  <td colspan="3" class="detail-items-empty">No delivery items</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="detail-items" style="margin-top: 16px;">
          <h4 style="margin-bottom: 8px;">Foto Dokumentasi</h4>
          <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 8px;">
            <div style="display: flex; flex-direction: column; text-align: center; background: var(--color-surface-sunken); padding: 10px; border-radius: var(--radius-md); border: 1px solid var(--color-border-light);">
              <div style="font-size: 11.5px; font-weight: 600; margin-bottom: 8px; color: var(--color-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Foto Sebelum (Photo Before)</div>
              <div style="flex: 1; display: flex; align-items: center; justify-content: center; min-height: 150px; background: rgba(0,0,0,0.02); border-radius: 6px; overflow: hidden;">
                <img v-if="detailItem.photo_before && detailItem.photo_before !== 'has_photo'" :src="detailItem.photo_before" alt="Foto Sebelum" style="max-height: 160px; max-width: 100%; border-radius: 6px; object-fit: contain; cursor: pointer;" @click="photoZoom = detailItem.photo_before" />
                <div v-else class="text-muted" style="padding: 20px 0; font-size: 11px;">Tidak ada foto sebelum</div>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; text-align: center; background: var(--color-surface-sunken); padding: 10px; border-radius: var(--radius-md); border: 1px solid var(--color-border-light);">
              <div style="font-size: 11.5px; font-weight: 600; margin-bottom: 8px; color: var(--color-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Foto Pengerjaan (Photo Progress)</div>
              <div style="flex: 1; display: flex; align-items: center; justify-content: center; min-height: 150px; background: rgba(0,0,0,0.02); border-radius: 6px; overflow: hidden;">
                <img v-if="detailItem.photo_progress && detailItem.photo_progress !== 'has_photo'" :src="detailItem.photo_progress" alt="Foto Pengerjaan" style="max-height: 160px; max-width: 100%; border-radius: 6px; object-fit: contain; cursor: pointer;" @click="photoZoom = detailItem.photo_progress" />
                <div v-else class="text-muted" style="padding: 20px 0; font-size: 11px;">Tidak ada foto pengerjaan</div>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; text-align: center; background: var(--color-surface-sunken); padding: 10px; border-radius: var(--radius-md); border: 1px solid var(--color-border-light);">
              <div style="font-size: 11.5px; font-weight: 600; margin-bottom: 8px; color: var(--color-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Foto Sesudah (Photo After)</div>
              <div style="flex: 1; display: flex; align-items: center; justify-content: center; min-height: 150px; background: rgba(0,0,0,0.02); border-radius: 6px; overflow: hidden;">
                <img v-if="detailItem.photo_after && detailItem.photo_after !== 'has_photo'" :src="detailItem.photo_after" alt="Foto Sesudah" style="max-height: 160px; max-width: 100%; border-radius: 6px; object-fit: contain; cursor: pointer;" @click="photoZoom = detailItem.photo_after" />
                <div v-else class="text-muted" style="padding: 20px 0; font-size: 11px;">Tidak ada foto sesudah</div>
              </div>
            </div>
          </div>
        </section>

        <section class="detail-items" style="margin-top: 16px;">
          <h4>Signatures</h4>
          <div class="detail-grid" style="grid-template-columns: repeat(3, minmax(0, 1fr));">
            <div class="detail-field">
              <span>Admin / CS</span>
              <div v-if="detailItem.assigner_signature">
                <img :src="detailItem.assigner_signature" style="max-height: 60px; object-fit: contain; margin-top: 8px; cursor: pointer;" @click="photoZoom = detailItem.assigner_signature" />
                <div style="font-size: 0.8rem; margin-top: 4px; font-weight: bold;">{{ detailItem.assigner_name || '-' }}</div>
              </div>
              <div v-else class="text-muted" style="margin-top: 8px;">-</div>
            </div>
            <div class="detail-field">
              <span>Technician</span>
              <div v-if="detailItem.technician_signature">
                <img :src="detailItem.technician_signature" style="max-height: 60px; object-fit: contain; margin-top: 8px; cursor: pointer;" @click="photoZoom = detailItem.technician_signature" />
                <div style="font-size: 0.8rem; margin-top: 4px; font-weight: bold;">{{ detailItem.technician_name || '-' }}</div>
              </div>
              <div v-else class="text-muted" style="margin-top: 8px;">-</div>
            </div>
            <div class="detail-field">
              <span>Customer / Recipient</span>
              <div v-if="detailItem.customer_signature">
                <img :src="detailItem.customer_signature" style="max-height: 60px; object-fit: contain; margin-top: 8px; cursor: pointer;" @click="photoZoom = detailItem.customer_signature" />
                <div style="font-size: 0.8rem; margin-top: 4px; font-weight: bold;">{{ detailItem.customer_name || detailItem.recipient_name || '-' }}</div>
              </div>
              <div v-else class="text-muted" style="margin-top: 8px;">-</div>
            </div>
          </div>
        </section>
      </template>
      <template #footer>
        <button type="button" class="btn btn-outline" @click="showDetail = false">Close</button>
      </template>
    </FormModal>

    <FormModal :open="showEdit" :title="editingItem ? `Update ${editingItem.do_number}` : 'Update Delivery Order'" max-width="560px" @close="showEdit = false" @submit="saveDeliveryOrder">
      <div class="form-group">
        <label class="form-label" for="do-number">Nomor Surat Jalan (DO Number) *</label>
        <input id="do-number" v-model="editForm.do_number" type="text" class="form-input" placeholder="Contoh: Bi/DO/0125/XI-2026" required style="font-family: monospace;">
        <small style="font-size: 11px; color: var(--color-text-muted); display: block; margin-top: 4px;">Ubah nomor DO untuk mencocokkan dengan nomor dokumen fisik sebenarnya.</small>
      </div>
      <div class="form-group">
        <label class="form-label" for="do-project-name">Project Name</label>
        <input id="do-project-name" v-model="editForm.project_name" type="text" class="form-input" placeholder="Contoh: Pengadaan Printer">
      </div>
      <div class="form-group">
        <label class="form-label" for="do-delivery-date">Delivery Date</label>
        <input id="do-delivery-date" v-model="editForm.delivery_date" type="date" class="form-input">
      </div>
      <div class="form-group">
        <label class="form-label" for="do-recipient">Recipient</label>
        <input id="do-recipient" v-model="editForm.recipient_name" type="text" class="form-input">
      </div>
      <div class="form-group">
        <label class="form-label" for="do-phone">Recipient Phone</label>
        <input id="do-phone" v-model="editForm.recipient_phone" type="tel" class="form-input">
      </div>
      <div class="form-group">
        <label class="form-label" for="do-address">Installation Address</label>
        <textarea id="do-address" v-model="editForm.delivery_address" class="form-textarea" rows="3"></textarea>
      </div>
      <div class="form-group">
        <label class="form-label" for="do-notes">Notes</label>
        <textarea id="do-notes" v-model="editForm.notes" class="form-textarea" rows="3"></textarea>
      </div>
    </FormModal>

    <ConfirmDialog
      :open="showDelete"
      title="Delete Delivery Order"
      :message="`Delete delivery order ${deletingItem?.do_number || ''}?`"
      @close="showDelete = false"
      @confirm="deleteDeliveryOrder"
    />

    <!-- Lightbox Zoom Modal -->
    <div v-if="photoZoom" class="photo-zoom-overlay" @click="photoZoom = null">
      <div class="photo-zoom-modal" @click.stop>
        <button class="photo-zoom-close" @click="photoZoom = null">&times;</button>
        <img :src="photoZoom" alt="Zoomed Photo" style="max-width: 90vw; max-height: 85vh; object-fit: contain; border-radius: 8px; box-shadow: 0 10px 25px rgba(0,0,0,0.5);" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.mb-4 {
  margin-bottom: var(--space-lg);
}

.info-alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: var(--color-info-surface, #e0f2fe);
  color: var(--color-info, #0284c7);
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
}

.info-alert svg {
  flex-shrink: 0;
  margin-top: 2px;
}

.action-group {
  display: flex;
  gap: var(--space-xs);
  align-items: center;
}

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
  margin-top: 8px;
}

.detail-items h4 {
  margin: 0 0 10px;
  color: var(--color-text);
  font-size: var(--font-size-sm);
}

.detail-items-table-wrap {
  overflow-x: auto;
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

.font-mono {
  font-family: monospace;
}

.text-muted {
  color: var(--color-text-muted);
}
.text-sm {
  font-size: var(--font-size-xs);
}
.text-success {
  color: var(--color-success);
}
.font-medium {
  font-weight: var(--font-weight-medium);
}
.btn-success {
  background: var(--color-success);
  color: white;
  border-color: var(--color-success);
}
.btn-success:hover {
  background: var(--color-success-hover, #15803d);
}

.photo-zoom-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  backdrop-filter: blur(4px);
}
.photo-zoom-modal {
  position: relative;
  max-width: 90vw;
  max-height: 90vh;
  display: flex;
  align-items: center;
  justify-content: center;
}
.photo-zoom-close {
  position: absolute;
  top: -36px;
  right: 0;
  background: transparent;
  border: none;
  color: white;
  font-size: 32px;
  cursor: pointer;
  line-height: 1;
}
</style>
