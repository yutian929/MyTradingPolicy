import instruments from "../../shared/instruments.json";

export type Instrument = (typeof instruments)[number];
export const INDEXES = instruments;
