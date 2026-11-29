import { api, type ApiResponse } from "./api";

export interface LoginRequest {
  username: string;
  password: string;
  remember_me?: boolean;
}
export interface LoginResponse {
  token: string;
}

export interface MeResponse {
  id: string;
  name: string;
  username: string;
  role: string;
  permissions: string[];
}

export const authService = {
  login(credentials: LoginRequest) {
    return api.post<ApiResponse<LoginResponse>>("/auth/login", credentials);
  },
  me() {
    // Never serve a cached session snapshot: permissions/role can change at any
    // moment (e.g. admin toggles a `view` permission), and the sidebar must
    // reflect that instantly. useCache=false skips the GET cache.
    return api.get<ApiResponse<MeResponse>>("/auth/me", true, false);
  },
};
