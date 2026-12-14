/**
 * Normaliza, valida e formata CNPJ.
 * A validação usa os dois dígitos verificadores, então não depende da API.
 */

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function isValidCnpj(value) {
  const cnpj = onlyDigits(value);

  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;

  const digitoVerificador = (base) => {
    let peso = base.length - 7;
    let soma = 0;

    for (const digito of base) {
      soma += Number(digito) * peso;
      peso -= 1;
      if (peso < 2) peso = 9;
    }

    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const primeiro = digitoVerificador(cnpj.slice(0, 12));
  const segundo = digitoVerificador(cnpj.slice(0, 12) + primeiro);
  return cnpj.slice(12) === `${primeiro}${segundo}`;
}

export function formatCnpj(value) {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14) return cnpj;
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
}
