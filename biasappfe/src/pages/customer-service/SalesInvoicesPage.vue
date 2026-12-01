<script setup lang="ts">
// @ts-nocheck
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import DataTable from '@/components/ui/DataTable.vue'
import FormModal from '@/components/ui/FormModal.vue'
import HardDeleteDialog from '@/components/ui/HardDeleteDialog.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { useAuth } from '@/composables/useAuth'
import { useHardDelete } from '@/composables/useHardDelete'
import { useMasterStore } from '@/composables/useMasterStore'
import { usePermission } from '@/composables/usePermission'
import { useToast } from '@/composables/useToast'
import { api } from '@/services/api'
import { resources as resourceService } from '@/services/resource.service'
import { useResourcesStore } from '@/stores/resources.store'
import type { SalesInvoice, TableColumn } from '@/types'
import { buildRecapSheet, downloadStyledExcel, filterApprovedPaid, filterByYear, normalizeExportYear, NUMFMT_RP, SALES_INVOICE_YEAR_FIELDS, uniqueSheetName, type RecapRow, type StyledCell } from '@/utils/exportHelpers'
import { getBiasLogoSync } from '@/utils/lazyLogo'
import { buildPaymentVerifyUrl, generatePaymentQrDataUrl, paymentMethodOf, printPaymentStruk } from '@/utils/paymentReceipt'
import { computed, reactive, ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'

const toast = useToast()
const route = useRoute()
const {
  salesInvoices: data,
  sales,
  customers,
  products,
  units,
  brands,
  unitTypes,
  payments,
  findCustomer,
  findProduct,
  findUnit,
  findBrand,
  findSale,
  refreshInBackground,
  ensureResourcesLoaded,
  formatUnitDisplayName,
  formatProductDisplayName,
} = useMasterStore()

let salesInvTimer: any = null

function silentRefresh() {
  if (document.visibilityState === 'visible') {
    void refreshInBackground()
  }
}

onMounted(() => {
  ensureResourcesLoaded(route.path)
  salesInvTimer = setInterval(silentRefresh, 30000)
  window.addEventListener('focus', silentRefresh)
  window.addEventListener('bias:data-mutated', silentRefresh)
})

onUnmounted(() => {
  if (salesInvTimer) clearInterval(salesInvTimer)
  window.removeEventListener('focus', silentRefresh)
  window.removeEventListener('bias:data-mutated', silentRefresh)
})

const { can } = usePermission()
const { currentUser } = useAuth()

/** Penanda tangan dokumen: pembuat invoice (user backend), fallback user login. */
function signerName(item: any): string {
  return item?.user?.name || item?.user?.username
    || (currentUser as any)?.value?.name || (currentUser as any)?.name || '-'
}

const resources = useResourcesStore()

const hardDelete = useHardDelete(
  (id, cascade) => resourceService.salesInvoices.hardRemove(id, cascade),
  () => refreshInBackground(),
  'sales_invoice:delete',
)

const columns: TableColumn[] = [
  { key: 'invoice_no', label: 'No. Invoice' },
  { key: 'customer_id', label: 'Customer' },
  { key: 'sale_id', label: 'Sale Ref.' },
  { key: 'po_no', label: 'PO No' },
  { key: 'due_date', label: 'Due Date' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'total', label: 'Total' },
  { key: 'status', label: 'Approval Status' },
  { key: 'payment_status', label: 'Status' },
]

function getSalePoNo(row: any): string {
  if (row?.po_no) return String(row.po_no).trim()
  if (row?.sale?.po_no) return String(row.sale.po_no).trim()
  const sale = findSale(row?.sale_id)
  if (sale?.po_no) return String(sale.po_no).trim()
  return '-'
}

function formatDate(value: any): string {
  if (!value) return '-'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value).slice(0, 10)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function approvalStatus(status: string): string {
  if (status === 'approved') return 'approved'
  if (status === 'rejected') return 'rejected'
  return 'pending'
}

function getInvoiceApprovalStatus(row: any): string {
  const sale = findSale(row?.sale_id)
  if (sale?.status === 'paid') return 'approved'
  const st = String(row?.status || '').toLowerCase()
  if (st === 'approved') return 'approved'
  if (st === 'rejected') return 'rejected'
  return 'pending'
}

function getInvoicePaymentStatus(row: any): string {
  const sale = findSale(row?.sale_id)
  if (sale?.status === 'paid') return 'paid'
  const paySt = String(row?.payment_status || '').toLowerCase()
  if (paySt === 'paid') return 'paid'
  const pays = invoicePayments(row)
  if (pays.length > 0) {
    const totalPaid = pays.reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0)
    if (totalPaid >= Number(row?.total || 0) && Number(row?.total || 0) > 0) {
      return 'paid'
    }
    if (totalPaid > 0) return 'partially_paid'
  }
  return paySt || 'unpaid'
}

function invoicePayments(item: any) {
  return payments.value.filter((p: any) => String(p.sales_invoice_id) === String(item.id))
}

const showDetail = ref(false)
const detailItem = ref<any>(null)

function openDetail(item: any) {
  detailItem.value = item
  showDetail.value = true
}

const showModal = ref(false)
const showConfirm = ref(false)
const editingItem = ref<SalesInvoice | null>(null)
const deletingItem = ref<SalesInvoice | null>(null)
const form = reactive({
  invoice_no: '',
  customer_id: null as any,
  sale_id: null as any,
  due_date: '',
  subtotal: 0,
  service_charge: 0,
  tax: 0,
  discount: 0,
  total: 0,
  status: 'unpaid',
})

const defaultForm = { ...form }

const siSaleOptions = computed(() =>
  (sales.value as any[]).map((s: any) => ({
    value: s.id,
    label: `${s.sale_no} — ${formatRupiah(s.total)}`,
  })),
)
const siCustomerOptions = computed(() =>
  (customers.value as any[]).map((c: any) => ({
    value: c.id,
    label: c.company_name || c.name || '-',
  })),
)
const siStatusOptions = [
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'paid', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
]

// Date Range & Month Filters
const startDateFilter = ref('')
const endDateFilter = ref('')
const monthFilter = ref('')
const customerFilter = ref('')
const paymentStatusFilter = ref('')
const approvalStatusFilter = ref('')
const yearFilter = ref(new Date().getFullYear())
// Lock so double-clicking Export Excel does not produce 2 files.
const isExporting = ref(false)

const customerFilterOptions = computed(() => [
  { value: '', label: 'All Customers' },
  ...(customers.value as any[]).map((c: any) => ({
    value: String(c.id),
    label: c.company_name || c.name || '-',
  })),
])

const paymentStatusOptions = [
  { value: '', label: 'All Status' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'paid', label: 'Paid' },
  { value: 'partially_paid', label: 'Partially Paid' },
  { value: 'overdue', label: 'Overdue' },
]

