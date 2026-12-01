/**
 * Validações compartilhadas de dados cadastrais.
 * Mantidas no backend para que nenhuma regra dependa apenas do frontend.
 */

export function onlyDigits(value = '') {
  return String(value).replace(/\D/g, '');
}

/**
 * Aceita telefone fixo (10 dígitos) ou celular (11 dígitos), sempre com DDD.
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
  return null;
}

/**
 * Política mínima de senha: 8+ caracteres, ao menos uma letra e um número.
 * Rejeita combinações triviais como "123456" ou sequências repetidas.
 */
export function passwordError(value) {
  const senha = String(value || '');
  if (senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (senha.length > 72) return 'A senha deve ter no máximo 72 caracteres.';
  if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) {
    return 'A senha deve combinar letras e números.';
  }
  if (/^(.)\1+$/.test(senha)) return 'A senha é muito previsível. Escolha outra.';
  return null;
}

/** Garante a política de senha ou lança um erro de negócio. */
export function assertPassword(value, errorFactory) {
  const message = passwordError(value);
  if (message) throw errorFactory(message);
}
