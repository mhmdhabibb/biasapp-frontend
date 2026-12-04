<script setup lang="ts">
// @ts-nocheck
import CustomSelect from "@/components/ui/CustomSelect.vue";
import DataTable from "@/components/ui/DataTable.vue";
import FormModal from "@/components/ui/FormModal.vue";
import PageHeader from "@/components/ui/PageHeader.vue";
import { useMasterStore } from "@/composables/useMasterStore";
import { useIsSuperadmin } from "@/composables/useHardDelete";
import { usePermission } from "@/composables/usePermission";
import { resources } from "@/services/resource.service";
import type { ContractItem, TableColumn } from "@/types";
import { getBiasLogoSync } from "@/utils/lazyLogo";
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";

const { can } = usePermission();
const isSuperadmin = useIsSuperadmin();
const route = useRoute()
const { ensureResourcesLoaded } = useMasterStore()

const {
  contractItems: data,
  customers,
  units,
  findCustomer,
  findUnit,
  formatUnitDisplayName,
} = useMasterStore();

const columns: TableColumn[] = [
  { key: "contract_no", label: "Contract No." },
  { key: "customer_id", label: "Company" },
  { key: "item_count", label: "Units" },
  { key: "pic_name", label: "PIC Name" },
  { key: "start_date", label: "Start Date" },
  { key: "end_date", label: "End Date" },
  { key: "monthly_rent_fee", label: "Total" },
  { key: "status", label: "Status" },
];

const groupedContracts = computed(() => {
  const groups = new Map<string, any>();
  for (const item of data.value as any[]) {
    const contractId = item.contract_id || item.contract?.id;
    const contractNo = item.contract?.contract_no || item.contract_no;
    const key = contractId
      ? `id:${contractId}`
      : contractNo
        ? `no:${contractNo}`
        : `item:${item.id}`;
    const group = groups.get(key);
    if (group) {
      group.items.push(item);
      group.monthly_rent_total += Number(item.monthly_rent_fee || 0);
    } else {
      groups.set(key, {
        ...item,
        items: [item],
        monthly_rent_total: Number(item.monthly_rent_fee || 0),
      });
    }
  }
  return Array.from(groups.values()).map((group) => ({
    ...group,
    item_count: group.items.length,
  }));
});

const showModal = ref(false);
const showDetailModal = ref(false);
const showConfirm = ref(false);
const editingItem = ref<ContractItem | null>(null);
const deletingItem = ref<ContractItem | null>(null);
const detailItem = ref<any>(null);
const paperSizes = ref<{ id: string; name: string }[]>([]);
const paperTypes = ref<{ id: string; name: string }[]>([]);

function paperSizeName(id: any): string {
  if (!id) return "Semua ukuran";
  const found = (paperSizes.value as any[]).find(
    (x: any) => String(x.id) === String(id),
  );
  return found ? found.name : String(id).slice(0, 8);
}

function paperTypeName(id: any): string {
  if (!id) return "";
  const found = (paperTypes.value as any[]).find(
    (x: any) => String(x.id) === String(id),
  );
  return found ? found.name : String(id).slice(0, 8);
}

function rateLabel(r: any): string {
  let size = r?.paper_size?.name || "";
  if (!size) {
    if (!r?.paper_size_id) {
      size = "Semua ukuran";
    } else {
      const found = (paperSizes.value as any[]).find(
        (x: any) => String(x.id) === String(r.paper_size_id),
      );
      size = found ? found.name : "";
    }
  }
  let type = r?.paper_type?.name || "";
  if (!type && r?.paper_type_id) {
    const found = (paperTypes.value as any[]).find(
      (x: any) => String(x.id) === String(r.paper_type_id),
    );
    type = found ? found.name : "";
  }
  if (size && type) return `${size} / ${type}`;
  return size || type || "-";
}

onMounted(async () => {
  await ensureResourcesLoaded(route.path)
  try {
    const res = await resources.paperSizes.list();
    paperSizes.value = res.data as any;
  } catch (e) {}
  try {
    const resT = await resources.paperTypes.list();
    paperTypes.value = resT.data as any;
  } catch (e) {}

  const printContractId = String(route.query.print_contract || "").trim();
  if (printContractId) {
    const item = (data.value as any[]).find(
      (row: any) =>
        String(row.contract_id || row.contract?.id || "") === printContractId,
    );
    if (item) printContract(item, true);
  }
});
const customerOptions = computed(() =>
  (customers.value as any[]).map((c: any) => ({
    value: c.id,
    label: c.company_name || c.name || "-",
  })),
);
const unitOptions = computed(() =>
  (units.value as any[]).map((u: any) => ({
    value: u.id,
    label: `${formatUnitDisplayName(u)} (S/N: ${u.serial_no || '-'})`,
  })),
);
const statusOptions = [
  { value: "active", label: "Active" },
  { value: "expired", label: "Expired" },
  { value: "terminated", label: "Terminated" },
];
const form = reactive({
  contract_no: "",
  customer_id: null as string | null,
  unit_id: null as string | null,
  start_date: "",
  end_date: "",
  location: "",
  total_value: 0,
  free_quota_color: 0,
  rates: [] as any[],
  status: "active",
});

function addRate() {
  form.rates.push({
    paper_size_id: "",
    rate_per_page_bw: 0,
    rate_per_page_color: 0,
  });
}

function removeRate(index: number) {
  form.rates.splice(index, 1);
}

function formatRomanMonth(monthIndex: number): string {
  const romans = [
    "I",
    "II",
    "III",
    "IV",
    "V",
    "VI",
    "VII",
    "VIII",
    "IX",
    "X",
    "XI",
    "XII",
  ];
  return romans[monthIndex] || "I";
}

function generateContractNumber(date: Date = new Date()): string {
  const romanMonth = formatRomanMonth(date.getMonth());
  const year = date.getFullYear();
  const suffix = `/BiAS-PSMMF/${romanMonth}-${year}`;
  const maxSequence = (data.value || []).reduce((max: number, item: any) => {
    const number = item.contract?.contract_no || item.contract_no || "";
    if (!number.endsWith(suffix)) return max;
    const sequence = Number(number.slice(0, -suffix.length));
    return Number.isInteger(sequence) ? Math.max(max, sequence) : max;
  }, 0);
  return `${String(maxSequence + 1).padStart(3, "0")}${suffix}`;
}

const defaultForm = { ...form };

function openAdd() {
  editingItem.value = null;
  const autoNo = generateContractNumber(new Date());
  Object.assign(form, { ...defaultForm, contract_no: autoNo, rates: [] });
  showModal.value = true;
}

function openEdit(item: any) {
  editingItem.value = item;
  Object.assign(form, {
    contract_no: item.contract?.contract_no || item.contract_no,
    customer_id: item.contract?.customer_id || item.customer_id,
    unit_id: item.unit_id,
    start_date: item.contract?.start_date
      ? item.contract.start_date.slice(0, 10)
      : item.start_date,
    end_date: item.contract?.end_date
      ? item.contract.end_date.slice(0, 10)
      : item.end_date,
    location: item.contract?.location || item.placement_location || "",
    total_value: item.contract?.total_value || item.monthly_rent_fee || 0,
    free_quota_color: item.free_quota_color || item.free_copy_quota || 0,
    rates: Array.isArray(item.rates)
      ? item.rates.map((r: any) => ({
          paper_size_id: r.paper_size_id,
          rate_per_page_bw: r.rate_per_page_bw,
          rate_per_page_color: r.rate_per_page_color,
        }))
      : [],
    status: item.status,
  });
  showModal.value = true;
}

