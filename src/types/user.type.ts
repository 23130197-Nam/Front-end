export interface User {
  id_user: number;
  role_id: number;
  username: string;
  full_name: string;
  phone_number?: string;
  avatar_url?: string;
  status?: string;
  created_at?: string;
}

export interface AuthPayload {
  action: 'LOGIN' | 'REGISTER' | 'RE_LOGIN' | 'LOGOUT';
  data: {
    username?: string;
    password?: string;
    full_name?: string;
    phone_number?: string;
    re_login_code?: string;
  };
}

export type AuthResponse =
  | { status: 'success'; event: string; data: { RE_LOGIN_CODE: string } }
  | { status: 'error'; event: string; mes: string };

export type RegisterResponse =
  | { status: 'success'; event: string; data: string }
  | { status: 'error'; event: string; mes: string };
