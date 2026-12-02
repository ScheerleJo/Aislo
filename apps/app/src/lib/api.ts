import type {
  AddItemResponse,
  ApiErrorBody,
  ApiErrorCode,
  AuthResponse,
  HouseholdDto,
  ListItemDto,
  ListResponse,
  MeResponse,
  ProductDto,
  UpdateItemRequest,
  AddRecipeToListRequest,
  AddRecipeToListResponse,
  CreateRecipeRequest,
  RecipeDto,
  RecipePreviewDto,
  RecipeSummaryDto,
  OcrResultDto,
  StoreDto,
  StoreLayoutDto,
  StoreCategory,
  TripDto,
  ChainId,
} from "@aislo/shared";

/**
 * Im Produktivbetrieb liefert derselbe Server App und API aus, daher
 * reicht ein relativer Pfad. In der Entwicklung (Expo-Dev-Server auf
 * Port 8081) zeigt EXPO_PUBLIC_API_URL auf den API-Server.
 */
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? "";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | "network_error",
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  try {
    res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      credentials: "include",
      // Bei FormData setzt der Browser den Content-Type samt Boundary selbst.
      headers: body === undefined || isForm ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network_error", "Keine Verbindung zum Server.");
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "internal_error",
      err?.message ?? `Fehler ${res.status}`,
      err?.fields,
    );
  }
  return data as T;
}

export const api = {
  me: () => request<MeResponse>("GET", "/me"),
  register: (input: { email: string; password: string; displayName: string }) =>
    request<AuthResponse>("POST", "/auth/register", input),
  login: (input: { email: string; password: string }) =>
    request<AuthResponse>("POST", "/auth/login", input),
  logout: () => request<void>("POST", "/auth/logout"),
  createHousehold: (name: string) => request<HouseholdDto>("POST", "/households", { name }),
  joinHousehold: (inviteCode: string) =>
    request<HouseholdDto>("POST", "/households/join", { inviteCode }),
  regenerateInviteCode: () => request<HouseholdDto>("POST", "/households/current/invite-code"),
  list: () => request<ListResponse>("GET", "/list"),
  products: () => request<ProductDto[]>("GET", "/products"),
  addItem: (input: { id: string; text: string }) =>
    request<AddItemResponse>("POST", "/list/items", input),
  updateItem: (id: string, update: UpdateItemRequest) =>
    request<ListItemDto>("PATCH", `/list/items/${id}`, update),
  deleteItem: (id: string) => request<void>("DELETE", `/list/items/${id}`),
  clearChecked: () => request<{ removed: number }>("POST", "/list/clear-checked"),
  previewRecipe: (url: string) => request<RecipePreviewDto>("POST", "/recipes/preview", { url }),
  recipes: (q?: string) =>
    request<RecipeSummaryDto[]>("GET", `/recipes${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  recipe: (id: string) => request<RecipeDto>("GET", `/recipes/${id}`),
  createRecipe: (input: CreateRecipeRequest) =>
    request<{ recipe: RecipeDto; list: AddRecipeToListResponse | null }>("POST", "/recipes", input),
  updateRecipe: (id: string, update: { title?: string; tags?: string[]; saved?: boolean }) =>
    request<RecipeDto>("PATCH", `/recipes/${id}`, update),
  deleteRecipe: (id: string) => request<void>("DELETE", `/recipes/${id}`),
  addRecipeToList: (id: string, input: AddRecipeToListRequest) =>
    request<AddRecipeToListResponse>("POST", `/recipes/${id}/add-to-list`, input),
  removeRecipeFromList: (id: string) => request<{ removed: number }>("POST", `/recipes/${id}/remove-from-list`),
  uploadImage: (form: FormData) => request<OcrResultDto>("POST", "/uploads", form),
  addItems: (texts: string[]) => request<{ added: number; merged: number }>("POST", "/list/items/bulk", { texts }),
  stores: () => request<StoreDto[]>("GET", "/stores"),
  createStore: (input: { name: string; chain: ChainId; copyFrom?: string }) =>
    request<StoreDto>("POST", "/stores", input),
  updateStore: (id: string, update: { name?: string; categories?: StoreCategory[] }) =>
    request<StoreDto>("PATCH", `/stores/${id}`, update),
  deleteStore: (id: string) => request<void>("DELETE", `/stores/${id}`),
  storeLayout: (id: string) => request<StoreLayoutDto>("GET", `/stores/${id}/layout`),
  startTrip: (input: { id: string; storeId: string; startedAt: string }) => request<TripDto>("POST", "/trips", input),
  finishTrip: (id: string, finishedAt: string) =>
    request<{ trip: TripDto; learned: number }>("POST", `/trips/${id}/finish`, { finishedAt }),
};

/** Bilder vom eigenen Server ("/api/uploads/…") brauchen in der Entwicklung die API-Adresse davor. */
export function assetUrl(url: string | null): string | null {
  if (!url) return null;
  return url.startsWith("/") ? `${BASE_URL}${url}` : url;
}

/** WebSocket-Adresse passend zur API (wss:// hinter HTTPS). */
export function websocketUrl(): string {
  const base =
    BASE_URL || (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  return `${base.replace(/^http/, "ws")}/api/ws`;
}
