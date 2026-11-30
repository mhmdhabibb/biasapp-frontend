<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { useIsSuperadmin } from '@/composables/useHardDelete'
import { useToast } from '@/composables/useToast'
import { prefetchRoute, prefetchRouteChunk } from '@/router'
import { canView, routeNamesByMenuOrder } from '@/router/permission-map'
import { homeRouteNameByRole, normalizeRole } from '@/router/role-access'
import { api } from '@/services/api'
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const { login, currentUser, loginError } = useAuth()
const isSuperadmin = useIsSuperadmin()
const { success: toastSuccess } = useToast()

const username = ref('')
const password = ref('')
const showPassword = ref(false)
const rememberMe = ref(false)

onMounted(() => {
  const rememberedUser = localStorage.getItem('remembered_username')
  if (rememberedUser) {
    username.value = rememberedUser
    rememberMe.value = true
  }
  // Pre-warm dashboard chunks while the user types credentials so post-login
  // navigation mounts the dashboard without waiting on a chunk round-trip.
  const warmDashboards = () => {
    prefetchRouteChunk('/customer-service/dashboard')
    prefetchRouteChunk('/superadmin/dashboard')
    prefetchRouteChunk('/accounting/dashboard')
    prefetchRouteChunk('/technician/dashboard')
  }
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    ;(window as any).requestIdleCallback(warmDashboards, { timeout: 1500 })
  } else {
    setTimeout(warmDashboards, 300)
  }
})

async function handleSubmit() {
  if (rememberMe.value) {
    localStorage.setItem('remembered_username', username.value)
  } else {
    localStorage.removeItem('remembered_username')
  }

  const success = await login({
    username: username.value,
    password: password.value,
    remember_me: rememberMe.value,
  })
  if (success) {
    toastSuccess('Login successful')
    let target: any = '/'
    if (isSuperadmin.value) {
      target = { name: 'superadminDashboard' }
      // Start fetching Superadmin stats immediately in parallel with route transition
      void api.get('/dashboard/superadmin', false, true).catch(() => {})
    } else {
      const role = normalizeRole(currentUser.value?.role)
      const perms = currentUser.value?.permissions || []
      const home = homeRouteNameByRole[role]
      if (home && canView(home, perms, role)) {
        target = { name: home }
      } else {
        const fallback = routeNamesByMenuOrder.find((name) => canView(name, perms, role))
        if (fallback) target = { name: fallback }
      }
      const resolved = router.resolve(target)
      if (resolved?.path) prefetchRoute(resolved.path)
    }
    try {
      await router.push(target)
    } catch {
      window.location.href = typeof target === 'string' ? target : router.resolve(target).href
    }
  }
}
</script>

<template>
  <div class="login-page">
    <!-- Left panel — illustration -->
    <div class="login-left" aria-hidden="true">
      <div class="login-left-content">
        <img
          class="left-illustration"
          src="@/assets/login-illustration.jpg"
          alt=""
        >
        <h2 class="left-heading">Manage Your Business More Efficiently</h2>
        <p class="left-subtext">
          One platform for all your company's administration and data management needs.
        </p>
      </div>
    </div>

    <!-- Right panel — form -->
    <div class="login-right">
      <div class="login-form-wrapper">
        <div class="login-header">
          <img class="login-logo" src="@/assets/bias-tracker-logo.png" alt="BIAS Tracker" decoding="sync" fetchpriority="high">
          <h1 class="login-title">Welcome!</h1>
          <p class="login-subtitle">Sign in to your account to continue</p>
        </div>

        <form class="login-form" @submit.prevent="handleSubmit">
          <div v-if="loginError" class="login-error" role="alert">
            {{ loginError }}
          </div>

          <div class="form-group">
            <label for="login-username" class="form-label">Username</label>
            <div class="input-wrapper">
              <svg class="input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/>
                <circle cx="12" cy="7" r="4"/>
              </svg>
              <input
                id="login-username"
                v-model="username"
                type="text"
                class="form-input has-icon"
                placeholder="Enter username"
                autocomplete="username"
                autofocus
              >
            </div>
          </div>

          <div class="form-group">
            <label for="login-password" class="form-label">Password</label>
            <div class="input-wrapper">
              <svg class="input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                <path d="M7 11V7a5 5 0 0110 0v4"/>
              </svg>
              <input
                id="login-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                class="form-input has-icon"
                placeholder="Enter password"
                autocomplete="current-password"
              >
              <button
                type="button"
                class="password-toggle"
                :aria-label="showPassword ? 'Hide password' : 'Show password'"
                @click="showPassword = !showPassword"
              >
                <svg v-if="!showPassword" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
                <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/>
                  <line x1="1" y1="1" x2="23" y2="23"/>
                </svg>
              </button>
            </div>
          </div>

          <label class="remember-me">
            <input v-model="rememberMe" type="checkbox">
            <span>Remember me</span>
          </label>

          <button type="submit" class="login-submit">
            Login
          </button>
        </form>

      </div>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
}

