// Existing Labs receipts retain the original market IDs. Only these exact
// country/language pairs can enter a new discovery or paid page reservation.
export const discoveryMarkets = [["US", "en"], ["ES", "es-ES"]] as const;

export function allowsDiscovery(scope: { country: string; language: string }) {
  return discoveryMarkets.some(([country, language]) => scope.country === country && scope.language === language);
}
