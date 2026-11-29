import instruments from "../../shared/instruments.json";

export type Instrument = (typeof instruments)[number];
export const INDEXES = instruments;
export const MARKETS = [...new Set(INDEXES.map((item) => item.market))];