/* ── Left panel ── */
.login-left {
  flex: 1 1 50%;
  background: var(--color-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-3xl) var(--space-2xl);
  position: relative;
  overflow: hidden;
}

.login-left::before {
  content: '';
  position: absolute;
  top: -120px;
  right: -120px;
  width: 360px;
  height: 360px;
  border-radius: 50%;
  background: rgba(184, 250, 78, 0.12);
  pointer-events: none;
}

.login-left::after {
  content: '';
  position: absolute;
  bottom: -80px;
  left: -80px;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: rgba(180, 166, 255, 0.1);
  pointer-events: none;
}

.login-left-content {
  position: relative;
  z-index: 1;
  max-width: 440px;
  text-align: center;
}

.left-illustration {
  width: 100%;
  max-width: 380px;
  height: auto;
  margin: 0 auto var(--space-xl);
  border-radius: var(--radius-lg);
}

.left-heading {
  font-size: var(--font-size-2xl);
  font-weight: var(--font-weight-bold);
  color: #fff;
  line-height: 1.3;
  margin-bottom: var(--space-md);
}

.left-subtext {
  font-size: var(--font-size-md);
  color: rgba(255, 255, 255, 0.72);
  line-height: 1.6;
}

/* ── Right panel ── */
.login-right {
  flex: 1 1 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-2xl) var(--space-xl);
  background: var(--color-surface);
}

.login-form-wrapper {
  width: 100%;
  max-width: 400px;
}

.login-header {
  text-align: center;
  margin-bottom: var(--space-xl);
}

.login-logo {
  width: auto;
  height: 64px;
  max-width: 190px;
  object-fit: contain;
  margin: 0 auto var(--space-base);
}

.login-title {
  font-size: var(--font-size-2xl);
  font-weight: var(--font-weight-bold);
  color: var(--color-text);
  margin-bottom: var(--space-xs);
}

.login-subtitle {
  font-size: var(--font-size-sm);
  color: var(--color-text-secondary);
}

/* ── Form ── */
.login-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-base);
}

.login-error {
  padding: var(--space-md);
  background: var(--color-danger-surface);
  color: var(--color-danger);
  border-radius: var(--radius-base);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.remember-me {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.remember-me input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--color-primary);
}

.form-label {
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
  color: var(--color-text);
}

.input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.input-icon {
  position: absolute;
  left: 14px;
  color: var(--color-text-muted);
  pointer-events: none;
  flex-shrink: 0;
}

.form-input.has-icon {
  padding-left: 42px;
  padding-right: 44px;
}

.form-input {
  width: 100%;
  height: 48px;
  padding: 0 var(--space-base);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-base);
  font-size: var(--font-size-base);
  color: var(--color-text);
  background: var(--color-surface);
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.form-input::placeholder {
  color: var(--color-text-muted);
}

.form-input:focus {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-surface);
}

.password-toggle {
  position: absolute;
  right: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  transition: color var(--transition-fast);
}

.password-toggle:hover {
  color: var(--color-text);
}

.login-submit {
  width: 100%;
  height: 48px;
  margin-top: var(--space-sm);
  border: none;
  border-radius: var(--radius-base);
  background: var(--color-primary);
  color: #fff;
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-semibold);
  cursor: pointer;
  transition: background var(--transition-fast), transform var(--transition-fast);
}

.login-submit:hover {
  background: var(--color-primary-dark);
}

.login-submit:active {
  transform: scale(0.985);
}

.login-hint {
  margin-top: var(--space-lg);
  text-align: center;
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
}

/* ── Responsive ── */
@media (max-width: 900px) {
  .login-page {
    flex-direction: column;
  }

  .login-left {
    display: none;
  }

  .login-right {
    flex: 1;
    padding: var(--space-xl) var(--space-base);
  }
}
</style>
