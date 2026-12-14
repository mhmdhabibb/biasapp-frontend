import { useMasterStore } from "@/composables/useMasterStore";
import { api } from "@/services/api";
import { resolveTransactionCustomerType } from "@/utils/customerType";
import { formatUnitDisplayName } from "@/utils/format";
import { ensureBiasLogoLoaded, getBiasLogoSync } from "@/utils/lazyLogo";

export function isImageSrc(s: any): boolean {
  if (!s || typeof s !== 'string') return false;
  const str = s.trim();
  if (str === 'signed' || str === 'has_photo' || str === '-' || str === '') return false;
  return (
    str.startsWith('data:image/') ||
    str.startsWith('http://') ||
    str.startsWith('https://') ||
    str.startsWith('/') ||
    str.startsWith('blob:') ||
    /\.(jpg|jpeg|png|webp|gif)($|\?)/i.test(str)
  );
}

export function isDeliveryOrderItem(item: any): boolean {
  if (!item) return false;
  if (item.report_no || item.service_report_no || item.service_type) {
    return false;
  }
  return !!(
    item.do_number ||
    item.do_type ||
    item.delivery_order_items !== undefined ||
    item.delivery_address
  );
}

export function needsFullReportFetch(item: any): boolean {
  if (!item || !item.id) return false;
  if (isDeliveryOrderItem(item) && (!isImageSrc(item.customer_signature) || !isImageSrc(item.technician_signature))) {
    return true;
  }
  return (
    item.customer_signature === 'signed' ||
    item.technician_signature === 'signed' ||
    item.customer_signature_copier === 'signed' ||
    item.technician_signature_copier === 'signed' ||
    item.customer_signature_technical === 'signed' ||
    item.technician_signature_technical === 'signed' ||
    item.assigner_signature === 'signed' ||
    item.photo_before === 'has_photo' ||
    item.photo_progress === 'has_photo' ||
    item.photo_after === 'has_photo'
  );
}

export async function fetchFullServiceReport(item: any): Promise<any> {
  if (!item?.id) return item;
  const isDO = isDeliveryOrderItem(item);
  const missingSig =
    !isImageSrc(item.customer_signature) || !isImageSrc(item.technician_signature);
  const needsFetch =
    needsFullReportFetch(item) ||
    (isDO && missingSig) ||
    item.photo_before === 'has_photo' ||
    item.photo_progress === 'has_photo' ||
    item.photo_after === 'has_photo' ||
    (!isImageSrc(item.photo_before) &&
      !isImageSrc(item.photo_progress) &&
      !isImageSrc(item.photo_after) &&
      Boolean(item.photo_before || item.photo_progress || item.photo_after));
  if (!needsFetch) return item;

  try {
    const endpoint = isDO
      ? `/delivery-orders/${item.id}`
      : `/service-reports/${item.id}`;
    const res: any = await api.get(endpoint, true, false);
    const data = res?.data?.data || res?.data || res;
    if (data && data.id) {
      return { ...item, ...data };
    }
  } catch (e) {
    console.warn("Failed to fetch full report/DO details:", e);
  }
  return item;
}


interface ReportCtx {
  masterStore: any;
  customer: any;
  u: any;
  brand: any;
  brandName: string;
  modelName: string;
  serialNo: string;
  unitDisplayName: string;
  tech: any;
  custName: string;
  custPhone: string;
  picName: string;
  custAddress: string;
  custCategory: string;
  dateStr: string;
  contract: any;
  isCopier: boolean;
  isComputer: boolean;
  isSparepart?: boolean;
}

function fmtTime(v: any): string {
  if (!v) return "-";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.toLocaleString("en-GB", {
        dateStyle: "short",
        timeStyle: "short",
      });
    }
  }
  return s;
}

function isStandaloneServiceRequest(item: any): boolean {
  const relatedRecords = [
    item,
    item?.delivery_order,
    item?.job_order,
    item?.job_order?.delivery_order,
    item?.service_request,
    item?.job_order?.service_request,
  ];

  return relatedRecords.some((record) =>
    String(record?.customer_category || "").trim().toLowerCase() === "stand alone" ||
    String(record?.do_type || "").trim().toLowerCase() === "service" ||
    record?.is_standalone === true,
  );
}

