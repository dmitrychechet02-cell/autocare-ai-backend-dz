export class ValidationError extends Error {}

const asText = (value, name, maxLength) => {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`Поле «${name}» обязательно.`);
  const result = value.trim();
  if (result.length > maxLength) throw new ValidationError(`Поле «${name}» слишком длинное.`);
  return result;
};

const optionalText = (value, name, maxLength) => {
  if (value === undefined || value === null || value === '') return '';
  return asText(String(value), name, maxLength);
};

const nonNegativeInteger = (value, name, { required = true } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (!required) return null;
    throw new ValidationError(`Поле «${name}» обязательно.`);
  }
  const result = Number(value);
  if (!Number.isInteger(result) || result < 0 || result > 9_999_999) {
    throw new ValidationError(`Поле «${name}» должно быть целым неотрицательным числом.`);
  }
  return result;
};

const date = (value, name, { required = true } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (!required) return null;
    throw new ValidationError(`Поле «${name}» обязательно.`);
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T00:00:00`).valueOf())) {
    throw new ValidationError(`Поле «${name}» должно содержать дату в формате YYYY-MM-DD.`);
  }
  return value;
};

export function validateCredentials(body) {
  const email = asText(body.email, 'email', 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ValidationError('Укажите корректный email.');
  const password = asText(body.password, 'пароль', 128);
  if (password.length < 8) throw new ValidationError('Пароль должен содержать минимум 8 символов.');
  return { email, password };
}

export function validateCar(body) {
  const year = nonNegativeInteger(body.year, 'год');
  const maxYear = new Date().getFullYear() + 1;
  if (year < 1950 || year > maxYear) throw new ValidationError(`Год должен быть между 1950 и ${maxYear}.`);
  return {
    make: asText(body.make, 'марка', 80),
    model: asText(body.model, 'модель', 80),
    year,
    mileage: nonNegativeInteger(body.mileage, 'пробег'),
    modification: optionalText(body.modification, 'модификация', 120),
    region: optionalText(body.region, 'регион', 120)
  };
}

export function validateTask(body) {
  const dueMileage = nonNegativeInteger(body.dueMileage, 'пробег для напоминания', { required: false });
  const dueDate = date(body.dueDate, 'дата напоминания', { required: false });
  if (dueMileage === null && dueDate === null) throw new ValidationError('Укажите срок по дате, пробегу или обоим критериям.');
  return { title: asText(body.title, 'работа', 160), dueMileage, dueDate };
}

export function validateExpense(body) {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999_999_999) {
    throw new ValidationError('Сумма должна быть числом больше нуля.');
  }
  return {
    title: asText(body.title, 'название', 160),
    amount: amount.toFixed(2),
    date: date(body.date, 'дата'),
    mileage: nonNegativeInteger(body.mileage, 'пробег', { required: false })
  };
}
