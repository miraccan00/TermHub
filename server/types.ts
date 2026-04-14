export interface User {
  id: number;
  username: string;
  password_hash: string;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

export interface UserSession {
  id: number;
  username: string;
  mustChangePassword: boolean;
}

export interface Connection {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  auth_type: 'password' | 'key';
  encrypted_credential: string | null;
  encrypted_passphrase: string | null;
  folder_id: number | null;
  user_id: number;
  tags: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ConnectionView {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string;
  auth_type: 'password' | 'key';
  folder_id: number | null;
  tags: string[];
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ConnectionDetail extends ConnectionView {
  credential: string | null;
  passphrase: string | null;
}

export interface ConnectionInput {
  name: string;
  host: string;
  port?: number;
  username: string;
  authType?: 'password' | 'key';
  credential?: string;
  passphrase?: string;
  folderId?: number | null;
  tags?: string[];
  notes?: string;
}

export interface Folder {
  id: number;
  name: string;
  parent_id: number | null;
  user_id: number;
  created_at: string;
}

export interface CsvConnectionRow {
  name: string;
  host: string;
  port: string;
  username: string;
  auth_type: string;
  credential: string;
  passphrase: string;
  folder: string;
  tags: string;
  notes: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

declare module 'express-session' {
  interface SessionData {
    userId: number;
    username: string;
  }
}