function buildCtx(item: any): ReportCtx {
  const masterStore = useMasterStore();

  const customer: any =
    item.customer ||
    (item.customer_id ? masterStore.findCustomer(item.customer_id) : null) ||
    item.job_order?.customer ||
    item.job_order?.delivery_order?.customer ||
    item.delivery_order?.customer ||
    item.service_request?.customer ||
    item.survey?.customer ||
    {};

  const doi = (item.delivery_order_items && item.delivery_order_items.length > 0)
    ? item.delivery_order_items[0]
    : ((item.delivery_order?.items || item.delivery_order?.delivery_order_items || item.job_order?.delivery_order?.items || item.job_order?.delivery_order?.delivery_order_items || [])[0] || null);
  const unitId = item.unit_id || (doi ? doi.unit_id : null) || item.job_order?.unit_id;

  let u: any = masterStore.findUnit(unitId) || item.unit || {};
  if (!u.id && doi && (doi.model || doi.serial_no || doi.unit)) {
    u = doi.unit || {
      model: doi.model || doi.product?.name,
      serial_no: doi.serial_no,
      brand_id: doi.brand_id,
      unit_type_id: doi.unit_type_id,
      is_copier: doi.is_copier,
      is_computer: doi.is_computer,
    };
  }
  if (!u.id || !u.model) {
    const linkedUnit = item.job_order?.unit || item.job_order?.service_request?.unit || item.service_request?.unit || item.delivery_order?.items?.[0]?.unit;
    if (linkedUnit) {
      u = { ...linkedUnit, ...u };
    }
  }

  let brand: any = u.brand || masterStore.findBrand(u.brand_id) || (doi?.brand_id ? masterStore.findBrand(doi.brand_id) : null) || item.brand || doi?.brand;
  let brandName = (
    brand?.name ||
    u.brand_name ||
    (typeof u.brand === 'string' ? u.brand : '') ||
    item.brand_name ||
    (typeof item.brand === 'string' ? item.brand : '') ||
    doi?.brand?.name ||
    ''
  ).trim();

  // Heuristic brand detection if empty or '-'
  if (!brandName || brandName === '-') {
    const hay = `${u.model || ''} ${u.name || ''} ${doi?.model || ''} ${item.project_name || ''} ${item.machine_problem || ''}`;
    if (/\b(epson|ecotank|workforce|stylus|surecolor)\b/i.test(hay)) brandName = 'Epson';
    else if (/\b(canon|imagerunner|ir\s*\d+|ir-adv|pixma|maxify)\b/i.test(hay)) brandName = 'Canon';
    else if (/\b(hp|laserjet|deskjet|pagewide|designjet|officejet)\b/i.test(hay)) brandName = 'HP';
    else if (/\b(konica|minolta|bizhub)\b/i.test(hay)) brandName = 'Konica Minolta';
    else if (/\b(fuji|xerox|docucentre|apeosport)\b/i.test(hay)) brandName = 'Fuji Xerox';
    else if (/\b(kyocera|taskalfa|ecosys)\b/i.test(hay)) brandName = 'Kyocera';
    else if (/\b(brother|dcp|mfc|hl)\b/i.test(hay)) brandName = 'Brother';
    else if (/\b(ricoh|gestetner|aficio)\b/i.test(hay)) brandName = 'Ricoh';
  }
  if (!brand && brandName) {
    brand = { name: brandName };
  }

  let modelName = (u.model || doi?.model || doi?.product?.name || item.model || u.name || '').trim();
  if (!modelName || modelName === '-') {
    modelName = (u.name || doi?.name || item.unit_name || '').trim();
  }

  const unitObjForFormat = {
    ...u,
    model: u.model || doi?.model || item.model || modelName,
    name: u.name || doi?.name || item.unit_name,
    brand_id: u.brand_id || doi?.brand_id || brand?.id,
    brand: brand || u.brand || (brandName ? { name: brandName } : undefined),
    unit_type_id: u.unit_type_id || u.type_id || doi?.unit_type_id || item.unit_type_id,
    type_name: u.type_name || u.type?.name || doi?.unit_type?.name,
    is_copier: u.is_copier ?? doi?.is_copier,
    is_computer: u.is_computer ?? doi?.is_computer,
    project_name: item.project_name,
    description: item.description || item.remarks,
  };

  let unitDisplayName = formatUnitDisplayName(unitObjForFormat, {
    findBrand: masterStore.findBrand,
    findUnitType: masterStore.findUnitType,
  });

  if (!unitDisplayName || unitDisplayName === '-') {
    if (brandName && modelName) {
      unitDisplayName = modelName.toLowerCase().includes(brandName.toLowerCase())
        ? modelName
        : `${brandName} ${modelName}`;
    } else {
      unitDisplayName = modelName || brandName || '-';
    }
  }

  const serialNo = u.serial_no || u.serial_number || doi?.serial_no || item.serial_no || '-';
  const tech: any = masterStore.findTechnician(item.technician_id) || {};

  const contractItems: any[] =
    (masterStore.contractItems as any)?.value || masterStore.contractItems || [];
  // Service reports have no contract_item_id — find the contract via the unit.
  // Contract item rates = copies of rental_item_rates (auto-created with the rental).
  const contractByUnit = contractItems.find(
    (ci: any) =>
      String(ci.unit_id || ci.unit?.id || "") === String(unitId || u?.id || "") &&
      String(ci.unit_id || ci.unit?.id || "") !== "",
  );

  const rawDate = item.service_date || item.delivery_date || item.created_at;

  const custName = (
    customer.company_name ||
    customer.name ||
    item.customer_name ||
    item.job_order?.customer?.company_name ||
    item.delivery_order?.customer?.company_name ||
    "-"
  ).trim();

  const custPhone = (
    customer.phone ||
    item.customer_phone ||
    item.recipient_phone ||
    customer.pic_phone ||
    "-"
  ).trim();

  const picName = (
    customer.pic_name ||
    customer.contact_person ||
    item.pic_name ||
    item.recipient_name ||
    "-"
  ).trim();

  const custAddress = (
    item.customer_address ||
    item.delivery_address ||
    customer.address ||
    item.job_order?.delivery_order?.delivery_address ||
    item.delivery_order?.delivery_address ||
    "-"
  ).trim();

  const transactionCustomerType = resolveTransactionCustomerType(item, masterStore);

  return {
    masterStore,
    customer,
    u,
    brand,
    brandName,
    modelName,
    serialNo,
    unitDisplayName,
    tech,
    custName,
    custPhone,
    picName,
    custAddress,
    custCategory:
      isStandaloneServiceRequest(item) || transactionCustomerType === "Stand Alone"
        ? "First Installation"
        : transactionCustomerType,
    dateStr: rawDate
      ? new Date(rawDate).toLocaleDateString("en-GB")
      : "-",
    contract:
      masterStore.findContractItem(item.contract_item_id) || contractByUnit,
    isCopier: Boolean(u.is_copier ?? doi?.is_copier),
    isComputer:
      !!u.is_computer ||
      !!item.is_computer ||
      (u.model || '').toLowerCase().includes('computer') ||
      (u.model || '').toLowerCase().includes('pc') ||
      (u.model || '').toLowerCase().includes('laptop') ||
      (u.model || '').toLowerCase().includes('notebook') ||
      (u.model || '').toLowerCase().startsWith('nb ') ||
      (u.model || '').toLowerCase().includes('desktop'),
    isSparepart:
      !!item.is_sparepart ||
      !!(
        doi?.product_id ||
        doi?.product ||
        item.product_id ||
        (!u.id && !doi?.unit_id && Boolean(doi?.description && !doi?.unit_type_id))
      ),
  };
}

function getCompanyHeaderHtml(): string {
  return `
  <div class="header-box">
    <table class="header-inner">
      <tr>
        <td class="logo-col">
          <img src="${getBiasLogoSync()}" class="logo" alt="BiAS Logo" style="width: 75px; height: 75px; object-fit: contain;" />
        </td>
        <td class="info-col">
          <div class="company-name">PT. BiAS SURYA TEKNOLOGI</div>
          <div class="tagline">The shape of smart</div>
          <div class="address">
            Ruko Purimas Blok A No.47 Kota Batam, Kepulauan Riau - Indonesia<br>
            Phone: +62811 704 5657 &nbsp; Email: admin@biasbst.com<br>
            Website: www.biassuryateknologi.com
          </div>
        </td>
      </tr>
    </table>
  </div>
`;
}

function getSpareparts(item: any, ctx?: ReportCtx): any[] {
  if (Array.isArray(item.service_spareparts) && item.service_spareparts.length > 0) return item.service_spareparts;
  if (Array.isArray(item.spareparts) && item.spareparts.length > 0) return item.spareparts;
  if (Array.isArray(item.sparepart_requests) && item.sparepart_requests.length > 0) return item.sparepart_requests;
  if (Array.isArray(item.service_report?.service_spareparts) && item.service_report.service_spareparts.length > 0) {
    return item.service_report.service_spareparts;
  }
  if (Array.isArray(item.job_order?.service_spareparts) && item.job_order.service_spareparts.length > 0) {
    return item.job_order.service_spareparts;
  }
  if (Array.isArray(item.job_order?.service_report?.service_spareparts) && item.job_order.service_report.service_spareparts.length > 0) {
    return item.job_order.service_report.service_spareparts;
  }
  if (Array.isArray(item.delivery_order_items) && item.delivery_order_items.length > 0) {
    return item.delivery_order_items
      .filter((d: any) => d.product_id || d.item_name || d.name || d.product || d.description)
      .map((d: any) => ({
        ...d,
        product_id: d.product_id,
        item_name: d.item_name || d.name || d.product?.name || d.description,
        qty: d.qty || 1,
      }));
  }
  return [];
}

function getSparepartDisplayName(sp: any, ctx: ReportCtx): string {
  if (!sp) return "";

  // 1. Explicit item_name or name properties
  const directName = sp.item_name || sp.name || sp.sparepart_name || sp.product_name;
  if (directName && typeof directName === "string" && directName.trim()) {
    return directName.trim();
  }

  // 2. Preloaded product object
  if (sp.product && typeof sp.product === "object") {
    const pName = sp.product.name || sp.product.model || sp.product.title;
    if (pName && typeof pName === "string" && pName.trim()) {
      return pName.trim();
    }
  }

  // 3. Lookup in masterStore products by product_id
  const prodId = sp.product_id || sp.productId;
  if (prodId) {
    const p = ctx.masterStore?.findProduct ? ctx.masterStore.findProduct(prodId) : null;
    if (p?.name && p.name.trim()) return p.name.trim();

    const prods = ctx.masterStore?.products?.value || ctx.masterStore?.products || [];
    if (Array.isArray(prods)) {
      const found = prods.find((x: any) => String(x.id).trim().toLowerCase() === String(prodId).trim().toLowerCase());
      if (found?.name && found.name.trim()) return found.name.trim();
    }
  }

  // 4. Lookup in masterStore sparepartRequests by id or request_no
  const reqId = sp.id || sp.sparepart_request_id || sp.request_no;
  if (reqId && ctx.masterStore) {
    const requests = ctx.masterStore?.sparepartRequests?.value || ctx.masterStore?.sparepartRequests || [];
    if (Array.isArray(requests)) {
      const foundReq = requests.find((r: any) => 
        String(r.id) === String(reqId) || (r.request_no && String(r.request_no) === String(reqId))
      );
      if (foundReq) {
        const reqName = foundReq.item_name || foundReq.product?.name || foundReq.product_name || foundReq.name;
        if (reqName && typeof reqName === "string" && reqName.trim()) {
          return reqName.trim();
        }
      }
    }
  }

  // 5. Description or remarks
  if (sp.description && typeof sp.description === "string" && sp.description.trim()) {
    return sp.description.trim();
  }
  if (sp.remarks && typeof sp.remarks === "string" && sp.remarks.trim()) {
    return sp.remarks.trim();
  }

  if (prodId) {
    return `Sparepart (${String(prodId).slice(0, 8)})`;
  }

  return "-";
}

