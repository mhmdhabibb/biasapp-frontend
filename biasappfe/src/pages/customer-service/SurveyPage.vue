<script setup lang="ts">
// @ts-nocheck
import { ref, reactive, computed, onMounted, onUnmounted, watch } from "vue";
import PageHeader from "@/components/ui/PageHeader.vue";
import DataTable from "@/components/ui/DataTable.vue";
import FormModal from "@/components/ui/FormModal.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import CustomSelect from "@/components/ui/CustomSelect.vue";
import DateTime24Input from "@/components/ui/DateTime24Input.vue";
import AssignTechnicianModal, { type AssignSubmitPayload } from "@/components/ui/AssignTechnicianModal.vue";
import { useAuth } from "@/composables/useAuth";
import { useMasterStore } from "@/composables/useMasterStore";
import { usePermission } from "@/composables/usePermission";
import { useToast } from "@/composables/useToast";
import { resources } from "@/services/resource.service";
import { getAssignedTeamDisplay, getJobMemberTechIds } from "@/utils/jobTechnician";
import { downloadSurveyAttachment, fetchSurveyAttachmentBlobUrl, formatFileSize, normalizeSurveyPhotos } from "@/utils/surveyFiles";
import { useRouter } from "vue-router";
import type { TableColumn } from "@/types";

// Module-level cache for instant zero-latency page transitions
let cachedSurveys: any[] = [];

const props = defineProps<{ embedded?: boolean }>();
const emit = defineEmits<{ (e: "count", count: number): void }>();

const toast = useToast();
const { currentUser } = useAuth();
const { can } = usePermission();
const router = useRouter();
const { customers, units, technicians, jobOrders, deliveryOrders, findTechnician, ensureResourcesLoaded, formatUnitDisplayName } = useMasterStore();

const columns: TableColumn[] = [
  { key: "survey_no", label: "Survey No" },
  { key: "_customer", label: "Customer" },
  { key: "_technician", label: "Teknisi Ditugaskan" },
  { key: "_scheduled_date", label: "Jadwal Survey" },
  { key: "_unit", label: "Unit / Minat" },
  { key: "price", label: "Perkiraan Harga" },
  { key: "status", label: "Status" },
  { key: "_field_findings", label: "Hasil Lapangan" },
];

const data = ref<any[]>(cachedSurveys);
const isLoading = ref(cachedSurveys.length === 0);
const isLoadingDetail = ref(false);
const showModal = ref(false);
const showConfirm = ref(false);
const showDetailModal = ref(false);
const showAssignModal = ref(false);
const assigningRow = ref<any>(null);
const isAssigning = ref(false);
const assignInitial = ref({
  technician_id: "",
  member_technician_ids: [] as string[],
  scheduled_date: "",
  instructions: "",
});

function findJobOrderForSurvey(surveyId: string | number) {
  return (jobOrders.value as any[]).find(
    (j: any) => String(j.survey_id || "") === String(surveyId),
  ) || null;
}

function getSurveyTeam(row: any) {
  const jo = findJobOrderForSurvey(row.id);
  const target = jo ? { ...row, member_technician_ids: jo.member_technician_ids, job_order_technicians: jo.job_order_technicians } : row;
  return getAssignedTeamDisplay(target, findTechnician);
}

function openAssign(row: any) {
  assigningRow.value = row;
  const jo = findJobOrderForSurvey(row.id);
  assignInitial.value = {
    technician_id: row.technician_id ? String(row.technician_id) : "",
    member_technician_ids: jo ? getJobMemberTechIds(jo) : getJobMemberTechIds(row),
    scheduled_date: row.scheduled_date || "",
    instructions: jo?.instructions || row.remarks || "",
  };
  showAssignModal.value = true;
}

function canDecideSurvey(row: any) {
  const st = String(row?.status || '').toLowerCase();
  const result = String(row?.result || '').toLowerCase();
  return st !== 'matched' && st !== 'cancelled' && result !== 'matched' && result !== 'not_matched' && (row?._hasFindings || st === 'completed' || !!row?.completed_at);
}
function isSurveyMatched(row: any) {
  const st = String(row?.status || '').toLowerCase();
  const result = String(row?.result || '').toLowerCase();
  return st === 'matched' || result === 'matched';
}
function isSurveyNotMatched(row: any) {
  const st = String(row?.status || '').toLowerCase();
  const result = String(row?.result || '').toLowerCase();
  return st === 'cancelled' || result === 'not_matched';
}
async function setSurveyDecision(row: any, matched: boolean) {
  try {
    await resources.surveys.update(String(row.id), {
      status: matched ? 'matched' : 'cancelled',
      result: matched ? 'matched' : 'not_matched',
    });
    toast.success(matched ? 'Survey ditandai cocok.' : 'Survey ditandai tidak cocok.');
    window.dispatchEvent(new CustomEvent('bias:data-mutated'));
    await fetchData(true);
  } catch (e: any) {
    toast.error('Gagal memperbarui status survey: ' + (e?.message || 'Error'));
  }
}