function handleSubmit() {
  if (!form.contract_no.trim()) return;
  if (editingItem.value) {
    const idx = data.value.findIndex((d) => d.id === editingItem.value!.id);
    if (idx >= 0)
      data.value[idx] = {
        ...data.value[idx]!,
        ...form,
        updated_at: new Date().toISOString(),
      };
  } else {
    data.value.push({
      id: Date.now(),
      ...form,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    });
  }
  showModal.value = false;
}

function openDelete(item: ContractItem) {
  deletingItem.value = item;
  showConfirm.value = true;
}
function handleDelete() {
  if (deletingItem.value)
    data.value = data.value.filter((d) => d.id !== deletingItem.value!.id);
  showConfirm.value = false;
}

function openDetail(item: any) {
  detailItem.value = item;
  showDetailModal.value = true;
}

function getContractUnits(item: any): any[] {
  if (!item) return [];
  const cNo = item.contract?.contract_no || item.contract_no;
  const cId = item.contract_id || item.contract?.id;

  let matches = data.value.filter((d: any) => {
    const dNo = d.contract?.contract_no || d.contract_no;
    const dId = d.contract_id || d.contract?.id;
    if (cNo && dNo) return cNo === dNo;
    if (cId && dId) return cId === dId;
    return false;
  });

  if (!matches || matches.length === 0) {
    matches = [item];
  }
  return matches;
}

