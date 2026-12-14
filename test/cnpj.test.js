import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCnpj, isValidCnpj, onlyDigits } from '../src/cnpj.js';

test('aceita CNPJs com dígitos verificadores válidos', () => {
  const validos = [
    '00000000000191',
    '33000167000101',
    '34028316000103',
    '11222333000181',
    '11.222.333/0001-81',
  ];

  for (const cnpj of validos) {
    assert.equal(isValidCnpj(cnpj), true, cnpj);
  }
});

test('rejeita CNPJs inválidos', () => {
  const invalidos = [
    '',
    '123',
    '00000000000192',
    '11111111111111',
    '00000000000000',
    '11.222.333/0001-82',
    'abc',
  ];

  for (const cnpj of invalidos) {
    assert.equal(isValidCnpj(cnpj), false, cnpj);
  }
});

test('normaliza e formata CNPJ', () => {
  assert.equal(onlyDigits('11.222.333/0001-81'), '11222333000181');
  assert.equal(onlyDigits('abc'), '');
  assert.equal(formatCnpj('11222333000181'), '11.222.333/0001-81');
  assert.equal(formatCnpj('123'), '123');
});
