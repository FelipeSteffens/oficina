/** Validações de formulário compartilhadas (espelham as regras do backend). */

export const onlyDigits = (value = '') => String(value).replace(/\D/g, '');

/**
 * Telefone fixo (10) ou celular (11), sempre com DDD.
 * Ex.: "(11) 4000-1234" ou "(11) 99999-0000".
 */
export function isValidPhone(value) {
  const digits = onlyDigits(value);
  if (digits.length === 10) return /^[1-9]{2}[2-5]\d{7}$/.test(digits);
  if (digits.length === 11) return /^[1-9]{2}9\d{8}$/.test(digits);
  return false;
}

export function phoneError(value, label = 'telefone') {
  if (!String(value || '').trim()) return `Informe um ${label} válido.`;
  if (!isValidPhone(value)) {
    return `Informe um ${label} válido com DDD (10 ou 11 dígitos, ex.: (11) 99999-0000).`;
  }
  return '';
}

/** Política mínima de senha: 8+ caracteres, ao menos uma letra e um número. */
export function passwordError(value) {
  const senha = String(value || '');
  if (senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (senha.length > 72) return 'A senha deve ter no máximo 72 caracteres.';
  if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) {
    return 'A senha deve combinar letras e números.';
  }
  if (/^(.)\1+$/.test(senha)) return 'A senha é muito previsível. Escolha outra.';
  return '';
}

export function passwordStrength(value) {
  const senha = String(value || '');
  let score = 0;
  if (senha.length >= 8) score += 1;
  if (senha.length >= 12) score += 1;
  if (/[A-Z]/.test(senha) && /[a-z]/.test(senha)) score += 1;
  if (/\d/.test(senha)) score += 1;
  if (/[^A-Za-z0-9]/.test(senha)) score += 1;
  return Math.min(score, 4);
}
