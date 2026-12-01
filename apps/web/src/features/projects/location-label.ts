export interface EcosystemLabelValue {
  ecosystem?: string | null;
  ecosystemCode?: string | null;
}

export function formatEcosystemLabel(
  location: EcosystemLabelValue,
  fallback: string | null = null,
) {
  const ecosystem = location.ecosystem?.trim();
  const code = location.ecosystemCode?.trim();

  if (ecosystem && code) return `${ecosystem} (${code})`;
  return ecosystem || code || fallback;
}