function sparepartsListHtml(item: any, ctx: ReportCtx): string {
  const parts = getSpareparts(item, ctx);
  if (parts.length === 0) return "-";
  return parts
    .map((sp: any, i: number) => {
      const name = getSparepartDisplayName(sp, ctx);
      const qty = sp.qty !== undefined && sp.qty !== null ? sp.qty : 1;
      return `<div>${i + 1}. ${name} (${qty})</div>`;
    })
    .join("");
}

function componentsGridHtml(item: any, ctx: ReportCtx): string {
  const parts = getSpareparts(item, ctx);
  return Array.from({ length: 8 })
    .map((_, i) => {
      const sp = parts[i];
      if (sp) {
        const name = getSparepartDisplayName(sp, ctx);
        const qty = sp.qty !== undefined && sp.qty !== null ? sp.qty : 1;
        return `<div class="comp-item">${i + 1}. ${name} (${qty})</div>`;
      }
      return `<div class="comp-item">${i + 1}. </div>`;
    })
    .join("");
}

function testedCompleteTableHtml(item: any): string {
  return `
    <table class="tested-table">
      <tr>
        <td class="tt-label">Tested</td>
        <td class="tt-val">: ${(item.is_tested === true || item.is_tested === "true" || item.is_tested === 1) ? "YES" : "NO"}</td>
      </tr>
      <tr>
        <td class="tt-label">Complete</td>
        <td class="tt-val">: ${(item.is_completed === true || item.is_completed === "true" || item.is_completed === 1) ? "YES" : "NO"}</td>
      </tr>
      <tr>
        <td class="tt-label">Time in</td>
        <td class="tt-val">: ${fmtTime(item.time_in)}</td>
      </tr>
      <tr>
        <td class="tt-label">Time Out</td>
        <td class="tt-val">: ${fmtTime(item.time_out)}</td>
      </tr>
    </table>
  `;
}

function formatMachineProblem(item: any): string {
  const prob = (item.machine_problem || item.problem || "").trim();
  if (!prob || /scheduled.*(?:meter|rental|copier).*visit/i.test(prob)) {
    if (/bulan\s+[a-z]+/i.test(prob)) {
      return prob;
    }
    const rawDate = item.reading_period || item.service_date || item.created_at;
    if (rawDate) {
      const d = new Date(rawDate);
      if (!isNaN(d.getTime())) {
        const indoMonths = [
          "Januari", "Februari", "Maret", "April", "Mei", "Juni",
          "Juli", "Agustus", "September", "Oktober", "November", "Desember"
        ];
        const monthName = indoMonths[d.getMonth()] || d.toLocaleString("id-ID", { month: "long" });
        return `Scheduled meter visit bulan ${monthName} ${d.getFullYear()}`;
      }
    }
    return prob || "Scheduled meter visit";
  }
  return prob;
}

function numVal(v: any): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Print "before" meter: same fallback as the technician form.
 *  1. saved meter_reading_before / reading_counter
 *  2. largest end_meter from linked monthly readings
 *  3. unit current_meter (||, not ??)
 *  4. contract start_mono/color values. */
function resolveMeterBefore(item: any, ctx: ReportCtx): string {
  const saved = numVal(item.meter_reading_before) || numVal(item.reading_counter)
  if (saved > 0) return String(saved)
  const readings: any[] =
    item.monthly_meter_readings || item.monthlyMeterReadings || []
  let lastEnd = 0
  for (const r of readings) {
    lastEnd = Math.max(lastEnd, numVal(r.end_meter) || numVal(r.start_meter))
  }
  if (lastEnd > 0) return String(lastEnd)
  const fromUnit = numVal(ctx.u?.current_meter_bw) || numVal(ctx.u?.current_meter_color)
  if (fromUnit > 0) return String(fromUnit)
  const rates: any = ctx.contract
  const fromContract = numVal(rates?.start_mono_value) || numVal(rates?.start_color_value)
  if (fromContract > 0) return String(fromContract)
  return item.meter_reading_before ?? item.reading_counter ?? ""
}

function resolveMeterAfter(item: any): string {
  const after = numVal(item.meter_reading_after) || numVal(item.reading_counter)
  if (after > 0) return String(after)
  return item.meter_reading_after ?? item.reading_counter ?? ""
}

/** Blok METER READING form cetak copier: rincian per ukuran kertas bila
 *  readings terhubung sudah ada, else ringkasan BEFORE/AFTER tunggal (legacy). */
/** Blok METER READING form cetak copier: tanpa rincian paper size — selalu
 *  total Before dan After. Bila readings terhubung ada, nilainya penjumlahan
 *  semua baris (1 ukuran = nilainya sendiri); bila tidak ada, fallback ke
 *  resolveMeterBefore/After (simpanan -> unit -> kontrak). */
function copierMeterBlockHtml(item: any, ctx: ReportCtx): string {
  const readings: any[] =
    item.monthly_meter_readings || item.monthlyMeterReadings || [];
  let before = "";
  let after = "";
  if (readings.length > 0) {
    let totalBefore = 0;
    let totalAfter = 0;
    let hasAfter = false;
    for (const r of readings) {
      const start1 = Number(r.start_meter || 0);
      const end1 = Number(r.last_meter ?? r.end_meter ?? 0);
      const start2 = Number(r.start_meter_double || 0);
      const end2 = Number(r.last_meter_double ?? r.end_meter_double ?? 0);

      totalBefore += start1;
      if (end1 > 0) {
        totalAfter += end1;
        hasAfter = true;
      }

      if (start2 > 0 || end2 > 0) {
        totalBefore += start2;
        if (end2 > 0) {
          totalAfter += end2;
          hasAfter = true;
        }
      }
    }
    before = totalBefore.toLocaleString("id-ID");
    after = hasAfter ? totalAfter.toLocaleString("id-ID") : "";
  } else {
    before = resolveMeterBefore(item, ctx);
    after = resolveMeterAfter(item);
  }
  return `
        <tr><td colspan="2" class="bg-black">METER READING</td></tr>
        <tr>
          <td class="text-center">BEFORE</td>
          <td class="text-center">AFTER</td>
        </tr>
        <tr>
          <td class="text-center">${before}</td>
          <td class="text-center">${after}</td>
        </tr>`;
}

