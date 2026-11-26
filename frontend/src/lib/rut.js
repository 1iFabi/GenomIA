/** Mismo cálculo de dígito verificador que el backend (profiles.models.normalize_rut). */
export function normalizeRut(raw) {
  const rut = String(raw || "").replace(/[.\s]/g, "").toUpperCase();
  const match = /^(\d{7,8})-([\dK])$/.exec(rut);
  if (!match) return null;
  let total = 0;
  [...match[1]].reverse().forEach((digit, index) => {
    total += Number(digit) * [2, 3, 4, 5, 6, 7][index % 6];
  });
  const rest = 11 - (total % 11);
  const check = rest === 11 ? "0" : rest === 10 ? "K" : String(rest);
  return check === match[2] ? rut : null;
}

/** Formatea lo que se escribe como 12.345.678-K: solo dígitos y una K final, máximo 8 + 1. */
export function formatRutInput(raw) {
  const chars = String(raw || "").toUpperCase().replace(/[^\dK]/g, "");
  if (chars.length < 2) return chars.replace(/K/g, "");
  const body = chars.slice(0, -1).replace(/K/g, "").slice(0, 8);
  const check = body.length === 8 && chars.slice(0, -1).replace(/K/g, "").length > 8
    ? chars.replace(/K/g, "")[8] // past eight body digits, the ninth digit is the check digit
    : chars.slice(-1);
  return `${body.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${check}`;
}
