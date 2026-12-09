// Declares shared TypeScript interfaces and union types matching the Express and MySQL backend API contract.

/** System role identifiers stored in the `roles` table. */
export type RoleName = 'superadmin' | 'noc_admin' | 'security' | 'client' | 'badgeowner';

/** Allowed badge lifetimes in the `badgeowners` table. */
export type BadgeType = 'permanent' | 'temporary';

/** Lifecycle statuses for a physical datacenter access badge. */
export type BadgeStatus = 'active' | 'suspended' | 'revoked' | 'expired';

/** Permission capability granted to a role. */
export interface AccessLevel {
  id: number;
  code: string;
  description: string;
}

/** Role definition along with its mapped access capabilities from `GET /roles`. */
export interface RoleInfo {
  id: number;
  name: RoleName;
  access_levels?: AccessLevel[];
}

/** Datacenter company tenant that owns serverrooms and employs badgeowners. */
export interface Company {
  id: number;
  name: string;
  contact_email: string | null;
  created_at?: string;
}

/** Physical datacenter facility. */
export interface Datacenter {
  id: number;
  name: string;
  street: string;
  house_number: string;
  postal_code: string;
  city: string;
  country: string;
}

/** Hall inside a datacenter facility. */
export interface Hall {
  id: number;
  name: string;
  datacenter_id: number;
  datacenter_name?: string;
  datacenter_location?: string;
}

/** Customer-assigned serverroom located inside a datacenter hall. */
export interface Serverroom {
  id: number;
  name: string;
  company_id: number;
  hall_id: number;
  company_name?: string;
  hall_name?: string;
  datacenter_id?: number;
  datacenter_name?: string;
}

/** Badge details attached to `/auth/me` or `/profile` when the user is a badgeowner. */
export interface AuthBadgeSummary {
  id: number;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  valid_from: string;
  valid_until: string;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  serverrooms?: Serverroom[];
}

/** Authenticated user payload returned by `/auth/login` and `/auth/me`. */
export interface AuthUser {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role: RoleName;
  company_id: number | null;
  company_name: string | null;
  is_active?: boolean | number;
  badge?: AuthBadgeSummary | null;
}

/** Response returned on successful `POST /auth/login`. */
export interface LoginResponse {
  token: string;
  user: AuthUser;
}

/** Combined user + physical badge record with assigned serverrooms. */
export interface Badgeowner {
  id: number;
  user_id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  company_id: number;
  company_name?: string;
  is_active: boolean | number;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  valid_from: string;
  valid_until: string;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  created_by_user_id?: number | null;
  created_at?: string;
  updated_at?: string;
  serverroom_ids: number[];
  serverrooms?: Serverroom[];
}

/** Audit entry recorded whenever a badge is scanned at a serverroom door. */
export interface AccessLog {
  id: number;
  badgeowner_id: number | null;
  badge_code_scanned: string;
  serverroom_id: number;
  granted: boolean | number;
  reason: string;
  scanned_at: string;
  badgeowner_first_name?: string | null;
  badgeowner_last_name?: string | null;
  badgeowner_email?: string | null;
  serverroom_name?: string;
  hall_name?: string;
  datacenter_name?: string;
  company_name?: string | null;
}

/** User account record managed by `superadmin` or `noc_admin` via `/users`. */
export interface UserAccount {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role_id: number;
  role: RoleName;
  company_id: number | null;
  company_name?: string | null;
  is_active: boolean | number;
  created_at?: string;
  updated_at?: string;
}
