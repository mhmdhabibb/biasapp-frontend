import { ApiError } from "@/services/api";
import { authService, type LoginRequest } from "@/services/auth.service";
import { invalidateCache } from "@/utils/requestCache";
import { computed, ref } from "vue";

interface AuthUser {
  id?: number;
  name: string;
  username: string;
  role: string;
  permissions: string[];
}

const rememberSession = ref(
  localStorage.getItem("bias_remember_me") === "true" ||
    Boolean(localStorage.getItem("bias_token")),
);

function preferredStorage() {
  return rememberSession.value ? localStorage : sessionStorage;
}

function getStoredAuth(key: string) {
  const preferred = preferredStorage();
  const fallback = rememberSession.value ? sessionStorage : localStorage;
  return preferred.getItem(key) ?? fallback.getItem(key);
}

function clearStoredAuth() {
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem("bias_token");
    storage.removeItem("bias_user");
    storage.removeItem("bias_permissions");
  }
}

const token = ref(getStoredAuth("bias_token"));
const currentUser = ref<AuthUser | null>(readUser());
const isLoading = ref(false);
const error = ref("");

// O(1) normalized permission lookup set — avoids repeated .some() + .toLowerCase()
// scans across every sidebar item, route guard, and table action cell.
const permissionSet = computed(() => {
  const set = new Set<string>();
  const list = currentUser.value?.permissions || [];
  for (const p of list) {
    if (p) set.add(String(p).toLowerCase());
  }
  return set;
});

function readUser(): AuthUser | null {
  const value = getStoredAuth("bias_user");
  if (!value) return null;
  const user = JSON.parse(value) as AuthUser;
  // Fallback if permissions isn't in session storage yet
  if (!user.permissions) {
    const perms = getStoredAuth("bias_permissions");
    user.permissions = perms ? JSON.parse(perms) : [];
  }
  return user;
}

function decodeUser(jwt: string): AuthUser {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1] || "")) as {
      user_id?: any;
      username?: string;
      role?: string;
    };
    const role = payload.role === "superadmin" ? "admin" : payload.role || "";
    return {
      id: payload.user_id,
      name: payload.username || "User",
      username: payload.username || "",
      role,
      permissions: [], // Permissions will be set after login
    };
  } catch {
    return {
      id: undefined,
      name: "User",
      username: "",
      role: "",
      permissions: [],
    };
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("bias:auth-expired", () => {
    token.value = null;
    currentUser.value = null;
    rememberSession.value = false;
    clearStoredAuth();
    invalidateCache();
    window.dispatchEvent(new CustomEvent("bias:auth-logout"));
    if (window.location.pathname !== "/login" && !window.location.pathname.startsWith("/verify-payment")) {
      window.location.href = "/login";
    }
  });
}

export function useAuthStore() {
  async function login(credentials: LoginRequest): Promise<boolean> {
    error.value = "";
    if (!credentials.username.trim() || !credentials.password.trim()) {
      error.value = "Username and password are required";
      return false;
    }

    isLoading.value = true;
    try {
      const response = await authService.login(credentials);
      token.value = response.data.token;
      currentUser.value = decodeUser(token.value);
      // Backend now sends permissions in the login response
      const perms = (response.data as any).permissions || [];
      currentUser.value.permissions = perms;

      rememberSession.value = Boolean(credentials.remember_me);
      clearStoredAuth();
      if (rememberSession.value) {
        localStorage.setItem("bias_remember_me", "true");
      } else {
        localStorage.removeItem("bias_remember_me");
      }
      const storage = preferredStorage();
      storage.setItem("bias_token", token.value);
      storage.setItem("bias_user", JSON.stringify(currentUser.value));
      storage.setItem("bias_permissions", JSON.stringify(perms));
      return true;
    } catch (reason) {
      error.value =
        reason instanceof ApiError
          ? reason.message
          : "Cannot connect to the server";
      return false;
    } finally {
      isLoading.value = false;
    }
  }

  function logout() {
    token.value = null;
    currentUser.value = null;
    rememberSession.value = false;
    localStorage.removeItem("bias_remember_me");
    clearStoredAuth();
    invalidateCache();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("bias:auth-logout"));
    }
  }

  async function refreshPermissions(): Promise<void> {
    if (!token.value) return;
    try {
      // Drop any cached /auth/me snapshot so we always read live permissions
      // (e.g. right after an admin toggles a role's `view` permission).
      invalidateCache("auth/me");
      const response = await authService.me();
      const me = ((response as any)?.data ?? response) as any;
      if (!me || typeof me !== "object") return;

      const role = me.role === "superadmin" ? "admin" : (me.role || "");
      const perms: string[] = Array.isArray(me.permissions) ? me.permissions : [];

      currentUser.value = {
        id: me.id ?? currentUser.value?.id,
        name: me.name || currentUser.value?.name || "User",
        username: me.username || currentUser.value?.username || "",
        role,
        permissions: perms,
      };

      const storage = preferredStorage();
      storage.setItem("bias_user", JSON.stringify(currentUser.value));
      storage.setItem("bias_permissions", JSON.stringify(perms));
    } catch (reason) {
      console.warn("Failed to refresh permissions:", reason);
    }
  }

  function hasPermission(permissionName: string): boolean {
    if (!currentUser.value) return false;
    // Superadmin has all permissions
    if (currentUser.value.role === "admin" || currentUser.value.role === "superadmin") return true;

    const roleLower = String(currentUser.value.role || "").trim().toLowerCase();
    const isAdminSales =
      roleLower === "admin sales" ||
      roleLower === "admin_sales" ||
      roleLower === "adminsales" ||
      roleLower === "sales admin" ||
      roleLower === "sales_admin";

    // Case-insensitive: nama permission di DB bisa tertulis beda kapital
    // (tampilan RolesPage selalu huruf besar).
    const want = String(permissionName || "").toLowerCase();

    // Admin sales selalu diberikan akses hapus data
    if (isAdminSales && want.endsWith(":delete")) {
      return true;
    }

    return permissionSet.value.has(want);
  }

  return {
    token: computed(() => token.value),
    isAuthenticated: computed(() => Boolean(token.value)),
    currentUser: computed(() => currentUser.value),
    isLoading: computed(() => isLoading.value),
    error: computed(() => error.value),
    login,
    logout,
    hasPermission,
    refreshPermissions,
  };
}
