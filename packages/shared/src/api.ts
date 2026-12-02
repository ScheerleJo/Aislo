import type { HouseholdRole } from "./household.js";

/** Antwortformen der REST-API, von Server und App gemeinsam genutzt. */

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
}

export interface HouseholdMemberDto {
  userId: string;
  displayName: string;
  role: HouseholdRole;
  joinedAt: string;
}

export interface HouseholdDto {
  id: string;
  name: string;
  /** Nur für Mitglieder sichtbar, formatiert als "ABCD-EFGH". */
  inviteCode: string;
  role: HouseholdRole;
  members: HouseholdMemberDto[];
}

export interface MeResponse {
  user: UserDto;
  household: HouseholdDto | null;
}

export interface AuthResponse extends MeResponse {
  /**
   * Session-Token für Clients ohne Cookies (spätere native Apps).
   * Der Browser nutzt das httpOnly-Cookie und ignoriert das Feld.
   */
  token: string;
}

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
  };
}

export type ApiErrorCode =
  | "validation_failed"
  | "unauthorized"
  | "invalid_credentials"
  | "email_taken"
  | "registration_disabled"
  | "already_in_household"
  | "no_household"
  | "invalid_invite_code"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "fetch_failed"
  | "no_recipe"
  | "internal_error";
