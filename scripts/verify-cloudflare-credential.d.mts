export interface CloudflareAccount { name: string; id?: string }
export function cloudflareAccounts(raw: string): CloudflareAccount[];
export function formatCloudflareAccounts(accounts: CloudflareAccount[]): string;
export function formatCloudflareNotice(account: CloudflareAccount): string;
export function zoneAccount(token: string | undefined, zoneId: string | undefined, zoneName?: string, fetchImpl?: typeof fetch): Promise<CloudflareAccount & { id: string }>;
