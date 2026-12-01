<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from "vue";

const props = defineProps<{
  modelValue?: string;
  width?: string;
  height?: string;
  allowImageUpload?: boolean;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
}>();

const wrapperRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const imageUploadError = ref("");

let ctx: CanvasRenderingContext2D | null = null;
let isDrawing = false;
let canvasW = 0;
let canvasH = 0;
let lastEmitted = ""; // track what we emitted to avoid echo-clearing

function setup() {
  const wrapper = wrapperRef.value;
  const canvas = canvasRef.value;
  if (!wrapper || !canvas) return;

  const w = wrapper.clientWidth;
  const h = wrapper.clientHeight;
  if (w < 10 || h < 10) return;

  const dpr = window.devicePixelRatio || 1;
  canvasW = w;
  canvasH = h;

  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";

  ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  restoreFromModel();
}

function restoreFromModel() {
  if (!ctx || !canvasRef.value) return;
  ctx.clearRect(0, 0, canvasW, canvasH);
  if (props.modelValue?.startsWith("data:image")) {
    const img = new Image();
    img.onload = () => {
      if (!ctx) return;
      const aspect = (img.width || 1) / (img.height || 1);
      let drawW = canvasW * 0.85;
      let drawH = drawW / aspect;
      if (drawH > canvasH * 0.85) {
        drawH = canvasH * 0.85;
        drawW = drawH * aspect;
      }
      const drawX = (canvasW - drawW) / 2;
      const drawY = (canvasH - drawH) / 2;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    };
    img.src = props.modelValue;
  }
}

function pos(e: MouseEvent | TouchEvent) {
  const canvas = canvasRef.value!;
  const r = canvas.getBoundingClientRect();
  if ("touches" in e) {
    const touch = e.touches.item(0);
    if (!touch) return null;
    return { x: touch.clientX - r.left, y: touch.clientY - r.top };
  }
  return {
    x: (e as MouseEvent).clientX - r.left,
    y: (e as MouseEvent).clientY - r.top,
  };
}

function onDown(e: MouseEvent | TouchEvent) {
  if (props.disabled) return;
  e.preventDefault();
  if (!ctx) {
    setup();
    if (!ctx) return;
  }
  const point = pos(e);
  if (!point) return;
  isDrawing = true;
  const { x, y } = point;
  ctx.beginPath();
  ctx.moveTo(x, y);
}

function onMove(e: MouseEvent | TouchEvent) {
  if (!isDrawing || !ctx) return;
  e.preventDefault();
  const point = pos(e);
  if (!point) return;
  const { x, y } = point;
  ctx.lineTo(x, y);
  ctx.stroke();
}

function getTrimmedDataUrl(): string {
  if (!canvasRef.value || !ctx) return "";
  const canvas = canvasRef.value;
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return "";

  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    let minX = w, minY = h, maxX = 0, maxY = 0;
    let found = false;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const a = data[idx + 3] ?? 0;
        const r = data[idx] ?? 255;
        const g = data[idx + 1] ?? 255;
        const b = data[idx + 2] ?? 255;
        if (a > 30 && (r < 230 || g < 230 || b < 230)) {
          found = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (!found || maxX <= minX || maxY <= minY) return "";

    const pad = Math.round(8 * (window.devicePixelRatio || 1));
    const cropX = Math.max(0, minX - pad);
    const cropY = Math.max(0, minY - pad);
    const cropW = Math.min(w - cropX, (maxX - minX) + pad * 2);
    const cropH = Math.min(h - cropY, (maxY - minY) + pad * 2);

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    const cropCtx = cropCanvas.getContext("2d");
    if (!cropCtx) return canvas.toDataURL("image/png");

    cropCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    return cropCanvas.toDataURL("image/png");
  } catch {
    return canvas.toDataURL("image/png");
  }
}

function onUp() {
  if (!isDrawing) return;
  isDrawing = false;
  if (canvasRef.value && ctx) {
    const trimmed = getTrimmedDataUrl();
    if (trimmed) {
      lastEmitted = trimmed;
      emit("update:modelValue", lastEmitted);
    }
  }
}

function clear() {
  if (props.disabled) return;
  if (!ctx || !canvasRef.value) return;
  ctx.clearRect(0, 0, canvasW, canvasH);
  lastEmitted = "";
  imageUploadError.value = "";
  emit("update:modelValue", "");
}

function handleImageUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  imageUploadError.value = "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    imageUploadError.value = "Pilih file gambar PNG, JPG, atau WEBP.";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    imageUploadError.value = "Ukuran gambar maksimal 5 MB.";
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => {
    imageUploadError.value = "Gambar tidak dapat dibaca.";
  };
  reader.onload = () => {
    const image = new Image();
    image.onerror = () => {
      imageUploadError.value = "File gambar tidak valid.";
    };
    image.onload = () => {
      if (!ctx) setup();
      if (!ctx) {
        imageUploadError.value = "Area tanda tangan belum siap.";
        return;
      }

      ctx.clearRect(0, 0, canvasW, canvasH);
      const aspect = (image.width || 1) / (image.height || 1);
      let drawWidth = canvasW * 0.85;
      let drawHeight = drawWidth / aspect;
      if (drawHeight > canvasH * 0.85) {
        drawHeight = canvasH * 0.85;
        drawWidth = drawHeight * aspect;
      }
      ctx.drawImage(
        image,
        (canvasW - drawWidth) / 2,
        (canvasH - drawHeight) / 2,
        drawWidth,
        drawHeight,
      );

      const uploadedSignature = getTrimmedDataUrl();
      if (!uploadedSignature) {
        imageUploadError.value = "Gambar tidak berisi tanda tangan yang terlihat.";
        return;
      }
      lastEmitted = uploadedSignature;
      emit("update:modelValue", uploadedSignature);
    };
    image.src = String(reader.result || "");
  };
  reader.readAsDataURL(file);
}

// When parent resets the form (modelValue becomes '' or new value), sync canvas
watch(
  () => props.modelValue,
  (newVal) => {
    if (newVal === lastEmitted) return; // we emitted this ourselves, ignore
    if (!newVal || newVal === "") {
      // form was reset — clear canvas
      if (ctx) ctx.clearRect(0, 0, canvasW, canvasH);
    } else if (newVal.startsWith("data:image")) {
      // editing existing record — restore image
      restoreFromModel();
    }
  },
);

let ro: ResizeObserver | null = null;
let tries = 0;

function trySetup() {
  if (ctx) return;
  setup();
  if (!ctx && tries < 10) {
    tries++;
    setTimeout(trySetup, 100);
  }
}

onMounted(() => {
  ro = new ResizeObserver(trySetup);
  if (wrapperRef.value) ro.observe(wrapperRef.value);
  trySetup();
});

onUnmounted(() => ro?.disconnect());
</script>

<template>
  <div class="sig-field">
    <div
      ref="wrapperRef"
      class="sig-wrap"
      :class="{ 'sig-wrap--disabled': props.disabled }"
      :style="{ height: props.height || '160px', width: props.width || '100%' }"
    >
      <canvas
        ref="canvasRef"
        class="sig-canvas"
        @mousedown="onDown"
        @mousemove="onMove"
        @mouseup="onUp"
        @mouseleave="onUp"
        @touchstart="onDown"
        @touchmove="onMove"
        @touchend="onUp"
      />
      <button
        type="button"
        class="sig-clear"
        :disabled="props.disabled"
        @click.prevent="clear"
      >
        Clear
      </button>
    </div>
    <div v-if="props.allowImageUpload" class="sig-upload-row">
      <label class="sig-upload-button" :class="{ 'sig-upload-button--disabled': props.disabled }">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        Upload gambar tanda tangan
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          :disabled="props.disabled"
          @change="handleImageUpload"
        />
      </label>
      <span class="sig-upload-hint">PNG, JPG, atau WEBP · Maks. 5 MB</span>
    </div>
    <p v-if="imageUploadError" class="sig-upload-error" role="alert">
      {{ imageUploadError }}
    </p>
  </div>
</template>

<style scoped>
.sig-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sig-wrap {
  position: relative;
  background: #fff;
  border: 1.5px solid var(--color-border, #d1d5db);
  border-radius: 8px;
  overflow: hidden;
  display: block;
}
.sig-wrap--disabled {
  pointer-events: none;
  opacity: 0.85;
}

.sig-canvas {
  display: block;
  cursor: crosshair;
  touch-action: none;
}

.sig-clear {
  position: absolute;
  top: 6px;
  right: 8px;
  padding: 2px 10px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid #d1d5db;
  border-radius: 20px;
  cursor: pointer;
  color: #6b7280;
  line-height: 1.6;
}

.sig-clear:hover {
  border-color: #ef4444;
  color: #ef4444;
}
.sig-clear:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
.sig-upload-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sig-upload-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  color: var(--color-primary, #2563eb);
  border: 1px solid var(--color-border, #d1d5db);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.sig-upload-button:hover {
  background: var(--color-background-soft, #f8fafc);
}
.sig-upload-button input {
  display: none;
}
.sig-upload-button--disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.sig-upload-hint,
.sig-upload-error {
  margin: 0;
  color: var(--color-text-muted, #64748b);
  font-size: 11px;
}
.sig-upload-error {
  color: var(--color-danger, #b91c1c);
}
.sig-disabled { pointer-events: none; opacity: 0.85; }
</style>
