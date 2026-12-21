export declare const MIN_ADMIN_SECRET_LENGTH: number;
export declare const MIN_MP_WEBHOOK_SECRET_LENGTH: number;
export declare const ADMIN_PLACEHOLDER_PREFIXES: readonly string[];
export declare const MP_PLACEHOLDER_PREFIXES: readonly string[];

export declare function isPlaceholderSecret(
  value: string | null | undefined,
  prefixes: readonly string[]
): boolean;
