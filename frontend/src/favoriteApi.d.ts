import type { PublicVacancyListItem } from "./publicVacancyApi.js";

export type CandidateFavorite = { created_at: string; vacancy: PublicVacancyListItem };
export type CandidateFavoritePage = { count: number; results: CandidateFavorite[] };
export function loadCandidateFavorites(): Promise<CandidateFavoritePage>;
export function addCandidateFavorite(vacancyId: number): Promise<CandidateFavorite>;
export function removeCandidateFavorite(vacancyId: number): Promise<null>;
export function formatFavoriteError(error: unknown): string;
