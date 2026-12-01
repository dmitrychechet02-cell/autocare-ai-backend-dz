import assert from 'node:assert/strict';
import test from 'node:test';
import { ValidationError, validateCar, validateExpense, validateTask } from '../server/validation.js';

test('задача не проходит без срока', () => {
  assert.throws(() => validateTask({ title: 'Замена масла', dueMileage: '', dueDate: '' }), ValidationError);
});

test('расход не проходит с нулевой суммой', () => {
  assert.throws(() => validateExpense({ title: 'Масло', amount: '0', date: '2026-11-22' }), ValidationError);
});

test('паспорт автомобиля нормализуется перед записью', () => {
  assert.deepEqual(validateCar({
    make: ' Lada ', model: ' Vesta ', year: '2020', mileage: '85000', modification: '', region: 'Москва'
  }), { make: 'Lada', model: 'Vesta', year: 2020, mileage: 85000, modification: '', region: 'Москва' });
});
