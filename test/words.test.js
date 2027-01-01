import test from 'node:test';
import assert from 'node:assert/strict';
import { sumInWords } from '../public/words.js';

test('сумма прописью', () => {
  const words = (v) => sumInWords(Math.round(v * 100), '₴');
  assert.equal(words(1), 'Одна гривна 00 копеек');
  assert.equal(words(1842.5), 'Одна тысяча восемьсот сорок две гривны 50 копеек');
  assert.equal(words(11000), 'Одиннадцать тысяч гривен 00 копеек');
  assert.equal(words(212000), 'Двести двенадцать тысяч гривен 00 копеек');
  assert.equal(words(1000021.01), 'Один миллион двадцать одна гривна 01 копейка');
  assert.equal(words(0.5), 'Ноль гривен 50 копеек');
  assert.equal(sumInWords(100, '€'), '');
});