async function handleAssignSubmit(payload: AssignSubmitPayload) {
  if (!assigningRow.value) return;
  isAssigning.value = true;
  try {
    await resources.surveys.update(String(assigningRow.value.id), {
      technician_id: payload.technician_id,
      member_technician_ids: payload.member_technician_ids,
      scheduled_date: payload.scheduled_date,
    });
    toast.success("Teknisi survey berhasil ditugaskan!");
    showAssignModal.value = false;
    window.dispatchEvent(new CustomEvent("bias:data-mutated"));
    await fetchData(true);
  } catch (e: any) {
    toast.error("Gagal menugaskan teknisi: " + (e?.message || "Error"));
  } finally {
    isAssigning.value = false;
  }
}
const selectedDetailItem = ref<any>(null);
const zoomPhoto = ref<string | null>(null);
const editingItem = ref<any>(null);
const deletingItem = ref<any>(null);

const customerOptions = computed(() =>
  (customers.value as any[]).map((c: any) => ({
    value: c.id,
    label: c.company_name || c.name,
  })),
);

const unitOptions = computed(() =>
  (units.value as any[]).map((u: any) => ({
    value: u.id,
    label: formatUnitDisplayName(u),
  })),
);

const technicianOptions = computed(() => [
  { value: "", label: "-- Belum Ditugaskan / Pilih Nanti --" },
  ...(technicians.value as any[]).map((t: any) => ({
    value: t.id,
    label: t.user?.name || t.name || `Teknisi ${t.employee_code || t.id}`,
  })),
]);

const statusOptions = [
  { value: "pending", label: "Pending" },
  { value: "matched", label: "Cocok (Matched)" },
  { value: "cancelled", label: "Dibatalkan (Cancelled)" },
];

const form = reactive({
  customer_id: "",
  unit_id: null as string | null,
  price: null as number | null,
  technician_id: "",
  scheduled_date: "",
  survey_address: "",
  contact_person: "",
  contact_phone: "",
  result: "pending",
  status: "pending",
  remarks: "",
});

watch(() => form.customer_id, (cId) => {
  if (!cId) return;
  const cust = (customers.value as any[]).find((c: any) => String(c.id) === String(cId));
  if (cust) {
    if (!form.survey_address || form.survey_address === "") {
      form.survey_address = cust.address || "";
    }
    if (!form.contact_person || form.contact_person === "") {
      form.contact_person = cust.pic_name || "";
    }
    if (!form.contact_phone || form.contact_phone === "") {
      form.contact_phone = cust.phone || "";
    }
  }
});

watch(() => form.unit_id, (uId) => {
  if (!uId) return;
  const found = (units.value as any[]).find((u: any) => u.id === uId);
  if (found && found.price != null && Number(found.price) > 0) {
    form.price = Number(found.price);
  }
});

const selectedUnitHasPrice = computed(() => {
  if (!form.unit_id) return false;
  const found = (units.value as any[]).find((u: any) => u.id === form.unit_id);
  return !!(found && found.price != null && Number(found.price) > 0);
});

async function fetchData(silent = false) {
  if (!silent && data.value.length === 0) {
    isLoading.value = true;
  }
  try {
    const res = await resources.surveys.list();
    const list = Array.isArray((res as any)?.data)
      ? (res as any).data
      : Array.isArray(res)
        ? res
        : [];
    const formatted = (list as any[]).map((r: any) => {
      const techName = r.technician?.user?.name || r.technician?.name;
      const hasAttachments = Array.isArray(r.attachments) && r.attachments.length > 0;
      const hasMultiPhotos = Array.isArray(r.photo_locations) && r.photo_locations.length > 0;
      const hasFindings = !!(r.electrical_condition || r.access_condition || r.recommended_model || r.photo_location || hasMultiPhotos || hasAttachments || r.technician_notes);
      return {
        ...r,
        price: r.price != null ? r.price : (r.unit?.price != null ? r.unit.price : null),
        _customer: r.customer?.company_name || r.customer?.name || "-",
        _technician: techName || (r.technician_id ? `Teknisi Terpilih` : "-"),
        _scheduled_date: r.scheduled_date ? new Date(r.scheduled_date).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) : "-",
        _unit: r.unit ? formatUnitDisplayName(r.unit) : (r.recommended_model ? `Rekomendasi: ${r.recommended_model}` : "-"),
        _field_findings: hasFindings ? "Sudah Survey" : "Belum Survey",
        _hasFindings: hasFindings,
      };
    });
    data.value = formatted;
    cachedSurveys = formatted;
  } catch (e: any) {
    toast.error("Gagal memuat survey: " + (e?.message || "Error"));
  } finally {
    isLoading.value = false;
  }
}

