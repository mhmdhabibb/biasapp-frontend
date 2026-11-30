<script setup lang="ts">
import { onMounted, onUnmounted, ref, nextTick } from 'vue'

const props = withDefaults(defineProps<{
  title: string
  open: boolean
  maxWidth?: string
  minHeight?: string
  submitLabel?: string
  loading?: boolean
}>(), {
  maxWidth: '520px',
  submitLabel: 'Save',
  loading: false,
})
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit'): void
}>()

const modalRef = ref<HTMLElement | null>(null)

function requestClose() {
  if (props.loading) return
  emit('close')
}

function handleKeydown(ev: KeyboardEvent) {
  if (ev.key === 'Escape') {
    requestClose()
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown)
})
onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-overlay" @mousedown.self="requestClose">
        <div
          ref="modalRef"
          class="modal-content"
          role="dialog"
          :aria-label="title"
          aria-modal="true"
          :style="{ maxWidth: props.maxWidth, minHeight: props.minHeight }"
        >
          <div class="modal-header">
            <h3 class="modal-title">{{ title }}</h3>
            <button
              class="modal-close"
              aria-label="Tutup"
              :disabled="props.loading"
              @click="requestClose"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>

          <div class="modal-body">
            <slot />
          </div>

          <div class="modal-footer">
            <slot name="footer">
              <button class="btn btn-outline" :disabled="props.loading" @click="requestClose">Cancel</button>
              <button class="btn btn-accent" :disabled="props.loading" @click="emit('submit')">
                <span v-if="props.loading">Menyimpan...</span>
                <span v-else>{{ props.submitLabel || 'Save' }}</span>
              </button>
            </slot>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(3px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 200;
  padding: 20px 16px;
  overflow-y: auto;
}

.modal-content {
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.08);
  width: 100%;
  max-width: 100%;
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  margin: auto;
  position: relative;
  transition: all var(--transition-base);
}

@media (max-width: 640px) {
  .modal-overlay {
    padding: 10px;
    align-items: flex-end;
  }
  .modal-content {
    max-height: 94vh;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
  }
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-lg) var(--space-lg) var(--space-md);
  flex-shrink: 0;
}

.modal-title {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  color: var(--color-text);
}

.modal-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  transition: background var(--transition-fast), color var(--transition-fast);
}
.modal-close:hover {
  background: var(--color-surface-sunken);
  color: var(--color-text);
}

.modal-body {
  padding: var(--space-md) var(--space-lg);
  padding-bottom: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-base);
  flex: 1;
  overflow-y: auto;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
  border-bottom-left-radius: var(--radius-lg);
  border-bottom-right-radius: var(--radius-lg);
  flex-shrink: 0;
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity var(--transition-base);
}
.modal-enter-active .modal-content,
.modal-leave-active .modal-content {
  transition: transform var(--transition-base);
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .modal-content {
  transform: scale(0.96) translateY(8px);
}
.modal-leave-to .modal-content {
  transform: scale(0.96) translateY(8px);
}
</style>