function copierSignaturesHtml(item: any, ctx: ReportCtx): string {
  const techSig = item.technician_signature_copier || item.technician_signature;
  const custSig = item.customer_signature_copier || item.customer_signature;
  const techName = item.technician_name_copier || item.technician_name || ctx.tech.name || ctx.tech.full_name || ctx.tech.user?.name || "";
  const custName = item.customer_name_copier || item.customer_name || ctx.picName || "";
  return `
    <table class="grid-table" style="border-top: none;">
      <tr>
        <td style="width: 50%; text-align: center; border-top: none;">
          TESTED YES / NO<br><br><br>
          ${isImageSrc(techSig) ? '<img src="' + techSig + '" style="max-height: 50px;" />' : "<br><br>"}
        </td>
        <td style="width: 50%; text-align: center; border-top: none;">
          COMPLETE YES / NO<br><br><br>
          ${isImageSrc(custSig) ? '<img src="' + custSig + '" style="max-height: 50px;" />' : "<br><br>"}
        </td>
      </tr>
      <tr>
          <td style="text-align: center;">TECHNICIAN<br>${techName}</td>
        <td style="padding: 0; vertical-align: bottom;">
          <div style="text-align: center; margin-bottom: 2px;">CUSTOMER<br>${custName}</div>
          <div class="bg-black" style="font-size: 9px; padding: 2px;">Signature & Company Stamp</div>
        </td>
      </tr>
    </table>
  `;
}

function signatureBlockHtml(item: any, ctx: ReportCtx, type: 'technical' | 'history' = 'history'): string {
  const techSig = (type === 'technical' && item.technician_signature_technical) ? item.technician_signature_technical : item.technician_signature;
  const custSig = (type === 'technical' && item.customer_signature_technical) ? item.customer_signature_technical : item.customer_signature;
  const techName = (type === 'technical' && item.technician_name_technical)
    ? item.technician_name_technical
    : (item.technician_name || ctx.tech.user?.name || ctx.tech.name || ctx.tech.full_name || "");
  const custName = (type === 'technical' && item.customer_name_technical)
    ? item.customer_name_technical
    : (ctx.picName !== '-' ? ctx.picName : (ctx.custName !== '-' ? ctx.custName : ''));

  return `
    <div class="signature-block">
      <div class="sig-side">
        <div class="sig-title">TECHNICIAN</div>
        <div class="sig-line">
          ${isImageSrc(techSig) ? '<img src="' + techSig + '" style="max-height: 52px; max-width: 90%; object-fit: contain;" />' : '<div style="height: 48px;"></div>'}
        </div>
        <div class="sig-name">${techName || '-'}</div>
        <div class="sig-role">Teknisi</div>
      </div>
      <div class="sig-side">
        <div class="sig-title">CUSTOMER</div>
        <div class="sig-line">
          ${isImageSrc(custSig) ? '<img src="' + custSig + '" style="max-height: 52px; max-width: 90%; object-fit: contain;" />' : '<div style="height: 48px;"></div>'}
        </div>
        <div class="sig-name">${custName || '-'}</div>
        <div class="sig-role">Tanda Tangan &amp; Cap Perusahaan</div>
      </div>
    </div>
  `;
}

/* =========================================================
   FORM 1 — TECHNICAL REPORT FORM
   ========================================================= */
function technicalReportBody(item: any, ctx: ReportCtx): string {
  return `
    <div class="container">
      ${getCompanyHeaderHtml()}
      <div class="title-bar" style="font-size: 22px;">Technical Report Form</div>
      <table class="meta-table">
        <tr>
          <td>PRODUCT TYPES : ${ctx.isComputer ? "Computer/Desktop" : ctx.isCopier ? "Photocopy" : "Printer / Non-Photocopy"}</td>
          <td class="right-col"></td>
        </tr>
     
      </table>
      <div class="section-title">CUSTOMER DETAIL</div>
      <table class="data-table">
        <tr><td class="label-col">Company Name</td><td class="val-col"> ${ctx.custName}</td></tr>
        <tr><td class="label-col">Customer Type</td><td class="val-col"> ${ctx.custCategory}</td></tr>
        <tr><td class="label-col">Project Name</td><td class="val-col"> ${item.project_name || "-"}</td></tr>
        <tr><td class="label-col">Address</td><td class="val-col"> ${ctx.custAddress}</td></tr>
        <tr><td class="label-col">Phone</td><td class="val-col"> ${ctx.custPhone}</td></tr>
        <tr><td class="label-col">Person In Charge</td><td class="val-col"> ${ctx.picName}</td></tr>
      </table>
      <div class="section-title">PRODUCT DETAIL</div>
      <table class="data-table">
        <tr><td class="label-col">Brand</td><td class="val-col"> ${ctx.brandName || ctx.brand?.name || "-"}</td></tr>
        <tr><td class="label-col">Model/Type</td><td class="val-col"> ${ctx.modelName || "-"}</td></tr>
        <tr><td class="label-col">Serial Number</td><td class="val-col"> ${ctx.serialNo || "-"}</td></tr>
        <tr><td class="label-col" style="height: 50px;">Problem</td><td class="val-col"> ${formatMachineProblem(item) || "-"}</td></tr>
        <tr><td class="label-col" style="height: 50px;">Repair Action</td><td class="val-col">${item.repair_action || item.action_taken || item.remarks || item.notes || "-"}</td></tr>
        <tr>
          <td class="label-col">Component Replacement</td>
          <td class="val-col"><div class="components-grid">${componentsGridHtml(item, ctx)}</div></td>
        </tr>
        <tr>
          <td class="label-col">Service Result</td>
          <td class="val-col"> ${item.status === "in_progress" ? "Continue" : item.status === "draft" ? "Draft" : (item.status === "completed" || item.status === "delivered") ? "Done (Test OK)" : item.status || "-"}
            ${item.status === "in_progress" && item.next_sparepart ? "<br>&nbsp;&nbsp;Next Sparepart: " + item.next_sparepart : ""}
          </td>
        </tr>
        <tr><td class="label-col" style="height: 40px;">Remarks</td><td class="val-col"> ${item.remarks || item.notes || item.repair_action || item.action_taken || "-"}</td></tr>
      </table>
      <table class="bottom-table">
        <tr>
          <td style="width: 50%; border-right: 2px solid #000;">
            <div style="margin-bottom: 20px;">TESTED YES / NO</div>
          </td>
          <td>
            <div class="kv"><div class="kv-k">Tested</div><div>: ${(item.is_tested === true || item.is_tested === "true" || item.is_tested === 1) ? "YES" : "NO"}</div></div>
            <div class="kv"><div class="kv-k">Complete</div><div>: ${(item.is_completed === true || item.is_completed === "true" || item.is_completed === 1) ? "YES" : "NO"}</div></div>
            <div class="kv"><div class="kv-k">Time in</div><div>: ${fmtTime(item.time_in)}</div></div>
            <div class="kv"><div class="kv-k">Time Out</div><div>: ${fmtTime(item.time_out)}</div></div>
          </td>
        </tr>
      </table>
      ${signatureBlockHtml(item, ctx, 'technical')}
    </div>
  `;
}

/* =========================================================
   FORM 2 — SERVICE REPORT FORM
   ========================================================= */
