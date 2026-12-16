import { quarterMembershipHash, quarterWordKey } from "./quarter-membership";
import type { SatelliteQuarterCommand } from "./satellite-quarter";

export function satelliteQuarterHash(rows: SatelliteQuarterCommand["rows"]) {
  return quarterMembershipHash([...rows].sort((left, right) => left.siteDomain.localeCompare(right.siteDomain)
    || quarterWordKey(left.keyword).localeCompare(quarterWordKey(right.keyword))));
}