function openAdd() {
  editingItem.value = null;
  Object.assign(form, {
    customer_id: "",
    unit_id: null,
    price: null,
    technician_id: "",
    scheduled_date: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    survey_address: "",
    contact_person: "",
    contact_phone: "",
    result: "pending",
    status: "pending",
    remarks: "",
  });
  showModal.value = true;
}

function openEdit(item: any) {
  editingItem.value = item;
  Object.assign(form, {
    customer_id: item.customer_id || "",
    unit_id: item.unit_id || null,
    price: item.price != null ? Number(item.price) : (item.unit?.price != null ? Number(item.unit.price) : null),
    technician_id: item.technician_id || "",
    scheduled_date: item.scheduled_date ? new Date(item.scheduled_date).toISOString().slice(0, 16) : "",
    survey_address: item.survey_address || item.customer?.address || "",
    contact_person: item.contact_person || item.customer?.pic_name || "",
    contact_phone: item.contact_phone || item.customer?.phone || "",
    result: item.result || "pending",
    status: item.status || "pending",
    remarks: item.remarks || "",
  });
  showModal.value = true;
}

async function openDetail(item: any) {
  selectedDetailItem.value = { ...item };
  showDetailModal.value = true;
  if (item.id && (item.photo_location === 'has_photo' || item._hasFindings)) {
    try {
      isLoadingDetail.value = true;
      const res = await resources.surveys.get(String(item.id));
      const full = (res as any)?.data || res;
      if (full && selectedDetailItem.value?.id === item.id) {
        selectedDetailItem.value = {
          ...selectedDetailItem.value,
          ...full,
          _customer: item._customer,
          _technician: item._technician,
          _scheduled_date: item._scheduled_date,
        };
      }
    } catch (err) {
      console.warn("Gagal memuat detail lengkap survey:", err);
    } finally {
      isLoadingDetail.value = false;
    }
  }
}

async function handleSubmit() {
  if (!form.customer_id) {
    toast.warning("Customer wajib diisi.");
    return;
  }
  const payload: any = {
    customer_id: form.customer_id,
    unit_id: form.unit_id || null,
    price: form.price != null && form.price !== '' && Number(form.price) > 0 ? Number(form.price) : null,
    technician_id: form.technician_id || undefined,
    scheduled_date: form.scheduled_date ? new Date(form.scheduled_date).toISOString() : undefined,
    survey_address: form.survey_address,
    contact_person: form.contact_person,
    contact_phone: form.contact_phone,
    result: form.result || "pending",
    status: form.status || "pending",
    remarks: form.remarks || "",
  };
  try {
    if (form.price && form.unit_id) {
      const targetUnit = (units.value as any[]).find((u: any) => u.id === form.unit_id);
      if (targetUnit && (!targetUnit.price || Number(targetUnit.price) === 0)) {
        try {
          await resources.units.update(form.unit_id, { price: Number(form.price) });
          targetUnit.price = Number(form.price);
        } catch (err) {
          console.warn("Could not update unit price:", err);
        }
      }
    }
    if (editingItem.value) {
      await resources.surveys.update(String(editingItem.value.id), payload);
      toast.success("Survey berhasil diupdate" + (form.technician_id ? " dan Job Order teknisi diperbarui!" : "."));
    } else {
      await resources.surveys.create(payload);
      toast.success("Survey berhasil dibuat" + (form.technician_id ? " dan Job Order teknisi otomatis dibuat!" : "."));
    }
    showModal.value = false;
    window.dispatchEvent(new CustomEvent("bias:data-mutated"));
    await fetchData(true);
  } catch (e: any) {
    toast.error("Gagal menyimpan survey: " + (e?.message || "Error"));
  }
}

function openDelete(item: any) {
  deletingItem.value = item;
  showConfirm.value = true;
}

async function handleDelete() {
  if (!deletingItem.value) return;
  try {
    await resources.surveys.remove(String(deletingItem.value.id));
    toast.success("Survey deleted.");
    window.dispatchEvent(new CustomEvent("bias:data-mutated"));
    await fetchData(true);
  } catch (e: any) {
    toast.error("Gagal menghapus survey: " + (e?.message || "Error"));
  } finally {
    showConfirm.value = false;
    deletingItem.value = null;
  }
}