function serviceReportBody(item: any, ctx: ReportCtx): string {
  const serviceNo = item.report_no || item.job_order_no || item.do_number || (item.id ? `SR-${item.id}` : "-");
  return `
    <div class="container">
      ${getCompanyHeaderHtml()}
      <div class="title-bar" style="font-size: 20px;">SERVICE HISTORY</div>
      <table class="meta-table">
        <tr>
          <td>SERVICE NO : ${serviceNo}${
            String(item.service_type || "").toLowerCase() === "installation" ||
            String(item.remarks || "").toLowerCase().includes("first installation")
              ? ' <span style="display:inline-block;border:1px solid #15803d;color:#15803d;border-radius:3px;padding:1px 5px;font-size:9px;font-weight:700;margin-left:4px;">FIRST INSTALLATION</span>'
              : ""
          }</td>
          <td class="right-col">TRANSACTION DATE : ${ctx.dateStr}</td>
        </tr>
      </table>
      <div class="section-title">CUSTOMER DETAIL</div>
      <table class="data-table">
        <tr><td class="label-col">Company Name</td><td class="val-col">${ctx.custName}</td></tr>
        <tr><td class="label-col">Customer Type</td><td class="val-col">${ctx.custCategory}</td></tr>
        <tr><td class="label-col">Project Name</td><td class="val-col">${item.project_name || "-"}</td></tr>
        <tr><td class="label-col">Address</td><td class="val-col">${ctx.custAddress}</td></tr>
        <tr><td class="label-col">Phone</td><td class="val-col">${ctx.custPhone}</td></tr>
        <tr><td class="label-col">Person In Charge</td><td class="val-col">${ctx.picName}</td></tr>
      </table>
      <div class="section-title">PRODUCT DETAIL</div>
      <table class="data-table">
        <tr><td class="label-col">Brand</td><td class="val-col">${ctx.brandName || ctx.brand?.name || "-"}</td></tr>
        <tr><td class="label-col">Product Type</td><td class="val-col">${ctx.isCopier ? "Photocopy" : "Non-Photocopy"}</td></tr>
        <tr><td class="label-col">Model/Type</td><td class="val-col">${ctx.modelName || "-"}</td></tr>
        <tr><td class="label-col">Serial Number</td><td class="val-col">${ctx.serialNo || "-"}</td></tr>
        <tr><td class="label-col" style="min-height: 38px;">Problem</td><td class="val-col">${formatMachineProblem(item) || "-"}</td></tr>
        <tr><td class="label-col" style="min-height: 38px;">Remarks / Action</td><td class="val-col">${item.remarks || item.notes || item.repair_action || item.action_taken || item.action || "-"}</td></tr>
      </table>

      <table class="bottom-table">
        <tr>
          <td style="width: 50%; border-right: 2px solid #000;">
            <div style="font-weight: bold; margin-bottom: 4px;">TESTED YES / NO</div>
            <div style="font-size: 10px; color: #444; line-height: 1.4;">
              Unit telah diperiksa dan diuji coba sesuai standar operasional PT. BIAS SURYA TEKNOLOGI.
            </div>
          </td>
          <td style="width: 50%; padding: 0;">
            <table class="tested-table">
              <tr><td class="tt-label">Tested</td><td class="tt-val">${(item.is_tested === true || item.is_tested === "true" || item.is_tested === 1) ? "YES" : "NO"}</td></tr>
              <tr><td class="tt-label">Complete</td><td class="tt-val">${(item.is_completed === true || item.is_completed === "true" || item.is_completed === 1) ? "YES" : "NO"}</td></tr>
              <tr><td class="tt-label">Time In</td><td class="tt-val">${fmtTime(item.time_in)}</td></tr>
              <tr><td class="tt-label">Time Out</td><td class="tt-val">${fmtTime(item.time_out)}</td></tr>
            </table>
          </td>
        </tr>
      </table>
      ${signatureBlockHtml(item, ctx, 'history')}
    </div>
  `;
}

/* =========================================================
   FORM 3 — COPIER SERVICE REPORT (copier units only)
   ========================================================= */
function copierServiceReportBody(item: any, ctx: ReportCtx): string {
  return `
    <div class="container">
      ${getCompanyHeaderHtml()}
      <div class="title-bar">COPIER SERVICE REPORT</div>
      <table class="grid-table">
        <tr>
          <td colspan="2" class="text-center" style="width: 60%;">SERVICE REPORT</td>
          <td colspan="2"></td>
        </tr>
        <tr>
          <td style="width: 25%;" class="bg-black">COMPANY NAME :</td>
          <td style="width: 35%;">${ctx.custName}</td>
          <td colspan="2" class="text-center">CUSTOMER TYPE</td>
        </tr>
        <tr>
          <td rowspan="2" class="bg-black">ADDRESS :</td>
          <td rowspan="2">${ctx.custAddress}</td>
          <td style="width: 20%; text-align: right;">CONTRACT</td>
          <td style="width: 20%; text-align: center;">${ctx.contract ? "✓" : ""}</td>
        </tr>
        <tr>
          <td style="text-align: right;">RENTAL</td>
          <td style="text-align: center;">${!ctx.contract ? "✓" : ""}</td>
        </tr>
        <tr>
          <td class="bg-black">PHONE :</td>
          <td>${ctx.custPhone}</td>
          <td style="text-align: right;">SALES</td>
          <td style="text-align: center;"></td>
        </tr>
        <tr>
          <td class="bg-black">BRAND / MODEL</td>
          <td class="bg-black">SERIAL NUMBER</td>
          <td colspan="2" rowspan="13" style="vertical-align: top;">
            <div class="text-center" style="border-bottom: 1px solid #000; padding-bottom: 3px; margin-bottom: 3px;">REMARKS</div>
            <div style="font-weight: normal;">${item.remarks || item.repair_action || item.action_taken || item.notes || ""}</div>
          </td>
        </tr>
        <tr>
          <td class="text-center">${ctx.unitDisplayName || ctx.modelName || "-"}</td>
          <td class="text-center">${ctx.serialNo || "-"}</td>
        </tr>
        ${copierMeterBlockHtml(item, ctx)}
        <tr><td colspan="2" class="bg-black">CHANGE SPAREPART</td></tr>
        <tr>
          <td colspan="2" style="height: 60px; vertical-align: top; font-weight: normal;">${sparepartsListHtml(item, ctx)}</td>
        </tr>
        <tr><td colspan="2" class="bg-black">MACHINE PROBLEM</td></tr>
        <tr>
          <td colspan="2" style="height: 60px; vertical-align: top; font-weight: normal;">${formatMachineProblem(item)}</td>
        </tr>
        <tr>
          <td colspan="2" style="height: 40px; vertical-align: top; font-weight: normal;">${item.repair_action || item.action_taken || item.remarks || item.notes || ""}</td>
        </tr>
        <tr>
          <td colspan="2" style="padding: 0;">${testedCompleteTableHtml(item)}</td>
        </tr>
      </table>
      ${copierSignaturesHtml(item, ctx)}
    </div>
  `;
}

function servicePhotosBody(item: any): string {
  const hasBefore = isImageSrc(item.photo_before);
  const hasProgress = isImageSrc(item.photo_progress);
  const hasAfter = isImageSrc(item.photo_after);
  if (!hasBefore && !hasProgress && !hasAfter) return "";
  const count = [hasBefore, hasProgress, hasAfter].filter(Boolean).length;
  const colWidth = count === 3 ? "31%" : count === 2 ? "48%" : "80%";
  return `
    <div class="container" style="border: none;">
      <div class="title-bar" style="font-size: 22px; margin-bottom: 20px;">SERVICE PHOTOS</div>
      <div style="display: flex; gap: 20px; justify-content: space-around; flex-wrap: wrap;">
        ${hasBefore ? `<div style="text-align: center; width: ${colWidth};">
          <div style="font-weight: bold; margin-bottom: 10px;">1. FOTO PENGANTARAN / PROBLEM</div>
          <img src="${item.photo_before}" style="max-width: 100%; max-height: 400px; border: 1px solid #000;" />
        </div>` : ""}
        ${hasProgress ? `<div style="text-align: center; width: ${colWidth};">
          <div style="font-weight: bold; margin-bottom: 10px;">2. FOTO INSTAL / SERVICE</div>
          <img src="${item.photo_progress}" style="max-width: 100%; max-height: 400px; border: 1px solid #000;" />
        </div>` : ""}
        ${hasAfter ? `<div style="text-align: center; width: ${colWidth};">
          <div style="font-weight: bold; margin-bottom: 10px;">3. FOTO SELESAI</div>
          <img src="${item.photo_after}" style="max-width: 100%; max-height: 400px; border: 1px solid #000;" />
        </div>` : ""}
      </div>
    </div>
  `;
}

/* =========================================================
   PHOTO DOKUMENTASI — satu halaman, tabel multi-row
   Kolom: No | Project Name | Model/Type | Serial Number |
           Repair Action | Foto Problem | Foto At-Service
   ========================================================= */