const approvalStatusOptions = [
  { value: '', label: 'All Approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'pending', label: 'Pending' },
  { value: 'rejected', label: 'Rejected' },
]

function onMonthFilterChange() {
  if (!monthFilter.value) return
  const [yearStr, monthStr] = monthFilter.value.split('-')
  const year = parseInt(yearStr)
  const month = parseInt(monthStr)

  const firstDay = `${yearStr}-${monthStr.padStart(2, '0')}-01`
  const lastDayNum = new Date(year, month, 0).getDate()
  const lastDay = `${yearStr}-${monthStr.padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`

  startDateFilter.value = firstDay
  endDateFilter.value = lastDay
}

function resetFilters() {
  startDateFilter.value = ''
  endDateFilter.value = ''
  monthFilter.value = ''
  customerFilter.value = ''
  paymentStatusFilter.value = ''
  approvalStatusFilter.value = ''
}

const filteredData = computed(() => {
  let items = data.value
  if (customerFilter.value) {
    items = items.filter(d => String(d.customer_id) === customerFilter.value)
  }
  if (paymentStatusFilter.value) {
    const target = paymentStatusFilter.value.toLowerCase()
    items = items.filter(d => getInvoicePaymentStatus(d).toLowerCase() === target)
  }
  if (approvalStatusFilter.value) {
    const target = approvalStatusFilter.value.toLowerCase()
    items = items.filter(d => {
      const s = getInvoiceApprovalStatus(d).toLowerCase()
      if (target === 'pending') {
        return s === 'pending' || s === '' || s === 'unpaid'
      }
      return s === target
    })
  }
  if (startDateFilter.value) {
    items = items.filter(d => {
      const itemDate = d.created_at || d.due_date || d.invoice_date || d.date
      if (!itemDate) return false
      return String(itemDate).slice(0, 10) >= startDateFilter.value
    })
  }
  if (endDateFilter.value) {
    items = items.filter(d => {
      const itemDate = d.created_at || d.due_date || d.invoice_date || d.date
      if (!itemDate) return false
      return String(itemDate).slice(0, 10) <= endDateFilter.value
    })
  }
  return items
})

function getInvoiceItems(item: any): any[] {
  if (!item) return []
  // 1. Ambil dari item.items (SalesInvoiceItem)
  if (Array.isArray(item.items) && item.items.length > 0) {
    return item.items
  }
  if (Array.isArray(item.sales_invoice_items) && item.sales_invoice_items.length > 0) {
    return item.sales_invoice_items
  }
  // 2. Ambil dari item.sale.sale_items atau item.sale.items
  if (item.sale) {
    if (Array.isArray(item.sale.sale_items) && item.sale.sale_items.length > 0) {
      return item.sale.sale_items
    }
    if (Array.isArray(item.sale.items) && item.sale.items.length > 0) {
      return item.sale.items
    }
  }
  // 3. Ambil dari findSale(item.sale_id)?.sale_items
  const saleId = item.sale_id || item.sale?.id
  if (saleId) {
    const s = findSale(saleId)
    if (s && Array.isArray(s.sale_items) && s.sale_items.length > 0) {
      return s.sale_items
    }
    if (s && Array.isArray((s as any).items) && (s as any).items.length > 0) {
      return (s as any).items
    }
  }
  // 4. Ambil dari item.sale_items
  if (Array.isArray(item.sale_items) && item.sale_items.length > 0) {
    return item.sale_items
  }
  return []
}

function getItemDisplayInfo(si: any) {
  let name = ''
  let uom = si.uom_name || si.uom || ''
  let serialNo = ''

  // 1. Cek jika Product (sparepart, toner, aksesoris, dll)
  if (si.product && (si.product.name || si.product.id)) {
    name = formatProductDisplayName(si.product)
    if (!uom && si.product.uom?.name) uom = si.product.uom.name
  } else if (si.product_id) {
    const p = findProduct(si.product_id)
    if (p) {
      name = formatProductDisplayName(p)
      if (!uom && (p as any).uom?.name) uom = (p as any).uom.name
    }
  }

  // 2. Cek jika Unit (Mesin fotokopi / printer / scanner)
  const u = si.unit || (si.unit_id ? findUnit(si.unit_id) : null)
  if (!name && u) {
    name = formatUnitDisplayName(u)
    serialNo = u.serial_no || u.serial_number || ''
    if (!uom) uom = 'Unit'
  }

  // 3. Cek dari specs jika ada JSON string
  if (!name && si.specs) {
    try {
      const parsed = typeof si.specs === 'string' ? JSON.parse(si.specs) : si.specs
      if (parsed?.name) name = parsed.name
      if (parsed?.serial_no && !serialNo) serialNo = parsed.serial_no
    } catch (_) {}
  }

  // 4. Fallback nama item
  if (!name) {
    if (si.unit_id) {
      const uFallback = findUnit(si.unit_id)
      name = uFallback ? formatUnitDisplayName(uFallback) : `Unit (${si.unit_id})`
    } else if (si.product_id) {
      const pFallback = findProduct(si.product_id)
      name = pFallback ? formatProductDisplayName(pFallback) : `Product (${si.product_id})`
    } else {
      name = si.item_name || si.name || si.product_name || si.unit_name || si.description || 'Barang Penjualan'
    }
  }

  if (!serialNo) {
    serialNo = si.serial_no || si.serial_number || ''
  }

  if (!uom) uom = 'Unit'

  const qty = Number(si.qty) || 1
  const price = Number(si.unit_price ?? si.price ?? (si.total_price && qty ? si.total_price / qty : 0)) || 0
  const total = Number(si.total_price ?? (price * qty)) || 0

  return {
    name,
    uom,
    qty,
    price,
    total,
    description: si.description || '',
    serialNo,
  }
}

async function resolveInvoiceFullData(item: any): Promise<any> {
  if (!item) return item
  if (getInvoiceItems(item).length > 0) return item

  // 1. Ambil detail invoice lengkap via API jika items belum ada
  if (item.id) {
    try {
      const res: any = await api.get(`/sales-invoices/${item.id}`, false, true)
      const invData = res?.data?.data || res?.data
      if (invData && typeof invData === 'object' && invData.id) {
        Object.assign(item, invData)
      }
    } catch (_) {}
  }

  if (getInvoiceItems(item).length > 0) return item

  // 2. Ambil detail sale lengkap via API jika sale_items masih kosong
  const saleId = item.sale_id || item.sale?.id
  if (saleId) {
    try {
      const res: any = await api.get(`/sales/${saleId}`, false, true)
      const saleData = res?.data?.data || res?.data
      if (saleData && typeof saleData === 'object' && saleData.id) {
        item.sale = saleData
        const storeSale = findSale(saleId)
        if (storeSale) Object.assign(storeSale, saleData)
      }
    } catch (_) {}
  }

  return item
}

async function ensureInvoicesItemsLoaded(items: any[]): Promise<void> {
  const missing = items.filter(it => getInvoiceItems(it).length === 0)
  if (missing.length === 0) return
  await Promise.all(missing.map(it => resolveInvoiceFullData(it)))
}

function renderSalesInvoiceBody(item: any): string {
  const customer = findCustomer(item.customer_id)
  const custName = customer?.company_name || customer?.name || '-'
  const custAddress = customer?.address || '-'
  const custPhone = customer?.phone || '-'
  const pic = customer?.pic_name || '-'
  const rawGender = String(customer?.pic_gender || '').trim().toUpperCase()
  let prefix = 'Bapak/Ibu '
  if (rawGender === 'L' || rawGender === 'M' || rawGender === 'MALE' || rawGender === 'LAKI-LAKI' || rawGender === 'PRIA') prefix = 'Bapak '
  if (rawGender === 'P' || rawGender === 'F' || rawGender === 'FEMALE' || rawGender === 'PEREMPUAN' || rawGender === 'WANITA') prefix = 'Ibu '
  const picDisplay = pic !== '-' ? prefix + pic : '-'
  const signer = signerName(item)

  const invoiceNo = item.invoice_no || '-'
  const sale = item.sale || findSale(item.sale_id)
  const poNo = (sale?.po_no || sale?.po_number || item?.po_no || item?.po_number || '').trim()
  const invoiceDate = sale?.sale_date || sale?.date || item.invoice_date || item.created_at || item.due_date

  const dateStr = invoiceDate ? new Date(invoiceDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) : '-'

  let itemsHtml = ''
  const invoiceItems = getInvoiceItems(item)

  if (invoiceItems.length > 0) {
    itemsHtml = invoiceItems.map((si: any, idx: number) => {
      const info = getItemDisplayInfo(si)
      let descHtml = info.name
      if (info.serialNo) {
        descHtml += ` <span style="font-size: 11px; color: #003366; font-weight: 600;">(SN: ${info.serialNo})</span>`
      }
      if (info.description) {
        descHtml += `<br><span style="font-size: 10px; color: #555;">${info.description}</span>`
      }
      return `
        <tr>
          <td style="text-align: center;">${idx + 1}</td>
          <td>${descHtml}</td>
          <td style="text-align: center;">${info.qty}</td>
          <td style="text-align: center;">${info.uom}</td>
          <td class="rp-col">Rp</td><td class="val-col">${info.price.toLocaleString('id-ID')}</td>
          <td class="rp-col">Rp</td><td class="val-col">${info.total.toLocaleString('id-ID')}</td>
        </tr>
      `
    }).join('')
  } else {
    const rawTotal = Number(item.subtotal || item.total_amount || item.total || 0)
    if (rawTotal > 0) {
      const fallbackDesc = item.notes?.trim() || (sale?.sale_no ? `Penjualan Unit / Produk (${sale.sale_no})` : (item.invoice_no ? `Penjualan (${item.invoice_no})` : 'Penjualan Unit / Produk'))
      itemsHtml = `
        <tr>
          <td style="text-align: center;">1</td>
          <td>${fallbackDesc}</td>
          <td style="text-align: center;">1</td>
          <td style="text-align: center;">Unit</td>
          <td class="rp-col">Rp</td><td class="val-col">${rawTotal.toLocaleString('id-ID')}</td>
          <td class="rp-col">Rp</td><td class="val-col">${rawTotal.toLocaleString('id-ID')}</td>
        </tr>
      `
    } else {
      itemsHtml = `<tr><td colspan="8" style="text-align: center; color: #666;">Data unit / produk belum tersedia</td></tr>`
    }
  }

  const subTotalStr = (item.subtotal || item.total_amount || item.total || 0).toLocaleString('id-ID')
  const discountStr = (item.discount || 0).toLocaleString('id-ID')
  const grandTotalStr = (item.total_amount || item.total || 0).toLocaleString('id-ID')

  // Stempel label Lunas dihilangkan pada sales invoice (hanya ada pada bukti pembayaran / kwitansi)
  const stampHtml = ''

  return `
    <div class="container">
      <table class="header-table">
        <tr>
          <td class="logo-col">
            <div class="logo-container">
              <img src="${getBiasLogoSync()}" class="logo" alt="BiAS Logo" />
              <div class="company-details">
                <h1>PT. BIAS SURYA</h1>
                <h1>TEKNOLOGI</h1>
                <h2>The shape of smart</h2>
              </div>
            </div>
            <div class="company-details" style="padding-left: 95px;">
              <p>Ruko Purimas Blok A No.47 Kota Batam,<br>
              Kepulauan Riau - Indonesia<br>
              Phone: +62811 704 5657<br>
              Email: admin@biasbst.com<br>
              Website: www.biassuryateknologi.com</p>
            </div>
            <div class="invoice-text">INVOICE</div>
          </td>
          <td class="info-col">
            <div style="font-size: 20px; font-weight: bold; text-align: right; margin-bottom: 10px; font-family: monospace;">INVOICE NO. : ${invoiceNo}</div>
            <table class="meta-table">
              <tr>
                <td class="label">Date :</td>
                <td>${dateStr}</td>
              </tr>
              <tr>
                <td class="label">PO No. :</td>
                <td style="${poNo ? 'font-weight: bold;' : ''}">${poNo || '-'}</td>
              </tr>

              <tr>
                <td colspan="2" class="bg-blue">To:</td>
              </tr>
              <tr>
                <td colspan="2" style="font-weight: bold; height: 35px; vertical-align: top;">${custName}</td>
              </tr>
              <tr>
                <td colspan="2" class="bg-blue" style="height: 10px; padding: 4px 8px;">Address :</td>
              </tr>
              <tr>
                <td colspan="2" style="height: 45px; vertical-align: top;">${custAddress}</td>
              </tr>
              <tr>
                <td class="label">Phone :</td>
                <td>${custPhone}</td>
              </tr>
              <tr>
                <td class="label">Attn:</td>
                <td>${picDisplay}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>

      <table class="items-table">
        <thead>
          <tr>
            <th style="width: 40px;">No</th>
            <th>Description</th>
            <th style="width: 50px;">Qty</th>
            <th style="width: 60px;">UOM</th>
            <th colspan="2" style="width: 140px;">Unit Price</th>
            <th colspan="2" style="width: 140px;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml}
          <tr style="height: 60px;">
            <td></td>
            <td></td>
            <td></td>
            <td></td>
            <td class="rp-col"></td><td class="val-col"></td>
            <td class="rp-col"></td><td class="val-col"></td>
          </tr>
        </tbody>
      </table>

      <table class="summary-table">
        <tr>
          <td class="label">Sub Total</td>
          <td class="rp-col" style="border-right: none; width: 30px; padding-right: 0;">Rp</td>
          <td class="val-col" style="border-left: none; text-align: right; width: 110px;">${subTotalStr}</td>
        </tr>
        <tr>
          <td class="label">Discount</td>
          <td class="rp-col" style="border-right: none; padding-right: 0;">Rp</td>
          <td class="val-col" style="border-left: none; text-align: right;">${discountStr}</td>
        </tr>
        <tr>
          <td class="label">Amount</td>
          <td class="rp-col" style="border-right: none; padding-right: 0;">Rp</td>
          <td class="val-col" style="border-left: none; text-align: right;">${grandTotalStr}</td>
        </tr>
      </table>

      <div class="payment-info">
        Payment by transfer to account:<br>
        BANK BRKSYARIAH Cabang Batam<br>
        Account No. 106-08-85757<br>
        Account Name : PT. BIAS SURYA TEKNOLOGI<br>
        NPWP : 0941.8395.0822.5000
      </div>

      ${stampHtml}
      <div class="signatures">
        <div class="sig-box">
          Received By, (${picDisplay})
          <div class="sig-line"></div>
        </div>
        <div class="sig-box">
          Sincerely,
          <div class="sig-line">${signer}</div>
        </div>
      </div>
    </div>
  `
}

function renderSalesInvoicesPdf(items: any[], title: string): string {
  const bodyContent = items.map(item => `<div class="inv-page">${renderSalesInvoiceBody(item)}</div>`).join('')
  return `<!DOCTYPE html>
<html>
  <head>
    <title>${title}</title>
    <style>
      @media print {
        @page { margin: 10mm; size: portrait; }
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .inv-page { page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid; }
        .inv-page:last-child { page-break-after: auto; break-after: auto; }
      }
      * { box-sizing: border-box; }
      body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 0; color: #000; font-size: 12px; margin: 0; background: #fff; }
      .inv-page { margin-bottom: 30px; }
      @media print {
        .inv-page { margin-bottom: 0; }
      }
      .container { max-width: 900px; margin: 0 auto; padding: 20px; }

      .header-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
      .header-table td { vertical-align: top; padding: 0; }

      .logo-col { width: 50%; padding-right: 20px; }
      .info-col { width: 50%; }

      .logo-container { display: flex; align-items: center; margin-bottom: 10px; }
      .logo { width: 80px; height: 80px; margin-right: 15px; flex-shrink: 0; object-fit: contain; }

      .company-details h1 { margin: 0; font-size: 22px; font-weight: bold; }
      .company-details h2 { margin: 0; font-size: 14px; font-style: italic; font-weight: normal; margin-bottom: 10px; color: #333; }
      .company-details p { margin: 0; font-size: 11px; line-height: 1.4; }

      .invoice-text { font-size: 28px; font-weight: bold; text-align: center; margin-top: 20px; margin-bottom: 10px; letter-spacing: 1px; }

      .meta-table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #7ea8ce; }
      .meta-table td, .meta-table th { border: 1px solid #7ea8ce; padding: 4px 8px; }
      .meta-table .bg-blue { background-color: #003366; color: white; font-weight: bold; }
      .meta-table .label { width: 90px; font-weight: bold; }

      .items-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
      .items-table th { background-color: #003366; color: white; border: 1px solid #7ea8ce; padding: 8px; text-align: center; font-size: 12px; }
      .items-table td { border: 1px solid #7ea8ce; padding: 8px; vertical-align: top; }
      .items-table .rp-col { border-right: none; width: 20px; padding-right: 2px; }
      .items-table .val-col { border-left: none; text-align: right; }

      .summary-table { width: 350px; float: right; border-collapse: collapse; margin-top: 0; margin-bottom: 20px; }
      .summary-table td { border: 1px solid #7ea8ce; padding: 6px; background-color: #dbeaf4; font-weight: bold; }
      .summary-table .label { text-align: right; padding-right: 10px; }

      .payment-info { clear: left; float: left; margin-top: 10px; font-size: 12px; font-weight: bold; line-height: 1.6; }

      .signatures { display: flex; justify-content: space-between; clear: both; padding-top: 50px; text-align: center; font-weight: bold; }
      .sig-box { width: 250px; }
      .sig-line { margin-top: 80px; border-bottom: 1px solid #000; padding-bottom: 5px; }
      .paid-stamp { display: inline-block; border: 3px double #166534; border-radius: 12px; color: #166534; font-weight: 900; font-size: 26px; letter-spacing: 4px; padding: 6px 22px; transform: rotate(-8deg); margin: 10px 0; }
      .paid-stamp.partial { border-color: #b45309; color: #b45309; font-size: 16px; letter-spacing: 2px; }
      .paid-stamp.unpaid { border-color: #57534e; color: #57534e; font-size: 16px; letter-spacing: 2px; }
      .stamp-wrap { text-align: center; clear: both; padding-top: 10px; }
    
/* Per-Row Export Action Buttons & Separator */
.row-actions-container {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}

.action-btn--pdf {
  background: #fee2e2 !important;
  color: #dc2626 !important;
  border: 1px solid #fca5a5 !important;
}
.action-btn--pdf:hover {
  background: #dc2626 !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(220, 38, 38, 0.35);
}

.action-btn--excel {
  background: #dcfce7 !important;
  color: #15803d !important;
  border: 1px solid #86efac !important;
}
.action-btn--excel:hover {
  background: #15803d !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(21, 128, 61, 0.35);
}

.action-btn--receipt {
  background: #e0f2fe !important;
  color: #0284c7 !important;
  border: 1px solid #7dd3fc !important;
}
.action-btn--receipt:hover {
  background: #0284c7 !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(2, 132, 199, 0.35);
}

.action-divider {
  display: inline-block;
  width: 1px;
  height: 22px;
  background-color: #cbd5e1;
  margin: 0 3px;
  flex-shrink: 0;
}

</style>
  </head>
  <body>
    ${bodyContent}
    <script>window.onload=function(){setTimeout(()=>{window.print()},500)}<\/script>
  </body>
</html>
  `
}

async function exportMonthToPdf() {
  const items = filteredData.value
  if (items.length === 0) {
    toast.warning('No sales invoice data to export to PDF!')
    return
  }
  await ensureInvoicesItemsLoaded(items)
  let periodLabel = 'Semua Periode'
  if (monthFilter.value) {
    const [y, m] = monthFilter.value.split('-')
    const mName = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
    periodLabel = mName
  } else if (startDateFilter.value || endDateFilter.value) {
    periodLabel = `${startDateFilter.value || 'Awal'} s/d ${endDateFilter.value || 'Akhir'}`
  }
  const html = renderSalesInvoicesPdf(items, `Sales Invoices - ${periodLabel}`)
  const printWindow = window.open('', '_blank')
  if (printWindow) {
    printWindow.document.write(html)
    printWindow.document.close()
  }
}

async function exportAnnualPdf() {
  const year = normalizeExportYear(yearFilter.value)
  if (year === null) {
    toast.warning('Invalid year (1900–2100)!')
    return
  }
  const items = filterApprovedPaid(filterByYear(data.value, year, SALES_INVOICE_YEAR_FIELDS))
  if (items.length === 0) {
    toast.warning(`No approved & paid sales invoice data for year ${year}!`)
    return
  }
  await ensureInvoicesItemsLoaded(items)
  const html = renderSalesInvoicesPdf(items, `Sales Invoices Annual ${year}`)
  const printWindow = window.open('', '_blank')
  if (printWindow) {
    printWindow.document.write(html)
    printWindow.document.close()
  }
}

async function exportMonthToExcel() {
  if (isExporting.value) return
  const items = filteredData.value
  if (items.length === 0) {
    toast.warning('No sales invoice data to export!')
    return
  }

  let periodLabel = 'All_Periods'
  if (monthFilter.value) {
    periodLabel = monthFilter.value
  } else if (startDateFilter.value || endDateFilter.value) {
    periodLabel = `${startDateFilter.value || 'Start'}_to_${endDateFilter.value || 'End'}`
  }

  isExporting.value = true
  try {
    await exportInvoicesToExcel(items, `SalesInvoice_${periodLabel}`, [])
    toast.success('Excel report downloaded successfully')
  } finally {
    isExporting.value = false
  }
}

async function exportAnnualExcel() {
  if (isExporting.value) return
  const year = normalizeExportYear(yearFilter.value)
  if (year === null) {
    toast.warning('Invalid year (1900–2100)!')
    return
  }
  // Annual export only for invoices that are approved AND paid.
  const items = filterApprovedPaid(filterByYear(data.value, year, SALES_INVOICE_YEAR_FIELDS))
  if (items.length === 0) {
    toast.warning(`No approved & paid sales invoice data for year ${year}!`)
    return
  }
  isExporting.value = true
  try {
    await exportInvoicesToExcel(items, `SalesInvoice_Annual_${year}`, [])
    toast.success('Annual Excel report downloaded successfully')
  } finally {
    isExporting.value = false
  }
}

async function exportInvoicesToExcel(
  items: any[],
  filename: string,
  leadingSheets: Array<{ name: string; columnWidths: number[]; rows: StyledCell[][] }> = [],
) {
  await ensureInvoicesItemsLoaded(items)
  const sortedItems = [...items].sort((a, b) => {
    const da = a.invoice_date || a.created_at || a.due_date || ''
    const db = b.invoice_date || b.created_at || b.due_date || ''
    return String(da).localeCompare(String(db))
  })

  const sheets: Array<{ name: string; columnWidths: number[]; rows: StyledCell[][] }> = []
  const usedSheetNames = new Set<string>()
  const columnWidths = [4.2, 39.2, 7.8, 13, 31.2]

  for (const item of sortedItems) {
    const customer = findCustomer(item.customer_id)
    const custName = customer?.company_name || customer?.name || ''
    const custShort = custName ? custName.replace(/PT\.?\s*/i, '').trim().slice(0, 15) : ''
    const baseName = custShort && item.invoice_no
      ? `${custShort} - ${item.invoice_no}`
      : (item.invoice_no || custName || `Inv_${item.id}`)
    const sheetName = uniqueSheetName(baseName, usedSheetNames)

    const rows: StyledCell[][] = []
    const addRow = (cells: StyledCell[]) => rows.push(cells)

    const dateLabel = item.invoice_date || item.created_at
      ? new Date(item.invoice_date || item.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
      : '-'
    const sale = item.sale || findSale(item.sale_id)
    const poNo = (sale?.po_no || sale?.po_number || item?.po_no || item?.po_number || '').trim() || '-'

    // Header blok (5 kolom, konsisten dengan invoice manual)
    addRow([
      { v: 'PT. BiAS SURYA TEKNOLOGI', mergeAcross: 1, style: 'borderBold' }, {},
      {},
      { v: 'Inv No. :', style: 'borderBoldRight' },
      { v: item.invoice_no || '-', style: 'border' },
    ])
    addRow([
      { v: 'Ruko Purimas Blok A No.47 Kota Batam', mergeAcross: 1, style: 'borderCenter' }, {},
      {},
      { v: 'Date :', style: 'borderBoldRight' },
      { v: dateLabel, style: 'border' },
    ])
    addRow([
      { v: 'Kepulauan Riau - Indonesia', mergeAcross: 1, style: 'borderCenter' }, {},
      {},
      { v: 'PO No. :', style: 'borderBoldRight' },
      { v: poNo, style: 'border' },
    ])
    addRow([
      { v: 'Telp : +62 811 7045 657', mergeAcross: 1, style: 'borderCenter' }, {},
      {},
      { v: 'Kepada Yth. ', style: 'borderBoldRight' },
      { style: 'border' },
    ])
    addRow([
      { v: 'Email : admin@biasbst.com', mergeAcross: 1, style: 'borderCenter' }, {},
      {},
      { v: custName, style: 'borderBold' },
      { style: 'border' },
    ])
    addRow([
      { v: 'www.biassuryateknologi.com', mergeAcross: 1, style: 'borderCenter' }, {},
      {},
      { v: customer?.address || '-', mergeAcross: 1, style: 'border' }, {},
    ])
    addRow([
      { style: 'border' }, { style: 'border' },
      {},
      { v: 'Up :', style: 'borderBoldRight' },
      { v: customer?.pic_name || '-', style: 'borderBold' },
    ])
    // Spacer bergaris ala invoice manual
    addRow([
      { style: 'border' }, { style: 'border' },
      {},
      { style: 'border' }, { style: 'border' },
    ])

    addRow([{ v: 'INVOICE', mergeAcross: 4, style: 'titleCell' }])
    addRow([])

    // Header tabel items
    addRow([
      { v: 'No', style: 'borderBoldCenter' },
      { v: 'Description', style: 'borderBold' },
      { v: 'Qty', style: 'borderBoldCenter' },
      { v: 'UOM', style: 'borderBoldCenter' },
      { v: 'Amount', style: 'borderBold' },
    ])

    const invoiceItems = getInvoiceItems(item)
    if (invoiceItems.length > 0) {
      invoiceItems.forEach((si: any, idx: number) => {
        const info = getItemDisplayInfo(si)
        let desc = info.name
        if (info.serialNo) {
          desc += ` (SN: ${info.serialNo})`
        }
        if (info.description) {
          desc += ` - ${info.description}`
        }
        addRow([
          { v: idx + 1, style: 'borderCenter' },
          { v: desc, style: 'border' },
          { v: info.qty, style: 'borderCenter' },
          { v: info.uom, style: 'borderCenter' },
          { v: info.total, style: 'borderBoldRight', numFmt: NUMFMT_RP },
        ])
      })
    } else {
      const rawTotal = Number(item.subtotal || item.total_amount || item.total || 0)
      const fallbackDesc = item.notes?.trim() || (sale?.sale_no ? `Penjualan Unit / Produk (${sale.sale_no})` : (item.invoice_no ? `Penjualan (${item.invoice_no})` : 'Penjualan Unit / Produk'))
      addRow([
        { v: 1, style: 'borderCenter' },
        { v: fallbackDesc, style: 'border' },
        { v: 1, style: 'borderCenter' },
        { v: 'Unit', style: 'borderCenter' },
        { v: rawTotal, style: 'borderBoldRight', numFmt: NUMFMT_RP },
      ])
    }

    const subTotal = item.subtotal || item.total_amount || item.total || 0
    const grandTotal = item.total_amount || item.total || 0
    addRow([{}, {}, {}, { v: 'Sub Total', style: 'borderBoldRight' }, { v: subTotal, style: 'borderBoldRight', numFmt: NUMFMT_RP }])
    addRow([{}, {}, {}, { v: 'Discount', style: 'borderBoldRight' }, { v: item.discount || 0, style: 'borderBoldRight', numFmt: NUMFMT_RP }])
    addRow([{}, {}, {}, { v: 'Amount', style: 'borderBoldRight' }, { v: grandTotal, style: 'borderBoldRight', numFmt: NUMFMT_RP }])

    addRow([])
    addRow([{ v: 'Payment by transfer to account:', mergeAcross: 1, style: 'border' }, {}, {}, { v: 'Received By,' }, { v: 'PT. BiAS SURYA TEKNOLOGI' }])
    addRow([{ v: 'BANK BRKSYARIAH Cabang Batam - Account No. 106-08-85757', mergeAcross: 1, style: 'border' }, {}, {}, { style: 'border' }, { style: 'border' }])
    addRow([{ v: 'Account Name : PT. BIAS SURYA TEKNOLOGI', mergeAcross: 1, style: 'border' }, {}, {}, { style: 'border' }, { v: signerName(item), style: 'plainBold' }])
    addRow([])

    sheets.push({ name: sheetName, columnWidths, rows })
  }

  await downloadStyledExcel([...leadingSheets, ...sheets], filename)
}

const calcTotal = computed(() => Math.max(0, form.subtotal + form.service_charge + form.tax - (Number(form.discount) || 0)))

function onSaleChange() {
  const s = findSale(form.sale_id)
  if (s) {
    form.customer_id = s.customer_id
    form.subtotal = s.subtotal
    form.service_charge = s.service_charge
    form.tax = s.tax
    form.discount = (s as any).discount || 0
    form.total = s.total
  }
}

function openAdd() {
  editingItem.value = null
  Object.assign(form, { ...defaultForm, invoice_no: `INV-S-${Date.now().toString().slice(-6)}` })
  showModal.value = true
}

function openEdit(item: SalesInvoice) {
  editingItem.value = item
  Object.assign(form, {
    invoice_no: item.invoice_no,
    customer_id: item.customer_id,
    sale_id: item.sale_id,
    due_date: item.due_date,
    subtotal: item.subtotal,
    service_charge: item.service_charge,
    tax: item.tax,
    discount: item.discount || 0,
    total: item.total,
    status: item.status,
  })
  showModal.value = true
}

async function handleSubmit() {
  if (!form.invoice_no.trim()) return
  form.total = calcTotal.value
  try {
    if (editingItem.value) {
      await resources.update("salesInvoices", editingItem.value.id as any, form)
      toast.success("Invoice Update Successfully!")
    } else {
      await resources.create("salesInvoices", form)
      toast.success("Success create new invoice")
    }
    useMasterStore().refreshInBackground()
    showModal.value = false
  } catch (error) {
    toast.error("Failed to save invoice")
  }
}

function openDelete(item: SalesInvoice) { deletingItem.value = item; showConfirm.value = true }
async function handleDelete() {
  if (deletingItem.value) {
    try {
      await resources.remove("salesInvoices", deletingItem.value.id as any)
      useMasterStore().refreshInBackground()
      toast.success("Invoice deleted successfully!")
    } catch (error) {
      toast.error("Failed to delete invoice!")
    }
  }
  showConfirm.value = false
}

async function handleUpdateStatus(item: any, newStatus: string) {
  try {
    await api.patch(`/sales-invoices/${item.id}`, { status: newStatus })
    await useMasterStore().refreshInBackground()
    toast.success(`Invoice status updated to ${newStatus}`)
  } catch (error: any) {
    toast.error('Failed to update status: ' + (error.message || 'Error'))
  }
}

function customerName(id: any): string {
  const c = findCustomer(id as any)
  return c ? c.company_name || c.name || '-' : '-'
}

function saleRef(id: any): string {
  if (!id) return '-'
  const s = findSale(id as any)
  return s ? s.sale_no : '-'
}

function formatRupiah(val: number): string {
  return 'Rp ' + val.toLocaleString('id-ID')
}

function invoiceHtml(item: any): string {
  return renderSalesInvoicesPdf([item], `Invoice - ${item.invoice_no || 'Sales'}`)
}

async function exportSingleSalesInvoiceToPdf(item: any) {
  await resolveInvoiceFullData(item)
  const html = renderSalesInvoicesPdf([item], `Invoice - ${item.invoice_no || 'Sales'}`)
  const printWindow = window.open('', '_blank')
  if (printWindow) {
    printWindow.document.write(html)
    printWindow.document.close()
  } else {
    toast.warning('Izinkan pop-up browser untuk mencetak / download PDF.')
  }
}

async function exportSingleSalesInvoiceToExcel(item: any) {
  if (isExporting.value) return
  isExporting.value = true
  try {
    const invNo = (item.invoice_no || `Inv_${item.id || 'draft'}`).replace(/[:\\/?*[\]]/g, '_')
    await exportInvoicesToExcel([item], `SalesInvoice_${invNo}`, [])
    toast.success(`Excel Sales Invoice ${item.invoice_no || ''} berhasil diunduh`)
  } catch (err: any) {
    toast.error('Gagal export Excel: ' + (err?.message || 'Error'))
  } finally {
    isExporting.value = false
  }
}

async function printInvoice(item: any) {
  await exportSingleSalesInvoiceToPdf(item)
}

function hasApprovedPayment(item: any) {
  return invoicePayments(item).some((payment: any) => payment.status === 'approved')
}

function printReceipt(item: any) {
  const approved = invoicePayments(item).find((payment: any) => payment.status === 'approved')
  if (!approved) {
    toast.warning('Bukti bayar tersedia setelah pembayaran disetujui Accounting.')
    return
  }
  printReceiptAsync(item, approved)
}

async function printReceiptAsync(item: any, approved: any) {
  const ps = String(item.payment_status || '').toLowerCase()
  const sender = approved.sender_name
    || String(approved.bank_name || '').match(/\bA\/N\s*:\s*([^)]*)\)?/i)?.[1]?.trim()
    || ''
  const payload = {
    payment_no: approved.payment_no,
    invoice_no: item.invoice_no,
    customer_name: customerName(item.customer_id),
    payment_date: approved.payment_date,
    amount: Number(approved.amount || 0),
    reference_no: approved.reference_no || '-',
    sender_name: sender,
    bank_name: approved.bank_name,
    notes: approved.notes,
    status: approved.status,
    lunas: ps === 'paid',
    partial: ps === 'partially_paid' || ps === 'partial',
    method: paymentMethodOf(approved.bank_name),
    cs_name: approved.user?.name || approved.user?.username || (currentUser as any)?.value?.name || (currentUser as any)?.name || '-',
  }
  const win = window.open('', '_blank')
  if (!win) {
    toast.warning('Izinkan pop-up browser untuk mencetak bukti bayar.')
    return
  }
  payload.qr_data_url = await generatePaymentQrDataUrl(buildPaymentVerifyUrl(payload))
  const opened = printPaymentStruk(payload, win)
  if (!opened) toast.warning('Izinkan pop-up browser untuk mencetak bukti bayar.')
}
</script>