async function handleNextSurvey(item: any) {
  try {
    isLoading.value = true;
    const surveyNo = String(item.survey_no || item.id || "");
    const existing = ((deliveryOrders.value as any[]) || []).find((d: any) => {
      const note = String(d?.notes || "");
      return String(d?.do_type || "").toLowerCase() === "service" && !!surveyNo && note.includes(`Survey ${surveyNo}`);
    });
    if (existing) {
      if (item.status !== "matched") {
        await resources.surveys.update(String(item.id), { status: "matched", result: "matched" });
      }
      toast.info(`Standalone untuk survey ini sudah ada: ${existing.do_number || existing.id}`);
      window.dispatchEvent(new CustomEvent("bias:data-mutated"));
      await fetchData(true);
      return;
    }

    const cust = (customers.value as any[]).find((c: any) => String(c.id) === String(item.customer_id));
    const unit = (units.value as any[]).find((u: any) => String(u.id) === String(item.unit_id));
    const doPayload: any = {
      do_type: "service",
      status: "pending",
      customer_id: item.customer_id || undefined,
      customer_category: "Stand Alone",
      delivery_date: new Date().toISOString(),
      delivery_address: item.survey_address || cust?.address || "",
      recipient_name: cust?.pic_name || cust?.company_name || cust?.name || "",
      recipient_phone: cust?.phone || "",
      notes: `Dibuat dari Survey ${surveyNo}${item.recommended_model ? ` - Rekomendasi: ${item.recommended_model}` : ""}`,
      project_name: item.recommended_model || unit?.model || unit?.name || "Standalone Service dari Survey",
    };
    if (item.unit_id || item.recommended_model) {
      doPayload.delivery_order_items = [{
        unit_id: item.unit_id || undefined,
        qty: 1,
        model: unit?.model || unit?.name || item.recommended_model || "",
        serial_no: unit?.serial_no || "",
        description: item.recommended_model ? `Rekomendasi survey: ${item.recommended_model}` : "",
        is_first_installation: true,
      }];
    }
    const created: any = await resources.deliveryOrders.create(doPayload);
    await resources.surveys.update(String(item.id), { status: "matched", result: "matched" });
    window.dispatchEvent(new CustomEvent("bias:data-mutated"));
    toast.success(`Survey disetujui. Standalone Service ${created?.do_number || ""} dibuat.`);
    await fetchData(true);
  } catch (e: any) {
    toast.error("Gagal membuat Standalone Service dari survey: " + (e?.message || "Error"));
  } finally {
    isLoading.value = false;
  }
}

async function cancelSurvey(item: any) {
  if (!confirm("Apakah Anda yakin ingin membatalkan survey ini?")) {
    return;
  }
  try {
    isLoading.value = true;
    await resources.surveys.update(String(item.id), { status: "cancelled", result: "not_matched" });
    toast.success("Survey dibatalkan.");
    window.dispatchEvent(new CustomEvent("bias:data-mutated"));
    await fetchData(true);
  } catch (e: any) {
    toast.error("Gagal membatalkan survey: " + (e?.message || "Error"));
  } finally {
    isLoading.value = false;
  }
}

function openZoom(photo: string) {
  if (photo && photo !== 'has_photo') {
    zoomPhoto.value = photo;
  }
}

const previewFile = ref<{ url: string; fileName: string; mimeType: string } | null>(null);
const previewingAttachmentId = ref<string | null>(null);

function closePreviewFile() {
  if (previewFile.value?.url) {
    URL.revokeObjectURL(previewFile.value.url);
  }
  previewFile.value = null;
}

async function handlePreviewSurveyAttachment(att: any) {
  if (!selectedDetailItem.value?.id) return;
  previewingAttachmentId.value = String(att.id);
  try {
    const { url, mimeType } = await fetchSurveyAttachmentBlobUrl(
      String(selectedDetailItem.value.id),
      att,
    );
    closePreviewFile();
    previewFile.value = {
      url,
      fileName: att.file_name || "Lampiran Survey",
      mimeType,
    };
  } catch (e: any) {
    toast.error("Gagal memuat preview file: " + (e?.message || "Error"));
  } finally {
    previewingAttachmentId.value = null;
  }
}

async function handleDownloadSurveyAttachment(att: any) {
  if (!selectedDetailItem.value?.id) return;
  try {
    await downloadSurveyAttachment(String(selectedDetailItem.value.id), att);
  } catch (e: any) {
    toast.error("Gagal mengunduh file: " + (e?.message || "Error"));
  }
}

function createSaleFromSurvey(item: any) {
  showDetailModal.value = false;
  const q = new URLSearchParams();
  if (item.customer_id) q.set("customer_id", String(item.customer_id));
  if (item.unit_id) q.set("unit_id", String(item.unit_id));
  if (item.price != null && Number(item.price) > 0) q.set("price", String(item.price));
  if (item.survey_address) q.set("installation_address", String(item.survey_address));
  if (item.recommended_model) q.set("recommended_model", String(item.recommended_model));
  router.push(`/customer-service/sales?${q.toString()}`);
}