function photoDokumentasiBody(items: any[]): string {
  const masterStore = useMasterStore();

  // If any DO has multiple delivery_order_items, expand each item as a row
  const expandedItems: any[] = [];
  for (const it of items) {
    if (it.delivery_order_items && it.delivery_order_items.length > 1) {
      for (const doi of it.delivery_order_items) {
        expandedItems.push({
          ...it,
          delivery_order_items: [doi],
          _target_doi: doi,
        });
      }
    } else {
      expandedItems.push(it);
    }
  }

  const rows = expandedItems.map((item: any, idx: number) => {
    // Try to get unit from delivery_order_items if exists (Delivery Orders)
    const doi = item._target_doi || ((item.delivery_order_items && item.delivery_order_items.length > 0) ? item.delivery_order_items[0] : null);
    const unitId = item.unit_id || (doi ? doi.unit_id : null);
    
    let u: any = masterStore.findUnit(unitId) || item.unit || {};
    if (!u.id && doi && (doi.model || doi.serial_no)) {
      u = {
        model: doi.model,
        serial_no: doi.serial_no,
        brand_id: doi.brand_id,
        unit_type_id: doi.unit_type_id,
        is_copier: doi.is_copier,
        is_computer: doi.is_computer,
      };
    }
    
    const unitObjForFormat = {
      ...u,
      model: u.model || doi?.model || item.model || '',
      name: u.name || doi?.name || '',
      brand_id: u.brand_id || doi?.brand_id,
      brand: u.brand || doi?.brand,
      unit_type_id: u.unit_type_id || doi?.unit_type_id,
      is_copier: u.is_copier ?? doi?.is_copier,
      is_computer: u.is_computer ?? doi?.is_computer,
      project_name: item.project_name,
      description: item.description || item.remarks,
    };

    const modelType = formatUnitDisplayName(unitObjForFormat, {
      findBrand: masterStore.findBrand,
      findUnitType: masterStore.findUnitType,
    }) || "-";
    const serialNo = u.serial_no || u.serial_number || doi?.serial_no || item.serial_no || "-";

    const projectName = item.project_name || "-";
    const repairAction = item.repair_action || item.action || "-";

    const rawBefore = item.photo_before || item.delivery_order?.photo_before || doi?.photo_before || "";
    const rawProgress = item.photo_progress || item.delivery_order?.photo_progress || doi?.photo_progress || "";
    const rawAfter = item.photo_after || item.delivery_order?.photo_after || doi?.photo_after || "";

    const photoBefore = isImageSrc(rawBefore)
      ? `<img src="${rawBefore}" style="width:130px; height:95px; object-fit:cover; display:block; margin:0 auto; border-radius:4px;" />`
      : `<div style="color:#aaa; font-size:9px; text-align:center; padding:10px 0; width:130px; height:95px; display:flex; align-items:center; justify-content:center; margin:0 auto; border:1px dashed #ccc; border-radius:4px;">No Photo</div>`;

    const photoProgress = isImageSrc(rawProgress)
      ? `<img src="${rawProgress}" style="width:130px; height:95px; object-fit:cover; display:block; margin:0 auto; border-radius:4px;" />`
      : `<div style="color:#aaa; font-size:9px; text-align:center; padding:10px 0; width:130px; height:95px; display:flex; align-items:center; justify-content:center; margin:0 auto; border:1px dashed #ccc; border-radius:4px;">No Photo</div>`;

    const photoAfter = isImageSrc(rawAfter)
      ? `<img src="${rawAfter}" style="width:130px; height:95px; object-fit:cover; display:block; margin:0 auto; border-radius:4px;" />`
      : `<div style="color:#aaa; font-size:9px; text-align:center; padding:10px 0; width:130px; height:95px; display:flex; align-items:center; justify-content:center; margin:0 auto; border:1px dashed #ccc; border-radius:4px;">No Photo</div>`;

    return `
      <tr>
        <td class="pd-center">${idx + 1}</td>
        <td>${projectName}</td>
        <td>${modelType}</td>
        <td>${serialNo}</td>
        <td>${repairAction}</td>
        <td class="pd-photo">${photoBefore}</td>
        <td class="pd-photo">${photoProgress}</td>
        <td class="pd-photo">${photoAfter}</td>
      </tr>`;
  }).join("");

  // Get surat pesanan no from first item if available
  const firstItem = expandedItems[0] || {};
  const spNo = firstItem.po_no || firstItem.report_no || firstItem.service_report_no || firstItem.do_number || "";

  return `
    <div class="pd-container">
      ${getCompanyHeaderHtml()}
      <div class="pd-title">PHOTO DOKUMENTASI</div>
      <div class="pd-subtitle">SURAT PESANAN NO : ${spNo}</div>
      <table class="pd-table">
        <thead>
          <tr>
            <th class="pd-th pd-center" style="width:4%;">No</th>
            <th class="pd-th" style="width:15%;">Project Name</th>
            <th class="pd-th" style="width:13%;">Model/Type</th>
            <th class="pd-th" style="width:12%;">Serial Number</th>
            <th class="pd-th" style="width:15%;">Repair Action</th>
            <th class="pd-th pd-center" style="width:13%;">Foto Pengantaran / Problem</th>
            <th class="pd-th pd-center" style="width:14%;">Foto Instal / Service</th>
            <th class="pd-th pd-center" style="width:14%;">Foto Selesai</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>`;
}

const PD_CSS = `
  .pd-container { max-width: 820px; margin: 0 auto; font-family: Arial, sans-serif; font-size: 10px; color: #000; }
  .pd-title { text-align: center; font-size: 14px; font-weight: bold; margin: 10px 0 2px; letter-spacing: 1px; }
  .pd-subtitle { text-align: center; font-size: 10px; font-weight: bold; margin-bottom: 10px; text-decoration: underline; }
  .pd-table { width: 100%; border-collapse: collapse; }
  .pd-th { background: #4da6ff; color: #000; font-weight: bold; font-size: 9px; text-align: center; border: 1px solid #000; padding: 5px 4px; }
  .pd-table td { border: 1px solid #000; padding: 5px 6px; vertical-align: middle; font-size: 9px; }
  .pd-center { text-align: center; }
  .pd-photo { padding: 4px; text-align: center; }
  @media print {
    @page { margin: 8mm; size: A4 landscape; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

function wrapDokumentasiDocument(body: string, autoPrint: boolean): string {
  const printScript = autoPrint
    ? `<script>
  window.onload = function() {
    var imgs = document.querySelectorAll('img');
    var total = imgs.length;
    var loaded = 0;
    function tryPrint() {
      setTimeout(function() { window.print(); }, 400);
    }
    if (total === 0) {
      tryPrint();
    } else {
      imgs.forEach(function(img) {
        if (img.complete) {
          loaded++;
          if (loaded >= total) tryPrint();
        } else {
          img.onload = img.onerror = function() {
            loaded++;
            if (loaded >= total) tryPrint();
          };
        }
      });
      setTimeout(tryPrint, 2500);
    }
  };
<\/script>`
    : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Photo Dokumentasi</title><style>${CSS}${PD_CSS}</style></head><body>${body}${printScript}</body></html>`;
}

