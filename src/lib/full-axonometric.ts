export type FullAxonometricLevel = {
  id: string;
  fullAxonometric?: boolean;
};

/** Satu ceklis aktif pada level mana pun mengaktifkan satu slide bersama. */
export function fullAxonometricEnabled(levels: readonly FullAxonometricLevel[] | null | undefined): boolean {
  return Array.isArray(levels) && levels.some((level) => level?.fullAxonometric === true);
}