<template>
  <div>
    <PageHeader title="Sales Invoices" />

    <!-- Filter & Export Toolbar -->
    <div class="filter-toolbar">
      <div class="filter-inputs">
        <div class="filter-item">
          <label class="filter-label">Start Date</label>
          <input v-model="startDateFilter" type="date" class="form-input filter-input">
        </div>
        <div class="filter-item">
          <label class="filter-label">End Date</label>
          <input v-model="endDateFilter" type="date" class="form-input filter-input">
        </div>
        <div class="filter-item">
          <label class="filter-label">Month Filter</label>
          <input v-model="monthFilter" type="month" class="form-input filter-input" @change="onMonthFilterChange">
        </div>
        <div class="filter-item">
          <label class="filter-label">Year</label>
          <input v-model.number="yearFilter" type="number" min="1900" max="9999" class="form-input filter-input">
        </div>
        <div class="filter-item">
          <label class="filter-label">Customer</label>
          <CustomSelect
            v-model="customerFilter"
            :options="customerFilterOptions"
            class="form-select filter-input"
          />
        </div>
        <div class="filter-item">
          <label class="filter-label">Status</label>
          <CustomSelect
            v-model="paymentStatusFilter"
            :options="paymentStatusOptions"
            class="form-select filter-input"
          />
        </div>
        <div class="filter-item">
          <label class="filter-label">Approval Status</label>
          <CustomSelect
            v-model="approvalStatusFilter"
            :options="approvalStatusOptions"
            class="form-select filter-input"
          />
        </div>
        <button v-if="startDateFilter || endDateFilter || monthFilter || customerFilter || paymentStatusFilter || approvalStatusFilter" type="button" class="btn btn-outline btn-sm filter-reset-btn" @click="resetFilters">
          Reset Filter
        </button>
      </div>

      <div class="export-actions">
        <button v-if="can('sales_invoice:read')" type="button" class="btn btn-export-pdf" @click="exportAnnualPdf" title="Export Annual (PDF)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
          Annual PDF
        </button>
        <button v-if="can('sales_invoice:read')" type="button" class="btn btn-export-excel" @click="exportAnnualExcel" :disabled="isExporting" title="Export Annual (Excel)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="16" y2="17"></line></svg>
          Annual Excel
        </button>
      </div>
    </div>

    <DataTable :columns="columns" :data="filteredData" search-placeholder="Search sales invoices..." :initial-search="String(route.query.q || '')" @edit="openEdit" @delete="openDelete">
      <template #cell-customer_id="{ value }">{{ customerName(value as any) }}</template>
      <template #cell-sale_id="{ value }">{{ saleRef(value) }}</template>
      <template #cell-po_no="{ row }">
        <span style="font-weight: 500;">{{ getSalePoNo(row) }}</span>
      </template>
      <template #cell-due_date="{ value }">{{ formatDate(value) }}</template>
      <template #cell-subtotal="{ value }">{{ formatRupiah(value || 0) }}</template>
      <template #cell-total="{ value }">{{ formatRupiah(value || 0) }}</template>
      <template #cell-status="{ row }">
        <span :class="getInvoiceApprovalStatus(row) === 'approved' ? 'badge badge-info' : getInvoiceApprovalStatus(row) === 'rejected' ? 'badge badge-danger' : 'badge badge-warning'">
          {{ getInvoiceApprovalStatus(row) === 'approved' ? 'Approved' : getInvoiceApprovalStatus(row) === 'rejected' ? 'Rejected' : 'Unpaid' }}
        </span>
      </template>
      <template #cell-payment_status="{ row }">
        <span :class="getInvoicePaymentStatus(row) === 'paid' ? 'badge badge-success' : getInvoicePaymentStatus(row) === 'overdue' ? 'badge badge-danger' : getInvoicePaymentStatus(row) === 'partially_paid' ? 'badge badge-info' : 'badge badge-warning'">
          {{ getInvoicePaymentStatus(row) === 'paid' ? 'Paid' : getInvoicePaymentStatus(row) === 'overdue' ? 'Overdue' : getInvoicePaymentStatus(row) === 'partially_paid' ? 'Partial' : 'Unpaid' }}
        </span>
      </template>
      <template #actions="{ row }">
        <div class="row-actions-container">
          <!-- GROUP 1: EXPORT DOKUMEN PER BARIS (PDF & EXCEL) -->
          <button
            v-if="can('sales_invoice:read')"
            class="action-btn action-btn--pdf"
            :title="`Export PDF / Cetak Invoice (${row.invoice_no || 'Draft'})`"
            @click.stop="exportSingleSalesInvoiceToPdf(row)"
            style="width: 36px; height: 36px;"
          >
            <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
          </button>

          <button
            v-if="can('sales_invoice:read')"
            class="action-btn action-btn--excel"
            :title="`Export Excel Invoice (${row.invoice_no || 'Draft'})`"
            :disabled="isExporting"
            @click.stop="exportSingleSalesInvoiceToExcel(row)"
            style="width: 36px; height: 36px;"
          >
            <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="8" y1="13" x2="16" y2="13"></line>
              <line x1="8" y1="17" x2="16" y2="17"></line>
              <line x1="12" y1="11" x2="12" y2="19"></line>
            </svg>
          </button>

          <button
            v-if="hasApprovedPayment(row) && can('sales_invoice:read')"
            class="action-btn action-btn--receipt"
            :title="`Cetak Bukti Pembayaran Struk (${row.invoice_no || ''})`"
            @click.stop="printReceipt(row)"
            style="width: 36px; height: 36px;"
          >
            <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1z"></path>
              <line x1="8" y1="10" x2="16" y2="10"></line>
              <line x1="8" y1="14" x2="16" y2="14"></line>
            </svg>
          </button>

          <!-- Divider Pemisah Kategori -->
          <span class="action-divider"></span>

          <!-- GROUP 2: STATUS & OPERASIONAL (Detail, Edit, Hapus) -->
          <button v-if="can('sales_invoice:read')" class="action-btn action-btn--edit" title="Lihat Detail Invoice" @click.stop="openDetail(row)" style="color: var(--color-text-muted); width: 36px; height: 36px;">
            <svg class="action-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </button>
          <button v-if="can('sales_invoice:update')" class="action-btn action-btn--edit" title="Edit Invoice" @click.stop="openEdit(row)" style="width: 36px; height: 36px;">
            <svg class="action-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"></path>
              <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>
          </button>
          <button v-if="can('sales_invoice:delete')" class="action-btn action-btn--delete" title="Hapus Invoice" @click.stop="openDelete(row)" style="width: 36px; height: 36px;">
            <svg class="action-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
              <line x1="10" y1="11" x2="10" y2="17"></line>
              <line x1="14" y1="11" x2="14" y2="17"></line>
            </svg>
          </button>
          <button
            v-if="hardDelete.isSuperadmin"
            class="action-btn action-btn--hard"
            title="Hapus permanen dari database (superadmin)"
            @click.stop="hardDelete.open(row)"
            style="width: 36px; height: 36px;"
          >
            <svg
              class="action-icon"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
              <line x1="12" y1="11" x2="12" y2="17"></line>
            </svg>
          </button>
        </div>
      </template>
    </DataTable>
    <FormModal :open="showModal" :title="editingItem ? 'Edit Sales Invoice' : 'Add Sales Invoice'" @close="showModal = false" @submit="handleSubmit">
      <div class="form-group">
        <label for="si-no" class="form-label">No. Invoice</label>
        <input id="si-no" v-model="form.invoice_no" type="text" class="form-input" placeholder="INV-S-XXXXXX">
      </div>
      <div class="form-group">
        <label for="si-sale" class="form-label">Sale Reference</label>
        <CustomSelect id="si-sale" v-model="form.sale_id" :options="siSaleOptions" placeholder="-- Select Sale --" class="form-select" @update:modelValue="onSaleChange" />
      </div>
      <div class="form-group">
        <label for="si-customer" class="form-label">Customer</label>
        <CustomSelect id="si-customer" v-model="form.customer_id" :options="siCustomerOptions" placeholder="-- Select Customer --" class="form-select" />
      </div>
      <div class="form-group">
        <label for="si-due" class="form-label">Due Date</label>
        <input id="si-due" v-model="form.due_date" type="date" class="form-input">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="si-subtotal" class="form-label">Subtotal (Rp)</label>
          <input id="si-subtotal" v-model.number="form.subtotal" type="number" class="form-input" min="0">
        </div>
        <div class="form-group">
          <label for="si-svc" class="form-label">Service Fee (Rp)</label>
          <input id="si-svc" v-model.number="form.service_charge" type="number" class="form-input" min="0">
        </div>
      </div>
      <div class="form-group">
        <label for="si-tax" class="form-label">Tax (Rp)</label>
        <input id="si-tax" v-model.number="form.tax" type="number" class="form-input" min="0">
      </div>
      <div class="form-group">
        <label for="si-discount" class="form-label">Discount (Rp)</label>
        <input id="si-discount" v-model.number="form.discount" type="number" class="form-input" min="0">
      </div>
      <div class="sale-summary">
        <div class="summary-row summary-total"><span>Total</span><span>{{ formatRupiah(calcTotal) }}</span></div>
      </div>
      <div class="form-group">
        <label for="si-status" class="form-label">Status</label>
        <CustomSelect id="si-status" v-model="form.status" :options="siStatusOptions" class="form-select" />
      </div>
    </FormModal>
    <ConfirmDialog :open="showConfirm" title="Delete Sales Invoice" :message="`Are you sure you want to delete invoice '${deletingItem?.invoice_no}'?`" @close="showConfirm = false" @confirm="handleDelete" />

    <HardDeleteDialog
      :open="hardDelete.show"
      title="Hapus Permanen Sales Invoice"
      :item-label="hardDelete.expected"
      :expected="hardDelete.expected"
      :confirm-valid="hardDelete.confirmed"
      :show-cascade-option="true"
      :cascade="hardDelete.cascade"
      @update:cascade="hardDelete.cascade = $event"
      @update:input="hardDelete.input = $event"
      @confirm="hardDelete.confirm"
      @close="hardDelete.close"
    />

    <FormModal :open="showDetail" :title="detailItem ? `Invoice Details ${detailItem.invoice_no}` : 'Invoice Details'" @close="showDetail = false">
      <template v-if="detailItem">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px;">
          <div class="form-group">
            <label class="form-label">No. Invoice</label>
            <div>{{ detailItem.invoice_no }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Customer</label>
            <div>{{ customerName(detailItem.customer_id) }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Sale Ref.</label>
            <div>{{ saleRef(detailItem.sale_id) }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">PO No.</label>
            <div style="font-weight: 500;">{{ detailItem.sale?.po_no || findSale(detailItem.sale_id)?.po_no || detailItem.po_no || '-' }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Total</label>
            <div>{{ formatRupiah(detailItem.total || detailItem.subtotal || 0) }}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Approval Status</label>
            <span :class="getInvoiceApprovalStatus(detailItem) === 'approved' ? 'badge badge-info' : getInvoiceApprovalStatus(detailItem) === 'rejected' ? 'badge badge-danger' : 'badge badge-warning'">
              {{ getInvoiceApprovalStatus(detailItem) === 'approved' ? 'Approved' : getInvoiceApprovalStatus(detailItem) === 'rejected' ? 'Rejected' : 'Pending' }}
            </span>
          </div>
          <div class="form-group">
            <label class="form-label">Payment Status</label>
            <span :class="getInvoicePaymentStatus(detailItem) === 'paid' ? 'badge badge-success' : getInvoicePaymentStatus(detailItem) === 'overdue' ? 'badge badge-danger' : getInvoicePaymentStatus(detailItem) === 'partially_paid' ? 'badge badge-info' : 'badge badge-warning'">
              {{ getInvoicePaymentStatus(detailItem) === 'paid' ? 'Paid' : getInvoicePaymentStatus(detailItem) === 'overdue' ? 'Overdue' : getInvoicePaymentStatus(detailItem) === 'partially_paid' ? 'Partial' : 'Unpaid' }}
            </span>
          </div>
        </div>

        <div class="form-section-title" style="margin-bottom: 8px;">Payment History</div>
        <div v-if="invoicePayments(detailItem).length > 0" style="border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden;">
          <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: var(--font-size-sm);">
            <thead style="background: var(--color-surface-raised); border-bottom: 1px solid var(--color-border);">
              <tr>
                <th style="padding: 12px;">Payment No.</th>
                <th style="padding: 12px;">Date</th>
                <th style="padding: 12px;">Method / Bank</th>
                <th style="padding: 12px;">Ref No.</th>
                <th style="padding: 12px; text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(pay, idx) in invoicePayments(detailItem)" :key="idx" style="border-bottom: 1px solid var(--color-border-light);">
                <td style="padding: 12px;">{{ pay.payment_no || '-' }}</td>
                <td style="padding: 12px;">{{ pay.payment_date ? String(pay.payment_date).substring(0, 10) : '-' }}</td>
                <td style="padding: 12px;">{{ pay.bank_name || '-' }}</td>
                <td style="padding: 12px;">{{ pay.reference_no || '-' }}</td>
                <td style="padding: 12px; text-align: right; font-weight: 600; color: var(--color-success);">{{ formatRupiah(pay.amount || 0) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else style="padding: 16px; text-align: center; color: var(--color-text-muted); background: var(--color-surface); border-radius: var(--radius-md);">
          No payment history yet.
        </div>
      </template>
      <template #footer>
        <button class="btn btn-outline" @click="showDetail = false">Close</button>
      </template>
    </FormModal>
  </div>
</template>

<style scoped>
.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-base);
}
.sale-summary {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-md);
  border-radius: var(--radius-base);
  background: var(--color-surface-raised);
}
.summary-row {
  display: flex;
  justify-content: space-between;
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
}
.summary-total {
  font-weight: var(--font-weight-bold);
  color: var(--color-text);
}

.filter-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  background: var(--color-surface, #ffffff);
  padding: 16px;
  border-radius: var(--radius-lg, 12px);
  border: 1px solid var(--color-border-light, #e2e8f0);
  margin-bottom: 20px;
  box-shadow: 0 1px 3px rgba(0,0,0,0.03);
}

.filter-inputs {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}

.filter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.filter-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--color-text-muted, #64748b);
  letter-spacing: 0.5px;
}

.filter-input {
  padding: 7px 12px;
  font-size: 13px;
  border-radius: 6px;
  border: 1px solid var(--color-border, #cbd5e1);
  background: var(--color-background, #ffffff);
}

.filter-reset-btn {
  height: 35px;
  align-self: flex-end;
}

.export-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.btn-export-pdf {
  display: flex;
  align-items: center;
  background: #dc2626;
  color: white;
  border: none;
  padding: 8px 14px;
  border-radius: 6px;
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-export-pdf:hover {
  background: #b91c1c;
  transform: translateY(-1px);
}

.btn-export-excel {
  display: flex;
  align-items: center;
  background: #16a34a;
  color: white;
  border: none;
  padding: 8px 14px;
  border-radius: 6px;
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}
.btn-export-excel:hover {
  background: #15803d;
  transform: translateY(-1px);
}

.btn-export-excel:disabled,
.btn-export-pdf:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  transform: none;
}

.form-section-title {
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--color-text);
}

/* Per-Row Export Action Buttons & Separator */
.row-actions-container {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}

.action-btn--pdf {
  background: #fee2e2 !important;
  color: #dc2626 !important;
  border: 1px solid #fca5a5 !important;
}
.action-btn--pdf:hover {
  background: #dc2626 !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(220, 38, 38, 0.35);
}

.action-btn--excel {
  background: #dcfce7 !important;
  color: #15803d !important;
  border: 1px solid #86efac !important;
}
.action-btn--excel:hover {
  background: #15803d !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(21, 128, 61, 0.35);
}

.action-btn--receipt {
  background: #e0f2fe !important;
  color: #0284c7 !important;
  border: 1px solid #7dd3fc !important;
}
.action-btn--receipt:hover {
  background: #0284c7 !important;
  color: #ffffff !important;
  transform: translateY(-1px);
  box-shadow: 0 2px 6px rgba(2, 132, 199, 0.35);
}

.action-divider {
  display: inline-block;
  width: 1px;
  height: 22px;
  background-color: #cbd5e1;
  margin: 0 3px;
  flex-shrink: 0;
}

</style>