let surveyTimer: ReturnType<typeof setInterval> | null = null;
function silentRefresh() {
  if (showModal.value || showConfirm.value || showDetailModal.value) return;
  void fetchData(true);
}
function onVisibilityChange() {
  if (document.visibilityState === "visible") {
    silentRefresh();
  }
}

onMounted(() => {
  // Run master resource sync and survey list concurrently for rapid render
  void Promise.all([
    ensureResourcesLoaded("/customer-service/surveys"),
    fetchData(),
  ]);
  surveyTimer = setInterval(silentRefresh, 15000);
  window.addEventListener("focus", silentRefresh);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("bias:data-mutated", silentRefresh);
});

watch(
  () => data.value.length,
  (len) => emit("count", len),
  { immediate: true },
);

defineExpose({ openAdd });

onUnmounted(() => {
  if (surveyTimer) {
    clearInterval(surveyTimer);
    surveyTimer = null;
  }
  window.removeEventListener("focus", silentRefresh);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  window.removeEventListener("bias:data-mutated", silentRefresh);
});
</script>

<template>
  <div>
    <PageHeader v-if="!props.embedded" title="Survey" button-label="Add Survey" permission="survey:create" @add="openAdd" />
    <DataTable :columns="columns" :data="data" :loading="isLoading" search-placeholder="Search surveys..." permission="survey">
      <template #cell-_technician="{ row, value }">
        <div v-if="row.technician_id" style="display: flex; flex-direction: column; gap: 2px;">
          <template v-if="getSurveyTeam(row).memberNames.length > 0">
            <span class="badge badge-info" style="font-size: 0.78rem; width: fit-content;">
              👷 Kepala: {{ getSurveyTeam(row).leadName || value }}
            </span>
            <span style="font-size: 11px; color: var(--color-text-muted);">
              Anggota ({{ getSurveyTeam(row).memberNames.length }}): {{ getSurveyTeam(row).memberNames.join(', ') }}
            </span>
          </template>
          <span v-else class="badge badge-info" style="font-size: 0.78rem; width: fit-content;">
            👷 {{ getSurveyTeam(row).leadName || value }}
          </span>
        </div>
        <span v-else class="text-muted" style="font-size: 0.8rem; font-style: italic;">
          Belum Ditugaskan
        </span>
      </template>
      <template #cell-price="{ value }">
        <span class="font-medium" style="font-weight: 600; color: #1e3a8a;">
          {{ value ? 'Rp ' + Number(value).toLocaleString('id-ID') : '-' }}
        </span>
      </template>
      <template #cell-status="{ value }">
        <span
          class="badge"
          :class="
            value === 'matched'
              ? 'badge-success'
              : value === 'cancelled'
                ? 'badge-danger'
                : value === 'in_progress'
                  ? 'badge-info'
                  : 'badge-warning'
          "
        >
          {{
            value === 'matched'
              ? 'Cocok'
              : value === 'cancelled'
                ? 'Batal'
                : value === 'in_progress'
                  ? 'In Progress'
                  : value === 'completed'
                    ? 'Menunggu Keputusan'
                    : 'Pending'
          }}
        </span>
      </template>
      <template #cell-_field_findings="{ row }">
        <button v-if="row._hasFindings" class="action-btn action-btn--sm" title="Lihat Hasil" @click="openDetail(row)">
          <svg class="action-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        </button>
        <span v-else class="text-muted" style="font-size: 0.75rem;">-</span>
      </template>
      <template #actions="{ row }">
        <div class="action-buttons">
          <template v-if="canDecideSurvey(row)">
            <button class="action-btn" title="Cocok" style="color:#16a34a;border-color:transparent;" @click="setSurveyDecision(row, true)">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </button>
            <button class="action-btn" title="Tidak Cocok" style="color:#dc2626;border-color:transparent;" @click="setSurveyDecision(row, false)">
              <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </template>

          <button
            v-if="isSurveyMatched(row)"
            class="action-btn"
            style="color: var(--color-primary); border-color: transparent;"
            :title="row.technician_id ? 'Re-assign Teknisi Survey' : 'Assign Teknisi Survey'"
            @click="openAssign(row)"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="8.5" cy="7" r="4"></circle>
              <line x1="20" y1="8" x2="20" y2="14"></line>
              <line x1="23" y1="11" x2="17" y2="11"></line>
            </svg>
          </button>

          <button
            v-if="isSurveyMatched(row)"
            class="action-btn btn-icon-only"
            type="button"
            aria-label="Buat Standalone"
            title="Buat Standalone Service"
            @click="handleNextSurvey(row)"
            style="color: var(--color-primary); border-color: transparent;"
          >
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><title>Buat Standalone</title><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>
          </button>

        <button class="action-btn" title="Edit" @click="openEdit(row)">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
          </svg>
        </button>
        <button class="action-btn" title="Delete" @click="openDelete(row)">
          <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
        </div>
      </template>
    </DataTable>

    <!-- Create / Edit Survey Modal -->
    <FormModal :open="showModal" :title="editingItem ? 'Edit Survey' : 'Add Survey'" @close="showModal = false" @submit="handleSubmit">
      <div class="form-group">
        <label class="form-label">Customer <span class="text-danger">*</span></label>
        <CustomSelect v-model="form.customer_id" :options="customerOptions" placeholder="-- Select Customer --" />
      </div>

      <div v-if="form.customer_id" class="form-group mt-3">
        <label for="survey-customer-category" class="form-label">Customer Type</label>
        <input
          id="survey-customer-category"
          value="Survey"
          type="text"
          class="form-input"
          readonly
          disabled
          title="Otomatis mengikuti jenis transaksi Survey"
        />
        <span class="form-hint" style="font-size: 11px; color: var(--color-text-muted);">
          Otomatis mengikuti jenis transaksi (Survey).
        </span>
      </div>

      <div class="form-group mt-3">
        <label class="form-label">Alamat Survey</label>
        <textarea v-model="form.survey_address" class="form-input" rows="2" placeholder="Alamat lokasi customer yang akan disurvey..."></textarea>
      </div>

      <div class="responsive-flex mt-3">
        <div class="form-group" style="flex: 1;">
          <label class="form-label">PIC / Kontak Lapangan</label>
          <input v-model="form.contact_person" type="text" class="form-input" placeholder="Nama PIC..." />
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label">No. Telepon / HP</label>
          <input v-model="form.contact_phone" type="text" class="form-input" placeholder="08..." />
        </div>
      </div>

      <div class="card p-md mt-3" style="background: var(--color-surface-sunken); border: 1px dashed var(--color-primary);">
        <h4 class="text-sm font-bold mb-2" style="color: var(--color-primary);">👷 Penugasan Teknisi / Surveyor</h4>
        <div class="form-group">
          <label class="form-label">Tugaskan Teknisi (Job Order)</label>
          <CustomSelect v-model="form.technician_id" :options="technicianOptions" placeholder="-- Pilih Teknisi --" />
          <p class="text-xs text-muted mt-1">Saat teknisi dipilih, Job Order survey akan otomatis muncul di aplikasi teknisi.</p>
        </div>
        <div class="form-group mt-2">
          <label class="form-label">Tanggal &amp; Waktu Jadwal Survey</label>
          <DateTime24Input v-model="form.scheduled_date" />
        </div>
      </div>

      <div class="form-group mt-3">
        <label class="form-label">Unit Minat (Opsional)</label>
        <CustomSelect v-model="form.unit_id" :options="unitOptions" placeholder="-- Pilih Unit (Jika sudah ada perkiraan) --" />
      </div>

      <div class="form-group mt-3">
        <label class="form-label">
          Perkiraan Harga (Rp) <span class="text-muted" style="font-size: 11px; font-weight: normal;">(Opsional)</span>
        </label>
        <input
          v-model.number="form.price"
          type="number"
          class="form-input"
          placeholder="Opsional — Masukkan nominal harga jika ingin ditentukan"
        />
      </div>

      <div class="form-group mt-3">
        <label class="form-label">Remarks / Instruksi Survey</label>
        <textarea v-model="form.remarks" class="form-input" rows="2" placeholder="Catatan instruksi khusus untuk teknisi survey..."></textarea>
      </div>
    </FormModal>

    <!-- Survey Detail Modal (Hasil Survey Lapangan) -->
    <FormModal :open="showDetailModal" title="Detail Hasil Survey Lapangan" @close="showDetailModal = false">
      <div v-if="selectedDetailItem" class="survey-detail-content">
        <div class="p-md mb-md" style="background: var(--color-surface-sunken); border-radius: var(--radius-md);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span class="font-bold text-md">{{ selectedDetailItem.survey_no }}</span>
            <span class="badge" :class="selectedDetailItem.status === 'matched' ? 'badge-success' : selectedDetailItem.status === 'cancelled' ? 'badge-danger' : 'badge-warning'">
              {{ selectedDetailItem.status.toUpperCase() }}
            </span>
          </div>
          <div class="text-sm"><strong>Customer:</strong> {{ selectedDetailItem._customer }}</div>
          <div class="text-sm"><strong>Alamat:</strong> {{ selectedDetailItem.survey_address || selectedDetailItem.customer?.address || '-' }}</div>
          <div class="text-sm"><strong>Kontak:</strong> {{ selectedDetailItem.contact_person || '-' }} ({{ selectedDetailItem.contact_phone || '-' }})</div>
          <div class="text-sm"><strong>Teknisi:</strong> {{ selectedDetailItem._technician }}</div>
          <div class="text-sm"><strong>Jadwal:</strong> {{ selectedDetailItem._scheduled_date }}</div>
          <div v-if="selectedDetailItem.remarks" class="text-sm mt-1"><strong>Catatan CS:</strong> {{ selectedDetailItem.remarks }}</div>
        </div>

        <h4 class="font-bold mb-sm text-sm" style="color: var(--color-primary);">📋 Laporan Hasil Temuan Teknisi</h4>
        <div class="info-grid p-md" style="border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface);">
          <div class="mb-sm">
            <span class="text-xs text-muted block">Rekomendasi Tipe Unit / Mesin:</span>
            <span class="text-sm font-semibold">{{ selectedDetailItem.recommended_model || selectedDetailItem.unit?.model || 'Belum dilaporkan' }}</span>
          </div>
          <div class="mb-sm">
            <span class="text-xs text-muted block">Catatan Tambahan Teknisi:</span>
            <p class="text-sm mt-1" style="white-space: pre-line;">{{ selectedDetailItem.technician_notes || '-' }}</p>
          </div>
          <div v-if="normalizeSurveyPhotos(selectedDetailItem).length > 0" class="mb-sm">
            <span class="text-xs text-muted block mb-1">Dokumentasi Foto Lokasi Survey ({{ normalizeSurveyPhotos(selectedDetailItem).length }}):</span>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px;">
              <div
                v-for="(photo, idx) in normalizeSurveyPhotos(selectedDetailItem)"
                :key="idx"
                style="cursor: pointer; border-radius: 6px; overflow: hidden; border: 1px solid var(--color-border); box-shadow: 0 1px 3px rgba(0,0,0,0.1);"
                @click="openZoom(photo)"
                title="Klik untuk melihat foto ukuran penuh"
              >
                <img :src="photo" :alt="`Foto Lokasi ${idx + 1}`" style="width: 100%; height: 130px; object-fit: cover; display: block;" />
                <div style="background: rgba(15, 23, 42, 0.75); color: #fff; font-size: 11px; text-align: center; padding: 4px 6px;">
                  🔍 Perbesar
                </div>
              </div>
            </div>
          </div>
          <div v-else-if="selectedDetailItem.photo_location === 'has_photo' || isLoadingDetail" class="text-xs text-muted p-2 mb-sm" style="background: var(--color-surface-sunken); border-radius: 4px; display: inline-flex; align-items: center; gap: 6px;">
            <span>⏳ Memuat foto survey...</span>
          </div>

          <div v-if="Array.isArray(selectedDetailItem.attachments) && selectedDetailItem.attachments.length > 0" class="mt-2">
            <span class="text-xs text-muted block mb-1">Dokumen / File Pendukung (Selain Gambar) ({{ selectedDetailItem.attachments.length }}):</span>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <div
                v-for="att in selectedDetailItem.attachments"
                :key="att.id"
                style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-surface-sunken);"
              >
                <div style="min-width: 0; flex: 1;">
                  <div class="text-sm font-medium" style="word-break: break-word;">📎 {{ att.file_name }}</div>
                  <div class="text-xs text-muted">{{ formatFileSize(att.file_size) }} &bull; {{ att.mime_type || 'Dokumen' }}</div>
                </div>
                <div style="display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0;">
                  <button
                    type="button"
                    class="btn btn-xs btn-outline"
                    :disabled="previewingAttachmentId === String(att.id)"
                    @click="handlePreviewSurveyAttachment(att)"
                  >
                    {{ previewingAttachmentId === String(att.id) ? 'Memuat...' : '👁 Preview' }}
                  </button>
                  <button type="button" class="btn btn-xs btn-outline" @click="handleDownloadSurveyAttachment(att)">
                    ⬇ Unduh
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn btn-outline" @click="showDetailModal = false">Tutup</button>
        <button v-if="selectedDetailItem && selectedDetailItem.status === 'matched'" class="btn btn-primary" @click="handleNextSurvey(selectedDetailItem)">
          Buat Standalone dari Survey Ini
        </button>
      </template>
    </FormModal>

    <!-- Zoom Photo Lightbox Modal -->
    <Teleport to="body">
      <div
        v-if="zoomPhoto"
        style="position: fixed; inset: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.85); z-index: 999999; display: flex; align-items: center; justify-content: center; padding: 16px; backdrop-filter: blur(2px);"
        @click="zoomPhoto = null"
      >
        <div
          style="position: relative; max-width: 90vw; max-height: 90vh; background: #ffffff; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.6);"
          @click.stop
        >
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;">
            <span style="font-weight: 700; font-size: 13px; color: #0f172a;">🔍 Dokumentasi Foto Survey</span>
            <button
              type="button"
              class="btn btn-xs btn-outline"
              style="padding: 2px 8px; font-weight: bold; font-size: 14px; cursor: pointer;"
              @click="zoomPhoto = null"
            >
              ✕
            </button>
          </div>
          <div style="padding: 12px; display: flex; align-items: center; justify-content: center; overflow: auto; max-height: calc(85vh - 90px); background: #0b0f19;">
            <img
              :src="zoomPhoto"
              alt="Zoom Foto Survey"
              style="max-width: 85vw; max-height: 75vh; object-fit: contain; border-radius: 6px;"
            />
          </div>
          <div style="padding: 10px 16px; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end; background: #f8fafc;">
            <button type="button" class="btn btn-primary btn-sm" @click="zoomPhoto = null">Tutup</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- File Attachment Preview Modal -->
    <Teleport to="body">
      <div
        v-if="previewFile"
        style="position: fixed; inset: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.85); z-index: 999999; display: flex; align-items: center; justify-content: center; padding: 16px; backdrop-filter: blur(2px);"
        @click="closePreviewFile"
      >
        <div
          style="position: relative; width: 90vw; max-width: 960px; height: 85vh; background: #ffffff; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.6);"
          @click.stop
        >
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;">
            <span style="font-weight: 700; font-size: 13px; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">📄 {{ previewFile.fileName }}</span>
            <button
              type="button"
              class="btn btn-xs btn-outline"
              style="padding: 2px 8px; font-weight: bold; font-size: 14px; cursor: pointer;"
              @click="closePreviewFile"
            >
              ✕
            </button>
          </div>
          <div style="flex: 1; background: #0b0f19; display: flex; align-items: center; justify-content: center; overflow: auto;">
            <img
              v-if="previewFile.mimeType.startsWith('image/')"
              :src="previewFile.url"
              :alt="previewFile.fileName"
              style="max-width: 100%; max-height: 100%; object-fit: contain;"
            />
            <iframe
              v-else-if="previewFile.mimeType.includes('pdf') || previewFile.mimeType.startsWith('text/')"
              :src="previewFile.url"
              style="width: 100%; height: 100%; border: none; background: #fff;"
              :title="previewFile.fileName"
            />
            <div v-else style="color: #e2e8f0; text-align: center; padding: 24px;">
              <p style="margin-bottom: 12px;">Format file ({{ previewFile.mimeType }}) tidak dapat dipreview langsung di browser.</p>
              <a :href="previewFile.url" :download="previewFile.fileName" class="btn btn-primary btn-sm">⬇ Unduh File</a>
            </div>
          </div>
          <div style="padding: 10px 16px; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end; gap: 8px; background: #f8fafc;">
            <a :href="previewFile.url" :download="previewFile.fileName" class="btn btn-outline btn-sm">⬇ Unduh</a>
            <button type="button" class="btn btn-primary btn-sm" @click="closePreviewFile">Tutup</button>
          </div>
        </div>
      </div>
    </Teleport>

    <ConfirmDialog :open="showConfirm" title="Delete Survey" :message="`Are you sure you want to delete this survey?`" @close="showConfirm = false" @confirm="handleDelete" />

    <AssignTechnicianModal
      :open="showAssignModal"
      :title="assigningRow?.technician_id ? 'Re-assign Teknisi Survey' : 'Assign Teknisi Survey'"
      :summary-lines="assigningRow ? [
        { label: 'Survey No', value: assigningRow.survey_no },
        { label: 'Customer', value: assigningRow._customer },
      ] : []"
      :technicians="technicians"
      :initial-lead-id="assignInitial.technician_id"
      :initial-member-ids="assignInitial.member_technician_ids"
      :initial-scheduled-date="assignInitial.scheduled_date"
      :show-instructions="false"
      :loading="isAssigning"
      @close="showAssignModal = false"
      @submit="handleAssignSubmit"
    />
  </div>
</template>

<style scoped>
.mt-3 { margin-top: 1rem; }
.responsive-flex { display: flex; gap: 12px; }
.action-buttons { display: inline-flex; align-items: center; gap: 4px; flex-wrap: nowrap; white-space: nowrap; }
.action-btn--sm { width: 30px; height: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
@media (max-width: 640px) {
  .responsive-flex { flex-direction: column; }
}
</style>