/** Print Photo Dokumentasi untuk satu atau banyak service report sekaligus */
export async function printPhotoDokumentasi(items: any | any[]) {
  const arr = Array.isArray(items) ? items : [items];
  let win: Window | null = null;
  const willFetch = arr.some(
    (it) =>
      it?.id &&
      (needsFullReportFetch(it) ||
        it.photo_before === 'has_photo' ||
        it.photo_progress === 'has_photo' ||
        it.photo_after === 'has_photo' ||
        (!isImageSrc(it.photo_before) &&
          !isImageSrc(it.photo_progress) &&
          !isImageSrc(it.photo_after))),
  );
  if (willFetch) {
    win = window.open("", "_blank");
    if (win) {
      win.document.write("<!DOCTYPE html><html><body style='font-family:sans-serif;padding:24px;color:#555;'>Memuat foto dokumentasi...</body></html>");
    }
  }

  const fullItems = willFetch
    ? await Promise.all(arr.map((it) => fetchFullServiceReport(it)))
    : arr;

  const body = photoDokumentasiBody(fullItems);
  const html = wrapDokumentasiDocument(body, true);
  if (!win) {
    win = window.open("", "_blank");
  }
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}

export type ReportType = 'technical' | 'history' | 'copier';

function getReportItems(item: any): any[] {
  const d = item.delivery_order || item.job_order?.delivery_order || (item.do_number ? item : null);
  const items = (Array.isArray(item.delivery_order_items) && item.delivery_order_items.length > 0)
    ? item.delivery_order_items
    : (Array.isArray(d?.delivery_order_items) && d.delivery_order_items.length > 0)
      ? d.delivery_order_items
      : (Array.isArray(d?.items) && d.items.length > 0)
        ? d.items
        : [];
  return items;
}

function buildSubItemReport(baseReport: any, subItem: any, index: number, total: number): any {
  const masterStore = useMasterStore();
  const subUnit = subItem.unit || (subItem.unit_id ? masterStore.findUnit(subItem.unit_id) : null);
  const subProd = subItem.product || (subItem.product_id ? masterStore.findProduct(subItem.product_id) : null);
  const subBrand = subUnit?.brand || (subUnit?.brand_id ? masterStore.findBrand(subUnit.brand_id) : null) || subProd?.brand || (subItem.brand_id ? masterStore.findBrand(subItem.brand_id) : null);

  const rawModel = subUnit?.model || subProd?.name || subProd?.model || subItem.item_name || subItem.name || subItem.description || subItem.model || '-';
  const qtyStr = subItem.qty && subItem.qty > 1 ? ` (Qty: ${subItem.qty})` : '';
  const model = `${rawModel}${qtyStr}`;
  const serialNo = subUnit?.serial_no || subItem.serial_no || '-';

  const isCopier = !!subUnit?.is_copier || (rawModel || '').toLowerCase().includes('copier');
  const isComputer =
    !!subUnit?.is_computer ||
    (rawModel || '').toLowerCase().includes('computer') ||
    (rawModel || '').toLowerCase().includes('pc') ||
    (rawModel || '').toLowerCase().includes('laptop') ||
    (rawModel || '').toLowerCase().includes('notebook') ||
    (rawModel || '').toLowerCase().startsWith('nb ') ||
    (rawModel || '').toLowerCase().includes('desktop');
  const isSparepart =
    !subUnit &&
    (!!subProd || !!subItem.product_id || (!subItem.unit_id && !subUnit && Boolean(subItem.description && !subItem.unit_type_id)));

  const baseRef = baseReport.report_no || baseReport.job_order_no || baseReport.do_number || (baseReport.id ? `SR-${baseReport.id}` : '-');
  const serviceNo = total > 1 ? `${baseRef} (${index + 1}/${total})` : baseRef;

  return {
    ...baseReport,
    report_no: serviceNo,
    unit_id: subItem.unit_id || subUnit?.id,
    unit: subUnit || {
      model,
      serial_no: serialNo,
      brand: subBrand,
      is_copier: isCopier,
      is_computer: isComputer,
    },
    brand: subBrand,
    brand_name: subBrand?.name || subUnit?.brand?.name || '',
    model,
    serial_no: serialNo,
    machine_problem: baseReport.machine_problem || baseReport.problem || (baseReport.delivery_order?.do_number || baseReport.do_number ? `Pengantaran: ${rawModel}${qtyStr}` : ''),
    remarks: subItem.notes || subItem.remarks || baseReport.remarks || baseReport.action || '-',
    action_taken: baseReport.action_taken || baseReport.action || '-',
    delivery_order_items: [subItem],
    is_copier: isCopier,
    is_computer: isComputer,
    is_sparepart: isSparepart,
  };
}

/**
 * All forms applicable to this report, in order or by type.
 */
function getReportPages(item: any, type?: ReportType): string[] {
  const ctx = buildCtx(item);
  let pages: string[] = [];
  const subItems = getReportItems(item);

  if (type === 'technical') {
    const unitSubItems = subItems.filter(
      (s: any) => s.unit_id || s.unit || (!s.product_id && !s.product && !s.description),
    );
    if (unitSubItems.length > 1) {
      pages = unitSubItems.map((sub, idx) => {
        const subReport = buildSubItemReport(item, sub, idx, unitSubItems.length);
        const subCtx = buildCtx(subReport);
        return technicalReportBody(subReport, subCtx);
      });
    } else {
      pages = [technicalReportBody(item, ctx)];
    }
  } else if (type === 'history') {
    if (subItems.length > 1) {
      pages = subItems.map((sub, idx) => {
        const subReport = buildSubItemReport(item, sub, idx, subItems.length);
        const subCtx = buildCtx(subReport);
        return serviceReportBody(subReport, subCtx);
      });
    } else {
      pages = [serviceReportBody(item, ctx)];
    }
  } else if (type === 'copier') {
    pages = ctx.isCopier ? [copierServiceReportBody(item, ctx)] : [];
  } else {
    if (subItems.length > 1) {
      pages = subItems.map((sub, idx) => {
        const subReport = buildSubItemReport(item, sub, idx, subItems.length);
        const subCtx = buildCtx(subReport);
        return serviceReportBody(subReport, subCtx);
      });
    } else {
      pages = [serviceReportBody(item, ctx)];
    }
    if (!item.delivery_order && !item.delivery_order_items?.length && !item.do_number) {
      pages.unshift(technicalReportBody(item, ctx));
    }
    if (ctx.isCopier) {
      pages.push(copierServiceReportBody(item, ctx));
    }
  }

  return pages;
}