function generateContractHTML(item: any): string {
  const unitsInContract = getContractUnits(item);
  const totalUnitsCount = unitsInContract.length;

  const hasCopier = unitsInContract.some((uItem: any) => {
    const targetUnit = findUnit(uItem.unit_id) || uItem.unit;
    return (
      targetUnit?.is_copier === true ||
      targetUnit?.is_copier === 1 ||
      uItem.unit?.is_copier === true ||
      uItem.is_copier === true
    );
  });
  const hasOtherEquipment = unitsInContract.some((uItem: any) => {
    const targetUnit = findUnit(uItem.unit_id) || uItem.unit;
    const isCopier =
      targetUnit?.is_copier === true ||
      targetUnit?.is_copier === 1 ||
      uItem.unit?.is_copier === true ||
      uItem.is_copier === true;
    return !isCopier;
  });

  let machineTypeName = "MESIN FOTOCOPY";
  let machineWord = "mesin fotocopy";

  if (hasCopier && hasOtherEquipment) {
    machineTypeName = "MESIN FOTOCOPY DAN PERALATAN";
    machineWord = "mesin fotocopy dan peralatan";
  } else if (hasOtherEquipment && !hasCopier) {
    machineTypeName = "PERALATAN";
    machineWord = "peralatan";
  }

  const customerId = item.contract?.customer_id || item.customer_id;
  const customer =
    findCustomer(customerId) || item.customer || item.contract?.customer;
  const custName = customer?.company_name || customer?.name || "";
  const custAddress = customer?.address || "-";
  const custPhone = customer?.phone || "-";
  const custPicName = customer?.pic_name || "-";
  const custFax = customer?.fax || "-";
  const custPicPosition = customer?.pic_position || "-";
  const custEmail = customer?.email || "-";
  const signature = String(customer?.signature || "");
  const customerSignatureHtml =
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(signature)
      ? `<img src="${signature}" alt="Tanda tangan customer" style="display:block;max-width:180px;height:60px;object-fit:contain;margin:0 auto 6px;">`
      : "";
  const contractNo = item.contract?.contract_no || item.contract_no || "";
  const startDate = item.contract?.start_date
    ? item.contract.start_date.slice(0, 10)
    : item.start_date
      ? item.start_date.slice(0, 10)
      : "";
  const endDate = item.contract?.end_date
    ? item.contract.end_date.slice(0, 10)
    : item.end_date
      ? item.end_date.slice(0, 10)
      : "";

  const sumUnitsFee = unitsInContract.reduce(
    (sum: number, u: any) => sum + (u.monthly_rent_fee || u.total_value || 0),
    0,
  );
  const totalMonthlyFee =
    sumUnitsFee > 0
      ? sumUnitsFee
      : item.contract?.total_value || item.monthly_rent_fee || 0;
  // Kumpulkan SEMUA rates dari SEMUA unit dalam kontrak ini,
  // supaya item > 1 dengan ukuran/tipe/rate berbeda semuanya tampil.
  const allRates: any[] = [];
  for (const uItem of unitsInContract) {
    const uRates = Array.isArray(uItem.rates) ? uItem.rates : [];
    const uLoc =
      uItem.contract?.location ||
      uItem.placement_location ||
      uItem.location ||
      "";
    for (const r of uRates) {
      allRates.push({ ...r, _unitLoc: uLoc, _unitId: uItem.unit_id });
    }
  }
  // Fallback ke item tunggal bila grouping gagal
  if (allRates.length === 0 && Array.isArray(item.rates)) {
    for (const r of item.rates) allRates.push(r);
  }
  const fmtRpPrint = (n: any) =>
    "Rp " + (Number(n) || 0).toLocaleString("id-ID") + ",-";
  const rateRowsHtml =
    allRates.length > 0
      ? allRates
          .map((r: any) => {
            const label = rateLabel(r);
            const isBW = r.quota_applies_to === "bw";
            const isBoth = r.quota_applies_to === "both";
            let freeTxt = "";
            if (isBoth) {
              const fBW = Number(r.free_quota_bw) || 0;
              const fColor = Number(r.free_quota_color) || 0;
              if (fBW > 0 || fColor > 0) {
                freeTxt = ` (termasuk free ${fBW} lbr BW & ${fColor} lbr warna/bln)`;
              }
            } else {
              const free = Number(
                isBW ? r.free_quota_bw : r.free_quota_color,
              ) || 0;
              if (free > 0) {
                freeTxt = ` (termasuk ${free} lbr/bln cetak ${isBW ? "BW" : "warna"})`;
              }
            }
            const locTxt = r._unitLoc ? ` — ${r._unitLoc}` : "";
            return `<tr>
              <td class="col-dash">-</td>
              <td>${label}${locTxt}${freeTxt}: BW ${fmtRpPrint(r.rate_per_page_bw)}/lbr, Warna ${fmtRpPrint(r.rate_per_page_color)}/lbr</td>
              <td class="col-amount"></td>
            </tr>`;
          })
          .join("")
      : `<tr>
          <td class="col-dash">-</td>
          <td>Biaya per lembar untuk cetak hitam putih : ${fmtRpPrint(150)}/lbr</td>
          <td class="col-amount"></td>
        </tr>
        <tr>
          <td class="col-dash">-</td>
          <td>Biaya per lembar setelah free quota warna : ${fmtRpPrint(1300)}/lbr</td>
          <td class="col-amount"></td>
        </tr>`;
  const freeQuota = item.free_quota_color || item.free_copy_quota || 0;

  const d = new Date(startDate || new Date());
  const bulanNama = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  const hariNama = [
    "Minggu",
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu",
  ];
  const dayName = hariNama[d.getDay()];
  const dateNum = d.getDate();
  const monthName = bulanNama[d.getMonth()];
  const yearNum = d.getFullYear();

  // Format "2026-10-02" -> "2 Oktober 2026" untuk teks kontrak
  const formatTanggalID = (s: any): string => {
    if (!s) return "-";
    const m = String(s).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(s).slice(0, 10);
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const dd = Number(m[3]);
    if (!mo || mo < 1 || mo > 12 || !dd) return String(s).slice(0, 10);
    return `${dd} ${bulanNama[mo - 1]} ${y}`;
  };

  const ejaAngka = (n: number): string => {
    const kata = [
      "Nol",
      "Satu",
      "Dua",
      "Tiga",
      "Empat",
      "Lima",
      "Enam",
      "Tujuh",
      "Delapan",
      "Sembilan",
      "Sepuluh",
      "Sebelas",
    ];
    if (n <= 11) return kata[n];
    if (n < 20) return ejaAngka(n - 10) + " Belas";
    if (n < 100) {
      const puluhan = Math.floor(n / 10);
      const sisa = n % 10;
      return (
        ejaAngka(puluhan) + " Puluh" + (sisa > 0 ? " " + ejaAngka(sisa) : "")
      );
    }
    if (n < 200)
      return "Seratus" + (n % 100 > 0 ? " " + ejaAngka(n % 100) : "");
    if (n < 1000)
      return (
        ejaAngka(Math.floor(n / 100)) +
        " Ratus" +
        (n % 100 > 0 ? " " + ejaAngka(n % 100) : "")
      );
    if (n < 2000)
      return "Seribu" + (n % 1000 > 0 ? " " + ejaAngka(n % 1000) : "");
    if (n < 1000000)
      return (
        ejaAngka(Math.floor(n / 1000)) +
        " Ribu" +
        (n % 1000 > 0 ? " " + ejaAngka(n % 1000) : "")
      );
    return n.toString();
  };

  let durationText = "2 (dua) tahun";
  if (startDate && endDate) {
    const s = new Date(startDate);
    const e = new Date(endDate);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
      let years = e.getFullYear() - s.getFullYear();
      let months = e.getMonth() - s.getMonth();
      let days = e.getDate() - s.getDate();
      if (days < 0) {
        months--;
      }
      if (months < 0) {
        years--;
        months += 12;
      }

      if (days >= 28) {
        months++;
        if (months === 12) {
          years++;
          months = 0;
        }
      }

      const parts = [];
      if (years > 0) {
        parts.push(`${years} (${ejaAngka(years).toLowerCase()}) tahun`);
      }
      if (months > 0) {
        parts.push(`${months} (${ejaAngka(months).toLowerCase()}) bulan`);
      }

      if (parts.length > 0) {
        durationText = parts.join(" dan ");
      }
    }
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Perjanjian - ${contractNo}</title>
        <link rel="icon" type="image/png" href="/bias-favicon.png">
        <style>
          @page { size: A4; margin: 1.8cm 2cm 2.2cm 2cm; }
          /* Nomor halaman cetak rata kiri di tiap halaman: "2 | P a g e". */
          @page {
            @bottom-left {
              content: counter(page) "  |  P a g e";
              font-family: "Times New Roman", Times, serif;
              font-size: 9pt;
              color: #000;
            }
          }
          body { font-family: "Times New Roman", Times, serif; font-size: 11pt; line-height: 1.45; color: #000; margin: 0; padding: 0; text-align: justify; orphans: 3; widows: 3; }

          /* Header */
          .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 15px; border-bottom: 2px solid #000; padding-bottom: 10px; }
          .header-left { display: flex; align-items: center; gap: 15px; }
          .header-logo { width: 48px; height: 48px; object-fit: contain; }
          .header-title-company { font-family: Arial, sans-serif; }
          .header-title-company h1 { margin: 0; font-size: 15pt; color: #002b5e; font-weight: 900; letter-spacing: 0.5px; }
          .header-title-company h2 { margin: 0; font-size: 10.5pt; color: #333; font-weight: bold; font-style: italic; }
          .header-right { font-family: Arial, sans-serif; font-size: 8pt; text-align: right; line-height: 1.25; font-weight: bold; }

          .doc-title { text-align: center; margin-top: 15px; margin-bottom: 20px; }
          .doc-title h3 { margin: 0; font-size: 13.5pt; text-decoration: underline; font-weight: bold; letter-spacing: 0.5px; }
          .doc-title p { margin: 3px 0 0 0; font-size: 10pt; font-weight: bold; }

          .content-block { margin-bottom: 12px; }
          .indent { padding-left: 25px; }

          .party-info { display: grid; grid-template-columns: 25px 140px 10px 1fr; margin-bottom: 4px; }

          /* Pasal boleh mengalir lintas halaman agar tidak ada ruang kosong
             besar di bawah halaman; judul pasal selalu menempel dengan
             ayat pertamanya, tiap ayat diusahakan tidak terpotong. */
          .pasal-block { margin-top: 15px; }
          .pasal-title { text-align: center; font-weight: bold; margin-top: 16px; margin-bottom: 8px; page-break-after: avoid; }

          .list-item { display: flex; margin-bottom: 6px; page-break-inside: avoid; }
          .list-item .bullet { width: 35px; flex-shrink: 0; text-align: right; padding-right: 12px; }
          .list-item .text { flex-grow: 1; }

          .price-table { width: 100%; margin-top: 5px; border: none; border-collapse: collapse; font-size: 11pt; page-break-inside: avoid; }
          .price-table td { padding: 1px 0; vertical-align: top; }
          .price-table .col-dash { width: 20px; }
          .price-table .col-amount { white-space: nowrap; text-align: right; width: 140px; }

          .unit-info-grid { display: grid; grid-template-columns: 160px 15px 1fr; row-gap: 2px; margin-left: 20px; margin-top: 4px; }
          /* Tiap unit utuh tidak terpotong, tapi antar-unit boleh ganti halaman
             agar tidak ada ruang kosong besar. */
          .unit-block { page-break-inside: avoid; }

          .signature-section { display: flex; justify-content: space-between; margin-top: 40px; text-align: center; page-break-inside: avoid; }
          .signature-box { width: 45%; display: flex; flex-direction: column; justify-content: space-between; min-height: 140px; }
          .signature-box-top { font-weight: bold; }
          .signature-box-bottom { margin-top: auto; }
          .signature-name { font-weight: bold; text-decoration: underline; }
          .signature-title { font-style: italic; }
          .signature-nip { margin-top: 0px; }
        </style>
      </head>
      <body>
        <div class="contract-container">
          <!-- Header -->
          <div class="header">
            <div class="header-left">
              <img class="header-logo" src="${getBiasLogoSync()}" alt="BiAS Logo" />
              <div class="header-title-company">
                <h1>PT. BIAS SURYA TEKNOLOGI</h1>
                <h2>Your Office Solution</h2>
              </div>
            </div>
            <div class="header-right">
             Ruko Puri Mas I Blok A No.40 teluk tering<br>
              Batam Centre<br>
              Phone +62 778 468017<br>
              Fax +62 778 468017<br>
              Batam, Kepulauan Riau
            </div>
          </div>

          <!-- Judul Dokumen -->
          <div class="doc-title">
            <h3>PERJANJIAN SEWA MENYEWA ${machineTypeName}</h3>
            <p>Nomor : ${contractNo} - ${custName}</p>
          </div>

          <!-- Pembukaan -->
          <div class="content-block">
            <b>PERJANJIAN SEWA MENYEWA ${machineTypeName}</b> (selanjutnya disebut sebagai "Perjanjian") dibuat dan ditandatangani pada hari ${dayName}, tanggal ${ejaAngka(dateNum)} bulan ${monthName} tahun ${ejaAngka(yearNum)} (${String(dateNum).padStart(2, "0")} ${monthName} ${yearNum}), oleh dan antara:
          </div>

          <!-- Pihak Pertama -->
          <div class="content-block indent">
            <div class="party-info">
              <div>1.</div><div>Nama</div><div>:</div><div><b>Rosmalinda Hutagalung</b></div>
              <div></div><div>Nama Perusahaan</div><div>:</div><div><b>PT. BIAS SURYA TEKNOLOGI</b></div>
              <div></div><div>Alamat</div><div>:</div><div>Ruko Puri Mas Blok A No.40, Batam Centre, Batam</div>
              <div></div><div>Telepon</div><div>:</div><div>+62 811.704.5657</div>
              <div></div><div>Email</div><div>:</div><div>bias.bst@gmail.com</div>
              <div></div><div>Jabatan</div><div>:</div><div><b>Direktur</b></div>
            </div>
            <br>Selanjutnya disebut sebagai <b>PIHAK PERTAMA</b>
          </div>

          <!-- Pihak Kedua -->
          <div class="content-block indent">
            <div class="party-info">
              <div>2.</div><div>Nama</div><div>:</div><div><b>${custPicName}</b></div>
              <div></div><div>Nama Kantor</div><div>:</div><div><b>${custName}</b></div>
              <div></div><div>Alamat</div><div>:</div><div>${custAddress}</div>
              <div></div><div>Telepon</div><div>:</div><div>${custPhone}</div>
              <div></div><div>Fax</div><div>:</div><div>${custFax}</div>
              <div></div><div>Jabatan</div><div>:</div><div><b>${custPicPosition}</b></div>
            </div>
            <br>Selanjutnya disebut sebagai <b>PIHAK KEDUA</b>
          </div>

          <div class="content-block">
            Pihak Pertama dan Pihak Kedua selanjutnya secara bersama-sama disebut sebagai "Para Pihak" dalam Perjanjian ini.
          </div>

          <div class="content-block">
            Para Pihak dengan ini menyatakan hal-hal sebagai berikut:
          </div>

          <div class="list-item">
            <div class="bullet">a.</div>
            <div class="text">Bahwa Pihak Pertama adalah perusahaan yang berpengalaman dalam bidang penyewaan ${machineWord} <i>(service)</i>;</div>
          </div>
          <div class="list-item">
            <div class="bullet">b.</div>
            <div class="text">Bahwa Pihak Kedua adalah kantor yang berlokasi di Batam yang dalam operasionalnya membutuhkan jasa penyewaan ${machineWord};</div>
          </div>
          <div class="list-item">
            <div class="bullet">c.</div>
            <div class="text">Bahwa Pihak Kedua setuju untuk menunjuk Pihak Pertama guna menyediakan <i>(service)</i> untuk pengadaan ${machineWord}, termasuk layanan teknis <i>(service)</i>;</div>
          </div>
          <div class="list-item">
            <div class="bullet">d.</div>
            <div class="text">Bahwa Para Pihak setuju untuk menggunakan ${totalUnitsCount} (${ejaAngka(totalUnitsCount).toLowerCase()}) unit ${machineWord} milik Pihak Pertama, yang ditempatkan di lokasi dan dengan rincian sebagai berikut:</div>
          </div>

          <!-- Detail Unit -->
          <div style="margin-top: 10px; margin-bottom: 15px;">
            ${unitsInContract
              .map((uItem: any, index: number) => {
                const targetUnit = findUnit(uItem.unit_id) || uItem.unit;
                const isCopier =
                  targetUnit?.is_copier === true ||
                  targetUnit?.is_copier === 1 ||
                  uItem.unit?.is_copier === true ||
                  uItem.is_copier === true;
                const uName = unitOnlyName(uItem.unit_id, uItem.unit);
                const uBrand =
                  uItem.unit?.brand?.name || targetUnit?.brand?.name || "-";
                const uSerial = unitSerialNo(uItem.unit_id, uItem.unit);
                const uLoc =
                  uItem.contract?.location ||
                  uItem.placement_location ||
                  uItem.location ||
                  "-";
                const uStartBw =
                  uItem.start_mono_value || uItem.start_meter_bw || 0;
                const uStartColor =
                  uItem.start_color_value || uItem.start_meter_color || 0;

                const showMeter = isCopier || uStartBw > 0 || uStartColor > 0;

                const meterRows = [];
                if (uStartBw > 0) meterRows.push(`<div>Meter Awal</div><div>:</div><div>${uStartBw} (B/W)</div>`);
                if (uStartColor > 0) meterRows.push(`<div>Meter Awal</div><div>:</div><div>${uStartColor} (Warna)</div>`);
                if (meterRows.length === 0) meterRows.push(`<div>Meter Awal</div><div>:</div><div>${uStartBw} (B/W)</div>`);

                const meterHtml = showMeter ? meterRows.join("\n") : "";

                const uRates = Array.isArray(uItem.rates) ? uItem.rates : [];
                const uRatesHtml =
                  uRates.length > 0
                    ? `<div>Rate/Ukuran</div><div>:</div><div>${uRates
                        .map((r: any) => {
                          const lbl = rateLabel(r);
                          const bw = (Number(r.rate_per_page_bw) || 0).toLocaleString("id-ID");
                          const cl = (Number(r.rate_per_page_color) || 0).toLocaleString("id-ID");
                          return `<b>${lbl}</b><br>BW Rp ${bw}, Warna Rp ${cl}`;
                        })
                        .join("<br>")}</div>`
                    : "";

                return `
                <div class="unit-block" style="margin-bottom: 12px;">
                  <div><b>${index + 1}. ${uLoc}</b></div>
                  <div class="unit-info-grid">
                    <div>Merek</div><div>:</div><div><b>${uBrand}</b></div>
                    <div>Tipe</div><div>:</div><div>${uName}</div>
                    <div>Nomor Seri</div><div>:</div><div>${uSerial}</div>
                    ${meterHtml}
                    ${uRatesHtml}
                    <div>Jumlah</div><div>:</div><div>1 (satu) Unit</div>
                  </div>
                </div>
              `;
              })
              .join("")}
          </div>

          <div class="content-block">
            untuk digunakan sebagai fasilitas operasional Pihak Kedua dengan syarat dan ketentuan sebagai berikut:
          </div>

          <!-- Pasal 1 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 1<br>
              JANGKA WAKTU PERJANJIAN
            </div>
            <div class="content-block">
              Para Pihak sepakat bahwa jangka waktu Perjanjian ini adalah ${durationText}, berlaku efektif sejak <b>${formatTanggalID(item.contract?.start_date)} s/d ${formatTanggalID(item.contract?.end_date)}</b> dan masa sewa dapat diperpanjang atas kesepakatan bersama dengan pemberitahuan terlebih dahulu dari Pihak Kedua selambat-lambatnya 2 (dua) minggu sebelum masa sewa berakhir. <i>Dan apabila tidak ada pemberitahuan, maka kontrak ini secara otomatis diperpanjang</i>.
            </div>
          </div>

          <!-- Pasal 2 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 2<br>
              HARGA SEWA DAN KETENTUAN PEMBAYARAN
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Harga Sewa yang disepakati oleh Para Pihak adalah sebagai berikut :
                <table class="price-table">
                  <tr>
                    <td class="col-dash">-</td>
                    <td>Sewa mesin per bulan per unit${hasCopier && freeQuota > 0 ? ` termasuk ${freeQuota} lbr/bln cetak warna` : ""}</td>
                    <td class="col-amount">${formatRupiah(totalMonthlyFee)}</td>
                  </tr>
                  ${hasCopier ? rateRowsHtml : ""}
                </table>
              </div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Harga Sewa di atas sudah termasuk layanan teknis <i>(service)</i>, biaya pengiriman, <i>maintenance</i>, <i>toner</i>, dan <i>sparepart</i>.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(3)</div>
              <div class="text">Pembayaran dilakukan setiap bulan, 30 (tiga puluh) hari setelah tagihan diterima oleh Pihak Kedua, sesuai dengan jadwal pembayaran yang telah disepakati bersama.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(4)</div>
              <div class="text">Perubahan ketentuan dan harga sewa setiap mesin dapat dilakukan dengan ketentuan yang mengacu pada kesepakatan bersama Para Pihak, dengan pemberitahuan tertulis selambat-lambatnya 25 (dua puluh lima) hari kerja sebelum perubahan berlaku. Apabila perubahan tersebut tidak disepakati bersama, Perjanjian ini dapat dibatalkan dengan pemberitahuan tertulis 5 (lima) hari kerja sebelumnya.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(5)</div>
              <div class="text">Pihak Pertama wajib menyerahkan tagihan yang telah divalidasi dengan tanda tangan perwakilan yang berwenang dari Pihak Pertama, dan Pihak Kedua berhak menolak tagihan yang tidak sesuai dengan validasi tersebut.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(6)</div>
              <div class="text">Pembayaran tagihan dapat dilakukan secara langsung atau ditransfer ke rekening Pihak Pertama, dengan rincian sebagai berikut:<br>
                <table style="width: 100%; margin-top: 5px; border: none; font-size: 11pt;">
                  <tr><td style="width: 150px; padding: 0;">Nama Rekening</td><td style="width: 10px; padding: 0;">:</td><td style="padding: 0;"><b>PT. BIAS SURYA TEKNOLOGI</b></td></tr>
                  <tr><td style="padding: 0;">Nomor Rekening</td><td style="padding: 0;">:</td><td style="padding: 0;">1060885757</td></tr>
                  <tr><td style="padding: 0;">Nama Bank</td><td style="padding: 0;">:</td><td style="padding: 0;">Bank Riau Kepri</td></tr>
                  <tr><td style="padding: 0;">Cabang</td><td style="padding: 0;">:</td><td style="padding: 0;">Batam</td></tr>
                </table>
              </div>
            </div>
          </div>

          <!-- Pasal 3 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 3<br>
              PAJAK
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Pajak yang timbul dari Perjanjian sewa ini ditanggung oleh Pihak Pertama (dibayarkan oleh Pihak Kedua dan dipotong langsung dari biaya sewa pada saat pembayaran). Pihak Kedua wajib memberikan bukti pembayaran pajak sebagaimana dimaksud dalam pasal ini.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Perubahan Peraturan Perpajakan Indonesia. Para Pihak sepakat untuk menyesuaikan Perjanjian ini terhadap seluruh perubahan Peraturan Perpajakan yang berlaku di Indonesia.</div>
            </div>
          </div>

          <!-- Pasal 4 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 4<br>
              KETENTUAN LAYANAN TEKNIS
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Para Pihak sepakat bahwa layanan teknis <i>(service)</i> termasuk <i>maintenance</i>, penggantian toner, dan sparepart sudah termasuk dalam Harga Sewa dan Pihak Pertama wajib memberikan layanan teknis <i>(service)</i> tersebut kepada Pihak Kedua selama jam kerja sebagaimana diatur dalam Pasal 4 ayat (2).</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Jam kerja Pihak Pertama adalah Senin sampai Jumat, mulai pukul 09.00 sampai 17.00 WIB. Panggilan servis yang dilakukan setelah pukul 15.30 akan dilayani pada hari berikutnya.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(3)</div>
              <div class="text">Teknisi Pihak Pertama akan mencatat pembacaan meter setiap mesin sebulan sekali pada tanggal yang telah disepakati, yaitu tanggal 30 (tiga puluh), dan catatan tersebut akan ditandatangani oleh kedua belah pihak yang ditunjuk oleh masing-masing Pihak.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(4)</div>
              <div class="text">Pihak Kedua dapat meminta penambahan mesin apabila diperlukan dengan melakukan pemesanan kepada Pihak Pertama dan menandatangani formulir konfirmasi serta daftar harga untuk mesin tersebut.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(5)</div>
              <div class="text">Pihak Kedua dapat meminta penggantian apabila mesin tidak berfungsi dengan baik tanpa dikenakan biaya pengiriman (biaya ditanggung oleh Pihak Pertama).</div>
            </div>
            <div class="list-item">
              <div class="bullet">(6)</div>
              <div class="text">Apabila kerusakan mesin terjadi akibat kelalaian Pihak Kedua, yang terlebih dahulu harus dibuktikan melalui pemeriksaan dan penyelidikan kronologis yang objektif sesuai dengan prosedur hukum yang berlaku, maka Pihak Pertama berhak mengenakan biaya tambahan sesuai dengan tingkat kerusakan, dan biaya tambahan tersebut harus diketahui oleh Pihak Kedua terlebih dahulu.</div>
            </div>
          </div>

          <!-- Pasal 5 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 5<br>
              PEMUTUSAN PERJANJIAN
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Apabila ${machineWord} dan <i>(service)</i> yang disediakan oleh Pihak Pertama tidak memuaskan dan setelah 3 (tiga) kali peringatan tertulis berturut-turut tidak menunjukkan perbaikan, maka Pihak Kedua berhak memutuskan Perjanjian ini secara sepihak kapan saja.</div>
            </div>
          </div>

          <!-- Pasal 6 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 6<br>
              KEADAAN KAHAR (FORCE MAJEURE)
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Keadaan Kahar adalah peristiwa yang secara langsung maupun tidak langsung mempengaruhi pelaksanaan pekerjaan, terjadi di luar kemampuan manusia dan tidak dapat diperkirakan sebelumnya.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Peristiwa yang termasuk dalam Keadaan Kahar antara lain, namun tidak terbatas pada:<br>
                &nbsp;&nbsp;a. Bencana alam (gempa bumi, banjir, wabah penyakit);<br>
                &nbsp;&nbsp;b. Tindakan sabotase, perang, kerusuhan nasional;<br>
                &nbsp;&nbsp;c. Tindakan pemerintah di bidang ekonomi dan keuangan <i>(government event)</i>;<br>
                &nbsp;&nbsp;d. Hujan terus-menerus yang menghambat pelaksanaan pekerjaan;<br>
                &nbsp;&nbsp;e. Pemberlakuan peraturan perundang-undangan yang berlaku.<br>
                &nbsp;&nbsp;f. Kebakaran
              </div>
            </div>
            <div class="list-item">
              <div class="bullet">(3)</div>
              <div class="text">Keadaan Kahar harus diberitahukan secara tertulis oleh Pihak yang terkena dampak kepada Pihak lainnya dalam waktu 7 (tujuh) hari kalender sejak terjadinya peristiwa tersebut, dengan disertai bukti yang sah dari instansi yang berwenang dan dampaknya terhadap pekerjaan. Apabila dalam 7 (tujuh) hari sejak diterimanya pemberitahuan tersebut Pihak penerima tidak memberikan tanggapan, maka Pihak tersebut dianggap menyetujui/mengakui Keadaan Kahar sebagaimana disampaikan oleh Pihak yang terkena dampak.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(4)</div>
              <div class="text">Kelalaian dalam memberitahukan Keadaan Kahar mengakibatkan batalnya klaim Keadaan Kahar tersebut.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(5)</div>
              <div class="text">Apabila terjadi Keadaan Kahar, Pihak tersebut dibebaskan dari kewajiban yang tertunda selama periode yang disebabkan oleh peristiwa tersebut, namun tidak dari kewajibannya sebelum terjadinya Keadaan Kahar. Kedua belah pihak sepakat bahwa apabila Keadaan Kahar terjadi selama 1 (satu) bulan berturut-turut, maka akan diadakan negosiasi ulang mengenai tindakan yang akan diambil sehubungan dengan Keadaan Kahar tersebut.</div>
            </div>
          </div>

          <!-- Pasal 7 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 7<br>
              PENGALIHAN
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Pihak Kedua setuju untuk tidak mengalihkan Perjanjian ini baik seluruhnya maupun sebagian tanpa persetujuan tertulis dari Pihak Pertama.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Pihak Kedua berjanji untuk menggunakan ${machineWord} sewaan dengan baik dan tidak dapat dipindahtangankan kepada pihak lain.</div>
            </div>
          </div>

          <!-- Pasal 8 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 8<br>
              KERAHASIAAN
            </div>
            <div class="content-block">
              Para Pihak dalam Perjanjian ini wajib menjaga kerahasiaan Perjanjian ini, ketentuan-ketentuannya dan segala hal yang berkaitan dengan Perjanjian ini (dan/atau informasi rahasia) serta tidak boleh mengungkapkan informasi dalam Perjanjian ini, selama dan setelah Perjanjian ini berakhir.
            </div>
          </div>

          <!-- Pasal 9 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 9<br>
              HUKUM YANG BERLAKU DAN PENYELESAIAN SENGKETA
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Perjanjian ini dan segala sesuatu yang timbul darinya tunduk pada hukum dan peraturan yang berlaku di Republik Indonesia.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Dalam hal terjadi perselisihan sehubungan dengan pelaksanaan Perjanjian ini, Para Pihak sepakat untuk menyelesaikannya secara musyawarah untuk mufakat.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(3)</div>
              <div class="text">Apabila dalam 40 (empat puluh) hari setelah perselisihan timbul tidak tercapai penyelesaian secara musyawarah, Para Pihak sepakat untuk menyelesaikannya di Pengadilan Negeri Batam.</div>
            </div>
          </div>

          <!-- Pasal 10 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 10<br>
              KORESPONDENSI
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Setiap pemberitahuan yang diperlukan berdasarkan Perjanjian ini harus diberikan atau dikirim melalui surat, kurir, e-mail atau faksimili ke alamat atau nomor faksimili masing-masing pihak/perwakilan sebagaimana tercantum di bawah ini atau ke alamat atau nomor faksimili yang diberikan oleh masing-masing pihak secara tertulis untuk keperluan masing-masing pihak.<br><br>
                <b>PT. BIAS SURYA TEKNOLOGI</b><br>
                Ruko Puri Mas Blok A No.40<br>
                Batam Centre, Batam<br>
                Telepon : +62 811.704.5657<br>
                Fax : -<br>
                Untuk Penerima : Linda Hoega<br>
                E-mail : bias.bst@gmail.com<br><br>

                <b>${custName.toUpperCase()}</b><br>
                ${custAddress}<br>
                Telepon : ${custPhone}<br>
                Fax : ${custFax}<br>
                Untuk Penerima : ${custPicName}<br>
                E-mail : ${custEmail}<br>
              </div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Para Pihak berhak mengubah alamat masing-masing dengan kewajiban saling memberitahukan selambat-lambatnya 7 (tujuh) hari kerja sejak tanggal perubahan.</div>
            </div>
          </div>

          <!-- Pasal 11 -->
          <div class="pasal-block">
            <div class="pasal-title">
              Pasal 11<br>
              KETENTUAN LAIN-LAIN
            </div>
            <div class="list-item">
              <div class="bullet">(1)</div>
              <div class="text">Para Pihak sepakat bahwa hal-hal yang belum cukup diatur dalam Perjanjian ini, termasuk namun tidak terbatas pada perubahan dan penambahan, akan diatur oleh Para Pihak dalam Addendum tersendiri yang merupakan bagian tidak terpisahkan dari Perjanjian ini.</div>
            </div>
            <div class="list-item">
              <div class="bullet">(2)</div>
              <div class="text">Para Pihak sepakat untuk melaksanakan Perjanjian ini dengan itikad baik dan penuh tanggung jawab.</div>
            </div>
          </div>

          <div class="content-block" style="margin-top: 25px; page-break-inside: avoid;">
            Demikianlah Perjanjian ini dibuat dan ditandatangani pada hari dan tanggal tersebut di atas, dalam rangkap 2 (dua), masing-masing bermeterai Rp.10.000,- dan mempunyai kekuatan hukum yang sama bagi Para Pihak.
          </div>

          <!-- Tanda Tangan -->
          <div class="signature-section">
            <div class="signature-box">
              <div class="signature-box-top">
                PT. BIAS SURYA TEKNOLOGI
              </div>
              <div class="signature-box-bottom">
                <div class="signature-name">Rosmalinda Hutagalung</div>
                <div class="signature-title">Direktur</div>
              </div>
            </div>
            <div class="signature-box">
              <div class="signature-box-top">
                <div>${custName.toUpperCase()}</div>
              </div>
              <div class="signature-box-bottom">
                ${customerSignatureHtml}
                <div class="signature-name">${custPicName}</div>
                ${custPicPosition ? `<div class="signature-title">${custPicPosition}</div>` : ""}
                <div class="signature-nip">${customer?.nip || customer?.pic_nip ? "NIP. " + (customer?.nip || customer?.pic_nip) : ""}</div>
              </div>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
  return html;
}

function printContract(item: any, inCurrentWindow = false) {
  const printWindow = inCurrentWindow ? window : window.open("", "_blank");
  if (!printWindow) return;
  const html = generateContractHTML(item);
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 500);
}

function downloadContractPDF(item: any) {
  // To get the exact same layout as native print (vector text, perfect page breaks),
  // we trigger the native print functionality. Browser security prevents silent PDF
  // downloads of native print, so the user must use 'Save as PDF'.
  printContract(item);
}

function formatRupiah(val: number): string {
  return "Rp " + val.toLocaleString("id-ID");
}

function formatDate(val: any): string {
  if (!val) return "-";
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).slice(0, 10);
  const day = String(d.getDate()).padStart(2, "0");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

function customerName(id: any): string {
  const c = findCustomer(id as any);
  return c ? c.company_name || c.name || "-" : "-";
}

function customerPicName(id: any): string {
  const c = findCustomer(id as any);
  return c ? c.pic_name || "-" : "-";
}

function customerPhone(id: any): string {
  const c = findCustomer(id as any);
  return c ? c.phone || "-" : "-";
}

function unitOnlyName(id: any, rowUnit?: any): string {
  const u = rowUnit || (id ? findUnit(id) : null);
  return u ? formatUnitDisplayName(u) : "-";
}

function unitSerialNo(id: any, rowUnit?: any): string {
  if (rowUnit?.serial_no) return rowUnit.serial_no;
  const u = findUnit(id);
  return u ? u.serial_no || "-" : "-";
}
</script>

<template>
  <div>
    <PageHeader
      title="Contract Items"
    
    />
    <DataTable
      :columns="columns"
      :data="groupedContracts"
      search-placeholder="Search contracts..."
      @edit="openEdit"
      @delete="openDelete"
    >
      <template #cell-contract_no="{ row }">
        <span class="cell-contract-no">{{
          row.contract?.contract_no || row.contract_no || "-"
        }}</span>
      </template>
      <template #cell-customer_id="{ row }">
        <span class="font-medium">{{
          customerName(row.contract?.customer_id || row.customer_id)
        }}</span>
      </template>
      <template #cell-item_count="{ row }">
        {{ row.item_count }} {{ row.item_count === 1 ? "unit" : "units" }}
      </template>
      <template #cell-pic_name="{ row }">
        {{ customerPicName(row.contract?.customer_id || row.customer_id) }}
      </template>
      <template #cell-start_date="{ row }">
        {{ formatDate(row.contract?.start_date || row.start_date) }}
      </template>
      <template #cell-end_date="{ row }">
        {{ formatDate(row.contract?.end_date || row.end_date) }}
      </template>
      <template #cell-monthly_rent_fee="{ row }">
        <span class="font-semibold">{{
          formatRupiah(
            row.contract?.total_value ||
              row.monthly_rent_total ||
              row.monthly_rent_fee ||
              0,
          )
        }}</span>
      </template>
      <template #cell-status="{ row }">
        <span
          :class="
            (row.status || row.contract?.status) === 'active'
              ? 'badge badge-success'
              : (row.status || row.contract?.status) === 'expired'
                ? 'badge badge-danger'
                : 'badge badge-neutral'
          "
        >
          {{ (row.status || row.contract?.status || "-").toUpperCase() }}
        </span>
      </template>
      <template #actions="{ row }">
        <button
          v-if="!isSuperadmin && can('contract_item:read')"
          class="action-btn"
          title="Download PDF"
          @click="downloadContractPDF(row)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
        </button>
        <button
          v-if="!isSuperadmin && can('contract_item:read')"
          class="action-btn"
          title="Print to PDF"
          @click="printContract(row)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path
              d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"
            ></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
        </button>
        <button
          v-if="can('contract_item:read')"
          class="action-btn"
          title="Detail"
          @click="openDetail(row)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
        </button>
        <button
          v-if="can('contract_item:update')"
          class="action-btn action-btn--edit"
          title="Edit"
          @click="openEdit(row)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path
              d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"
            ></path>
            <path
              d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"
            ></path>
          </svg>
        </button>
        <button
          v-if="can('contract_item:delete')"
          class="action-btn action-btn--delete"
          title="Delete"
          @click="openDelete(row)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <polyline points="3 6 5 6 21 6"></polyline>
            <path
              d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"
            ></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>
      </template>
    </DataTable>
    <FormModal
      :open="showModal"
      :title="editingItem ? 'Edit Contract' : 'Add Contract'"
      @close="showModal = false"
      @submit="handleSubmit"
    >
      <div class="form-group">
        <label for="ci-no" class="form-label">Contract No.</label>
        <input
          id="ci-no"
          v-model="form.contract_no"
          type="text"
          class="form-input"
          placeholder="001/BiAS-PSMMF/I-2026"
        />
      </div>
      <div class="form-group">
        <label for="ci-customer" class="form-label">Company</label>
        <CustomSelect id="ci-customer" v-model="form.customer_id" :options="customerOptions" placeholder="-- Select Company --" class="form-select" />
      </div>
      <div class="form-group">
        <label for="ci-unit" class="form-label">Unit</label>
        <CustomSelect id="ci-unit" v-model="form.unit_id" :options="unitOptions" placeholder="-- Select Unit --" class="form-select" />
      </div>
      <div class="form-group">
        <label for="ci-location" class="form-label">Location</label>
        <input
          id="ci-location"
          v-model="form.location"
          type="text"
          class="form-input"
          placeholder="Unit location address"
        />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="ci-start" class="form-label">Start Date</label>
          <input
            id="ci-start"
            v-model="form.start_date"
            type="date"
            class="form-input"
          />
        </div>
        <div class="form-group">
          <label for="ci-end" class="form-label">End Date</label>
          <input
            id="ci-end"
            v-model="form.end_date"
            type="date"
            class="form-input"
          />
        </div>
      </div>
      <div class="form-group">
        <label for="ci-rent" class="form-label">Total Value (Rp)</label>
        <input
          id="ci-rent"
          v-model.number="form.total_value"
          type="number"
          class="form-input"
          min="0"
        />
      </div>
      <div class="form-group">
        <label for="ci-freecopy" class="form-label">Free Quota Color</label>
        <input
          id="ci-freecopy"
          v-model.number="form.free_quota_color"
          type="number"
          class="form-input"
          min="0"
        />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="ci-mono-rate" class="form-label">BW Rate/page</label>
          <input
            id="ci-mono-rate"
            v-model.number="form.rate_per_page_bw"
            type="number"
            class="form-input"
            min="0"
          />
        </div>
        <div class="form-group">
          <label for="ci-color-rate" class="form-label">Color Rate/page</label>
          <input
            id="ci-color-rate"
            v-model.number="form.rate_per_page_color"
            type="number"
            class="form-input"
            min="0"
          />
        </div>
      </div>
      <div class="form-group">
        <label for="ci-status" class="form-label">Status</label>
        <CustomSelect id="ci-status" v-model="form.status" :options="statusOptions" class="form-select" />
      </div>
    </FormModal>

    <FormModal
      :open="showDetailModal"
      title="Detail Contract & Item"
      @close="showDetailModal = false"
    >
      <div v-if="detailItem" class="detail-card-container">
        <!-- Hero Banner Header -->
        <div class="detail-hero">
          <div class="detail-hero-info">
            <span class="detail-label">Contract Number</span>
            <h3 class="detail-contract-no">
              {{
                detailItem.contract?.contract_no ||
                detailItem.contract_no ||
                "-"
              }}
            </h3>
          </div>
          <span
            class="badge badge-lg"
            :class="
              (detailItem.status || detailItem.contract?.status) === 'active'
                ? 'badge-success'
                : 'badge-danger'
            "
          >
            {{
              (
                detailItem.status ||
                detailItem.contract?.status ||
                "active"
              ).toUpperCase()
            }}
          </span>
        </div>

        <!-- Section 1: Company & Contact -->
        <div class="detail-section">
          <div class="detail-section-title">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M3 21h18M3 7v14M21 7v14M6 11h.01M6 15h.01M6 19h.01M10 11h.01M10 15h.01M10 19h.01M14 11h.01M14 15h.01M14 19h.01M18 11h.01M18 15h.01M18 19h.01M3 7l9-4 9 4"
              />
            </svg>
            Company & Contact Information
          </div>
          <div class="detail-grid-2">
            <div class="detail-box">
              <span class="box-label">Company Name</span>
              <span class="box-value font-semibold">{{
                customerName(
                  detailItem.contract?.customer_id || detailItem.customer_id,
                )
              }}</span>
            </div>
            <div class="detail-box">
              <span class="box-label">PIC Name</span>
              <span class="box-value">{{
                customerPicName(
                  detailItem.contract?.customer_id || detailItem.customer_id,
                )
              }}</span>
            </div>
            <div class="detail-box">
              <span class="box-label">Phone</span>
              <span class="box-value">{{
                customerPhone(
                  detailItem.contract?.customer_id || detailItem.customer_id,
                )
              }}</span>
            </div>
            <div class="detail-box">
              <span class="box-label">Installation Location</span>
              <span class="box-value">{{
                detailItem.contract?.location ||
                detailItem.placement_location ||
                "-"
              }}</span>
            </div>
          </div>
        </div>

        <!-- Section 2: Machine & Equipment -->
        <div class="detail-section">
          <div class="detail-section-title">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z"
              />
            </svg>
            Machine & Equipment Details ({{
              getContractUnits(detailItem).length
            }}
            Unit{{ getContractUnits(detailItem).length > 1 ? "s" : "" }})
          </div>
          <div
            v-for="(u, idx) in getContractUnits(detailItem)"
            :key="idx"
            :style="
              idx > 0
                ? 'margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--color-border-light);'
                : ''
            "
          >
            <div
              v-if="getContractUnits(detailItem).length > 1"
              class="box-label font-semibold"
              style="margin-bottom: 6px; color: var(--color-primary)"
            >
              Unit #{{ idx + 1 }} -
              {{
                u.contract?.location ||
                u.placement_location ||
                u.location ||
                "Location N/A"
              }}
            </div>
            <div class="detail-grid-2">
              <div class="detail-box">
                <span class="box-label">Unit Model</span>
                <span class="box-value font-semibold">{{
                  unitOnlyName(u.unit_id, u.unit)
                }}</span>
              </div>
              <div class="detail-box">
                <span class="box-label">Serial Number (S/N)</span>
                <span class="box-value font-mono">{{
                  unitSerialNo(u.unit_id, u.unit)
                }}</span>
              </div>
            </div>
            <div v-if="u.rates && u.rates.length" style="margin-top: 8px">
              <div
                v-for="(r, rIdx) in u.rates"
                :key="rIdx"
                class="detail-box"
                style="margin-top: 6px"
              >
                <span class="box-label">{{
                  (r.paper_size?.name || paperSizeName(r.paper_size_id)) +
                  (r.paper_type?.name || paperTypeName(r.paper_type_id)
                    ? " / " +
                      (r.paper_type?.name || paperTypeName(r.paper_type_id))
                    : "")
                }}</span>
                <span class="box-value"
                  >BW {{ formatRupiah(r.rate_per_page_bw || 0) }}/lbr •
                  Warna {{ formatRupiah(r.rate_per_page_color || 0) }}/lbr
                  <span v-if="r.quota_applies_to === 'both'">
                    <span v-if="r.free_quota_bw">• Free {{ r.free_quota_bw }} lbr BW/bln</span>
                    <span v-if="r.free_quota_color">• Free {{ r.free_quota_color }} lbr Warna/bln</span>
                  </span>
                  <span v-else-if="r.quota_applies_to === 'bw' && r.free_quota_bw"
                    >• Free {{ r.free_quota_bw }} lbr BW/bln</span
                  >
                  <span
                    v-else-if="r.quota_applies_to !== 'bw' && r.free_quota_color"
                    >• Free {{ r.free_quota_color }} lbr Warna/bln</span
                  ></span
                >
              </div>
            </div>
          </div>
        </div>

        <!-- Section 3: Period & Financial Billing -->
        <div class="detail-section">
          <div class="detail-section-title">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <line x1="2" y1="10" x2="22" y2="10" />
            </svg>
            Contract Period & Financial Billing
          </div>
          <div class="detail-grid-3">
            <div class="detail-box">
              <span class="box-label">Start Date</span>
              <span class="box-value">{{
                formatDate(
                  detailItem.contract?.start_date || detailItem.start_date,
                )
              }}</span>
            </div>
            <div class="detail-box">
              <span class="box-label">End Date</span>
              <span class="box-value">{{
                formatDate(detailItem.contract?.end_date || detailItem.end_date)
              }}</span>
            </div>
            <div class="detail-box highlight-box">
              <span class="box-label">Monthly Rent Fee</span>
              <span class="box-value price-text">{{
                formatRupiah(
                  detailItem.contract?.total_value ||
                    detailItem.monthly_rent_fee ||
                    0,
                )
              }}</span>
            </div>
          </div>
          <div
            v-for="(u, idx) in getContractUnits(detailItem)"
            :key="'rates-' + idx"
            style="margin-top: 10px"
          >
            <div
              class="box-label font-semibold"
              v-if="getContractUnits(detailItem).length > 1"
              style="margin-bottom: 6px"
            >
              Unit #{{ idx + 1 }} — {{ unitOnlyName(u.unit_id, u.unit) }} ({{
                u.rates?.length || 0
              }}
              rate)
            </div>
            <div
              v-for="(r, rIdx) in u.rates || []"
              :key="rIdx"
              class="detail-grid-3"
              style="margin-top: 6px"
            >
              <div class="detail-box">
                <span class="box-label">Ukuran / Tipe Kertas</span>
                <span class="box-value">{{
                  (r.paper_size?.name || paperSizeName(r.paper_size_id)) +
                  (r.paper_type?.name || paperTypeName(r.paper_type_id)
                    ? " / " +
                      (r.paper_type?.name || paperTypeName(r.paper_type_id))
                    : "")
                }}</span>
              </div>
              <div class="detail-box">
                <span class="box-label">BW Rate / page</span>
                <span class="box-value">{{
                  formatRupiah(r.rate_per_page_bw || 0)
                }}</span>
              </div>
              <div class="detail-box">
                <span class="box-label">Color Rate / page</span>
                <span class="box-value">{{
                  formatRupiah(r.rate_per_page_color || 0)
                }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <button
          v-if="!isSuperadmin"
          type="button"
          class="btn btn-outline"
          @click="showDetailModal = false"
        >
          Close
        </button>
        <button
          type="button"
          class="btn btn-outline"
          @click="downloadContractPDF(detailItem)"
        >
          Download PDF
        </button>
        <button
          v-if="!isSuperadmin"
          type="button"
          class="btn btn-primary"
          @click="printContract(detailItem)"
        >
          Print Preview
        </button>
      </template>
    </FormModal>
    <ConfirmDialog
      :open="showConfirm"
      title="Delete Contract"
      :message="`Are you sure you want to delete contract '${deletingItem?.contract?.contract_no || deletingItem?.contract_no || '-'}'?`"
      @close="showConfirm = false"
      @confirm="handleDelete"
    />
  </div>
</template>

<style scoped>
.cell-contract-no {
  font-family: monospace;
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-semibold);
  letter-spacing: -0.3px;
}
.font-medium {
  font-weight: var(--font-weight-medium);
}
.font-semibold {
  font-weight: var(--font-weight-bold);
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-base);
}

