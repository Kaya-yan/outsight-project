import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export type TableName = keyof Database["public"]["Tables"];
export type TableRow<T extends TableName> = Database["public"]["Tables"][T]["Row"];
export type TableInsert<T extends TableName> = Database["public"]["Tables"][T]["Insert"];
export type TableUpdate<T extends TableName> = Database["public"]["Tables"][T]["Update"];

type Client = SupabaseClient<Database>;

export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export function normalizePagination(params?: PaginationParams) {
  const page = params?.page ?? 1;
  const pageSize = params?.pageSize ?? 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { from, to, page, pageSize };
}

export type QueryResult<T> = {
  data: T | null;
  error: unknown;
};

/**
 * Paginated fetch — bypasses PostgREST max-rows (default 1000).
 * Takes a factory that returns a fresh Supabase query builder each call.
 * 共享实现（此前 analytics/dashboard/export/completion-stats 各有一份拷贝）。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAllPages<T>(factory: () => any): Promise<T[]> {
  const PAGE = 1000;
  let offset = 0;
  const all: T[] = [];
  while (true) {
    const { data, error } = await factory().range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message ?? String(error));
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

/**
 * Typed insert helper. Works around Supabase JS client PostgrestFilterBuilder
 * type inference edge case where Insert generic resolves to never[].
 */
export function typedInsert<T extends keyof Database["public"]["Tables"]>(
  client: Client,
  table: T,
  input: Database["public"]["Tables"][T]["Insert"] | Array<Database["public"]["Tables"][T]["Insert"]>,
) {
  return client.from(table).insert(input as never);
}

/**
 * Typed update helper. Same workaround as typedInsert.
 */
export function typedUpdate<T extends keyof Database["public"]["Tables"]>(
  client: Client,
  table: T,
  input: Database["public"]["Tables"][T]["Update"],
) {
  return client.from(table).update(input as never);
}

export type { Client };