const CSS = `
  @media print {
    @page { size: A4 portrait; margin: 8mm 6mm; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0; margin: 0; }
    .page { page-break-after: always; break-after: page; margin: 0; padding: 0; }
    .page:last-child { page-break-after: auto; break-after: auto; }
  }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; line-height: 1.35; margin: 0; padding: 12px; color: #000; background: #fff; }
  .pdf-root {
    font-family: Arial, Helvetica, sans-serif !important;
    font-size: 11px !important;
    line-height: 1.35 !important;
    color: #000 !important;
    background: #fff !important;
    margin: 0;
    padding: 0;
  }
  .pdf-root table, .pdf-root td, .pdf-root th, .pdf-root div, .pdf-root span {
    font-family: Arial, Helvetica, sans-serif;
    line-height: 1.35;
    letter-spacing: normal;
    box-sizing: border-box;
  }
  .page {
    page-break-after: always;
    break-after: page;
    page-break-inside: avoid;
    break-inside: avoid;
    width: 100%;
    box-sizing: border-box;
    margin-bottom: 24px;
  }
  .pdf-root .page {
    margin-bottom: 0;
  }
  /* Kompensasi offset baseline teks html2canvas agar jarak atas-bawah di PDF sama persis dengan Print */
  .pdf-root .title-bar { padding: 3px 5px 8px; }
  .pdf-root .section-title { padding: 2px 4px 7px; }
  .pdf-root .meta-table td { padding: 3px 6px 7px; vertical-align: middle; }
  .pdf-root .data-table td { padding: 3px 8px 7px; vertical-align: middle; }
  .pdf-root .tested-table td { padding: 2px 6px 6px; vertical-align: middle; }
  .pdf-root .bottom-table td { padding: 3px 8px 7px; }
  .page:last-child {
    page-break-after: auto;
    break-after: auto;
    margin-bottom: 0;
  }
  .container { width: 100%; max-width: 790px; margin: 0 auto; border: 2px solid #000; box-sizing: border-box; background: #fff; }
  .header-box { width: 100%; border-bottom: 2px solid #000; padding: 8px 12px; box-sizing: border-box; text-align: center; }
  .header-inner { margin: 0 auto; border-collapse: collapse; }
  .header-inner td { padding: 0; vertical-align: middle; }
  .logo-col { padding-right: 16px !important; text-align: center; }
  .info-col { text-align: left; }
  .logo { width: 75px; height: 75px; display: block; }
  .company-name { font-size: 20px; font-weight: bold; color: #0070c0; margin: 0; line-height: 1.15; }
  .tagline { font-size: 13px; font-style: italic; font-weight: bold; margin: 2px 0 3px; }
  .address { font-size: 9.5px; font-weight: normal; line-height: 1.35; margin: 0; }
  .title-bar { background-color: #000; color: #fff; text-align: center; font-size: 18px; font-weight: bold; padding: 5px; }
  .grid-table { width: 100%; border-collapse: collapse; font-weight: bold; text-transform: uppercase; font-size: 10px; }
  .grid-table td { border: 1px solid #000; padding: 3px 6px; }
  .bg-black { background-color: #000; color: #fff; text-align: center; }
  .text-center { text-align: center; }
  .section-title { background-color: #2b579a; color: #fff; text-align: center; font-size: 14px; font-weight: bold; padding: 4px; border-bottom: 2px solid #000; }
  .data-table { width: 100%; border-collapse: collapse; font-weight: bold; font-size: 11px; }
  .data-table td { border-bottom: 1px solid #000; padding: 5px 8px; vertical-align: top; }
  .data-table tr:last-child td { border-bottom: 2px solid #000; }
  .data-table .label-col { width: 30%; border-right: 1px solid #000; }
  .data-table .val-col { width: 70%; }
  .meta-table { width: 100%; border-collapse: collapse; font-weight: bold; }
  .meta-table td { border-bottom: 2px solid #000; padding: 5px; width: 50%; }
  .meta-table .right-col { border-left: 2px solid #000; }
  .components-grid { display: grid; grid-template-columns: 1fr 1fr; }
  .comp-item { padding: 2px 0; border-bottom: 1px dotted #999; margin-right: 10px; }
  .bottom-table { width: 100%; border-collapse: collapse; font-weight: bold; font-size: 11px; }
  .bottom-table td { padding: 4px 8px; border-bottom: 1px solid #000; vertical-align: top; }
  .kv { display: flex; }
  .kv-k { width: 80px; }
  .tested-table { width: 100%; border-collapse: separate; border-spacing: 0; font-weight: normal; font-size: 11px; }
  .tested-table td { border-bottom: 1px solid #000; padding: 3px 6px; vertical-align: middle; line-height: 1.35; }
  .tested-table tr:last-child td { border-bottom: none; }
  .tested-table .tt-label { width: 42%; border-right: 1px solid #000; font-weight: bold; }
  .tested-table .tt-val { padding-left: 8px; }
  .signature-block { display: flex; justify-content: space-between; padding: 12px 24px 20px; font-weight: bold; text-align: center; }
  .sig-side { width: 44%; }
  .sig-title { font-size: 12px; margin-bottom: 4px; }
  .sig-line { min-height: 52px; border-bottom: 1.5px solid #000; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 4px; margin-bottom: 6px; }
  .sig-name { font-size: 11px; margin-top: 2px; }
  .sig-role { font-size: 9px; font-weight: normal; color: #555; }
`;

function wrapDocument(pages: string[], autoPrint: boolean): string {
  const body = pages.map((p) => `<div class="page">${p}</div>`).join('\n');
  const printScript = autoPrint
    ? `<script>window.onload = function() { setTimeout(function() { window.print(); }, 500); }<\/script>`
    : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}${printScript}</body></html>`;
}

async function ensureMasterDataLoaded() {
  try {
    await ensureBiasLogoLoaded();
    const store = useMasterStore();
    const prods = (store.products as any)?.value || store.products || [];
    if (prods.length === 0) {
      await store.refreshOnly(["products", "sparepartRequests"]);
    }
  } catch {
    // Ignore error
  }
}

/** Print/PDF — all forms in one window, one page per form. */
export async function printServiceReport(item: any, type?: ReportType) {
  let printWindow: Window | null = null;
  const willFetch = item?.id && needsFullReportFetch(item);

  if (willFetch) {
    printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write("<!DOCTYPE html><html><body style='font-family:sans-serif;padding:24px;color:#555;'>Memuat data laporan...</body></html>");
    }
  }

  await ensureMasterDataLoaded();
  const fullItem = willFetch ? await fetchFullServiceReport(item) : item;
  const pages = getReportPages(fullItem, type);
  if (pages.length === 0) {
    if (printWindow) printWindow.close();
    alert("This item does not have this type of report (e.g. not a copier).");
    return;
  }
  const html = wrapDocument(pages, true);
  if (!printWindow) {
    printWindow = window.open("", "_blank");
  }
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  }
}

export async function printMultipleServiceReports(items: any[], type?: ReportType) {
  let printWindow: Window | null = null;
  const willFetch = items.some((it) => it?.id && needsFullReportFetch(it));

  if (willFetch) {
    printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write("<!DOCTYPE html><html><body style='font-family:sans-serif;padding:24px;color:#555;'>Memuat data laporan...</body></html>");
    }
  }

  await ensureMasterDataLoaded();
  const fullItems = willFetch
    ? await Promise.all(items.map((it) => fetchFullServiceReport(it)))
    : items;

  const allPages = fullItems.flatMap((item) => getReportPages(item, type));
  if (allPages.length === 0) {
    if (printWindow) printWindow.close();
    alert("No valid reports found for the selected type.");
    return;
  }

  const html = wrapDocument(allPages, true);
  if (!printWindow) {
    printWindow = window.open("", "_blank");
  }
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  }
}

/**
 * Returns the form HTML string without auto-print, suitable for iframe preview.
 * Contains all forms in order (Technical, Service, + Copier for copier units).
 */
export function getServiceReportFormHtml(item: any, type?: ReportType): string {
  return wrapDocument(getReportPages(item, type), false);
}

export async function downloadServiceReportPdf(item: any, type?: ReportType): Promise<boolean> {
  await ensureMasterDataLoaded();
  const fullItem = (item?.id && (needsFullReportFetch(item) || (isDeliveryOrderItem(item) && (!isImageSrc(item.customer_signature) || !isImageSrc(item.technician_signature)))))
    ? await fetchFullServiceReport(item)
    : item;

  const pages = getReportPages(fullItem, type);
  if (pages.length === 0) {
    alert("This item does not have this type of report (e.g. not a copier).");
    return false;
  }
  try {
    const { default: html2pdf } = await import("html2pdf.js");
    const container = document.createElement("div");
    container.className = "pdf-root";
    container.innerHTML = `<style>${CSS}</style>` + pages.map((p) => `<div class="page">${p}</div>`).join('\n');

    const reportNo = (fullItem.report_no || fullItem.do_number || `SR-${fullItem.id || 'doc'}`).replace(/[\/\\?%*:|"<>]/g, '_');
    const opt: any = {
      margin: [8, 8, 8, 8],
      filename: `Laporan_Servis_${reportNo}.pdf`,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, logging: false },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css"] },
    };

    await html2pdf().set(opt).from(container).save();
    return true;
  } catch (e) {
    console.error("Failed to download service report pdf:", e);
    return false;
  }
}
