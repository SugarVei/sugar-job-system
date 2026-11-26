import { supabaseAnonKey, supabaseUrl } from './supabase';

export type LoginProvider = 'google' | 'apple';

export async function getLoginProviders(signal?: AbortSignal): Promise<Record<LoginProvider, boolean>> {
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('登录服务尚未配置。');
  const response = await fetch(new URL('/auth/v1/settings', supabaseUrl), {
    headers: { apikey: supabaseAnonKey },
    signal,
  });
  if (!response.ok) throw new Error('暂时无法读取登录方式。');
  const { external } = await response.json();
  return { google: external?.google === true, apple: external?.apple === true };
}