.detail-card-container {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 0;
}

.detail-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
}

.detail-hero-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.detail-label {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-text-muted);
  font-weight: 700;
}

.detail-contract-no {
  font-family: monospace;
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text);
  margin: 0;
}

.badge-lg {
  padding: 6px 14px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.5px;
  border-radius: 20px;
}

.detail-section {
  background: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-lg);
  padding: 14px 16px;
}

.detail-section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--color-primary);
  margin-bottom: 12px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--color-border-light);
}

.detail-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.detail-grid-3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 12px;
}

.detail-box {
  display: flex;
  flex-direction: column;
  gap: 3px;
  background: var(--color-surface-sunken);
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-light);
}

.box-label {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.box-value {
  font-size: var(--font-size-sm);
  color: var(--color-text);
  word-break: break-word;
}

.highlight-box {
  background: var(--color-primary-surface);
  border-color: var(--color-primary-surface);
}

.price-text {
  font-weight: 700;
  color: var(--color-primary);
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 8px;
  cursor: pointer;
  border: 1px solid var(--color-border-light);
  background: transparent;
  color: var(--color-text-muted);
  transition: all var(--transition-fast);
}
.action-btn:hover {
  background: var(--color-surface-raised);
}
.action-btn--edit:hover {
  color: var(--color-primary);
  border-color: var(--color-primary-surface);
  background: var(--color-primary-surface);
}
.action-btn--delete:hover {
  color: var(--color-danger);
  border-color: var(--color-danger-surface);
  background: var(--color-danger-surface);
}
</style>
