export const quarterWordKey = (word: string) => word.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
